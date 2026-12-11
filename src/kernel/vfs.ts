import { SysError } from '../shared/errors';
import { dirname, normalize } from '../shared/path';
import type { DirEntry, OpenFlags, Stat, StatFs } from '../shared/protocol';
import type { JsFs } from '../fs/jsfs';
import type { OpenFile, Process } from './process';
import { requirePath } from './permissions';

/** null means kernel or shell: no permission check (spec-storage 7.2). */
export type VfsContext = Process | null;

export interface Vfs {
  open(ctx: Process, path: string, flags: OpenFlags): Promise<number>;
  read(ctx: Process, fd: number, length: number, position?: number): Promise<Uint8Array>;
  write(ctx: Process, fd: number, data: Uint8Array, position?: number): Promise<number>;
  close(ctx: Process, fd: number): Promise<void>;
  closeAll(ctx: Process): Promise<void>;

  stat(ctx: VfsContext, path: string): Promise<Stat>;
  readdir(ctx: VfsContext, path: string): Promise<DirEntry[]>;
  mkdir(ctx: VfsContext, path: string): Promise<void>;
  unlink(ctx: VfsContext, path: string): Promise<void>;
  rmdir(ctx: VfsContext, path: string): Promise<void>;
  rename(ctx: VfsContext, from: string, to: string): Promise<void>;
  watch(ctx: Process, path: string): Promise<void>;
  unwatch(ctx: Process, path: string): void;
  statfs(): Promise<StatFs>;
  sync(): Promise<void>;

  // Kernel and shell helpers: no file descriptors, no permission checks.
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  exists(path: string): Promise<boolean>;
}

const isBytes = (value: unknown): value is Uint8Array =>
  value instanceof Uint8Array ||
  (ArrayBuffer.isView(value) && Object.prototype.toString.call(value) === '[object Uint8Array]');

const MAX_FDS = 64;
const FIRST_FD = 3;
const MAX_IO = 16 * 1024 * 1024;

const FLAG_MODES: Record<OpenFlags, { create: boolean; truncate: boolean; readable: boolean; writable: boolean; append: boolean }> = {
  r: { create: false, truncate: false, readable: true, writable: false, append: false },
  'r+': { create: false, truncate: false, readable: true, writable: true, append: false },
  w: { create: true, truncate: true, readable: false, writable: true, append: false },
  a: { create: true, truncate: false, readable: false, writable: true, append: true },
};

export class VfsImpl implements Vfs {
  /** Open count per inode, used to answer EBUSY on unlink. */
  private readonly opens = new Map<number, number>();

  constructor(
    private readonly fs: JsFs,
    private readonly onChange: (dir: string) => void,
  ) {}

  async open(ctx: Process, path: string, flags: OpenFlags): Promise<number> {
    const mode = FLAG_MODES[flags];
    if (!mode) throw new SysError('EINVAL', `unknown open mode ${String(flags)}`);
    const normalized = requirePath(ctx, path);

    const fd = this.nextFd(ctx);
    const { ino, created } = await this.fs.openFile(normalized, {
      create: mode.create,
      truncate: mode.truncate,
    });

    ctx.fds.set(fd, {
      ino,
      path: normalized,
      readable: mode.readable,
      writable: mode.writable,
      append: mode.append,
      offset: 0,
      written: false,
    });
    this.opens.set(ino, (this.opens.get(ino) ?? 0) + 1);

    if (created) this.changed(dirname(normalized));
    return fd;
  }

  async read(ctx: Process, fd: number, length: number, position?: number): Promise<Uint8Array> {
    const file = this.fileOf(ctx, fd);
    if (!file.readable) throw new SysError('EBADF', 'descriptor is not readable');
    if (!Number.isInteger(length) || length < 1 || length > MAX_IO) {
      throw new SysError('EINVAL', 'bad read length');
    }

    const at = position ?? file.offset;
    if (!Number.isFinite(at) || at < 0) throw new SysError('EINVAL', 'bad read position');
    const data = await this.fs.read(file.ino, at, length);
    if (position === undefined) file.offset += data.length;
    return data;
  }

  async write(ctx: Process, fd: number, data: Uint8Array, position?: number): Promise<number> {
    const file = this.fileOf(ctx, fd);
    if (!file.writable) throw new SysError('EBADF', 'descriptor is not writable');
    if (!isBytes(data)) throw new SysError('EINVAL', 'data must be a Uint8Array');
    if (data.length > MAX_IO) throw new SysError('EINVAL', 'data is too large');

    let written: number;
    if (file.append) {
      written = await this.fs.write(file.ino, 'end', data);
    } else if (position === undefined) {
      if (!Number.isFinite(file.offset) || file.offset < 0) throw new SysError('EINVAL', 'bad offset');
      written = await this.fs.write(file.ino, file.offset, data);
      file.offset += written;
    } else {
      written = await this.fs.write(file.ino, position, data);
    }
    file.written = true;
    return written;
  }

  async close(ctx: Process, fd: number): Promise<void> {
    const file = this.fileOf(ctx, fd);
    ctx.fds.delete(fd);
    this.release(file.ino);

    if (file.writable) {
      await this.fs.sync();
      this.changed(dirname(file.path));
    }
  }

  async closeAll(ctx: Process): Promise<void> {
    const files = [...ctx.fds.values()];
    ctx.fds.clear();
    for (const file of files) this.release(file.ino);

    const writable = files.filter((file) => file.writable);
    if (writable.length === 0) return;
    await this.fs.sync();
    for (const dir of new Set(writable.map((file) => dirname(file.path)))) this.changed(dir);
  }

  async stat(ctx: VfsContext, path: string): Promise<Stat> {
    const normalized = this.check(ctx, path);
    const stat = await this.fs.stat(normalized);
    return { type: stat.type, size: stat.size, mtime: stat.mtime, ctime: stat.ctime, ino: stat.ino };
  }

  async readdir(ctx: VfsContext, path: string): Promise<DirEntry[]> {
    const normalized = this.check(ctx, path);
    return this.fs.readdir(normalized);
  }

  async mkdir(ctx: VfsContext, path: string): Promise<void> {
    const normalized = this.check(ctx, path);
    await this.fs.mkdir(normalized);
    this.changed(dirname(normalized));
  }

  async unlink(ctx: VfsContext, path: string): Promise<void> {
    const normalized = this.check(ctx, path);
    await this.fs.unlink(normalized, (ino) => (this.opens.get(ino) ?? 0) > 0);
    this.changed(dirname(normalized));
  }

  async rmdir(ctx: VfsContext, path: string): Promise<void> {
    const normalized = this.check(ctx, path);
    await this.fs.rmdir(normalized);
    this.changed(dirname(normalized));
  }

  async rename(ctx: VfsContext, from: string, to: string): Promise<void> {
    const source = this.check(ctx, from);
    const target = this.check(ctx, to);
    await this.fs.rename(source, target);
    this.changed(dirname(source));
    this.changed(dirname(target));
  }

  async watch(ctx: Process, path: string): Promise<void> {
    const normalized = requirePath(ctx, path);
    const stat = await this.fs.stat(normalized);
    if (stat.type !== 'dir') throw new SysError('ENOTDIR');
    ctx.watches.add(normalized);
  }

  unwatch(ctx: Process, path: string): void {
    ctx.watches.delete(normalize(path));
  }

  async statfs(): Promise<StatFs> {
    return this.fs.statfs();
  }

  async sync(): Promise<void> {
    await this.fs.sync();
  }

  async readFile(path: string): Promise<Uint8Array> {
    const normalized = normalize(path);
    const { ino } = await this.fs.openFile(normalized, { create: false, truncate: false });
    const stat = await this.fs.stat(normalized);
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (let offset = 0; offset < stat.size; ) {
      const chunk = await this.fs.read(ino, offset, Math.min(MAX_IO, stat.size - offset));
      if (chunk.length === 0) break;
      chunks.push(chunk);
      total += chunk.length;
      offset += chunk.length;
    }
    const out = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
      out.set(chunk, at);
      at += chunk.length;
    }
    return out;
  }

  async writeFile(path: string, data: Uint8Array): Promise<void> {
    const normalized = normalize(path);
    const { ino } = await this.fs.openFile(normalized, { create: true, truncate: true });
    await this.fs.write(ino, 0, data);
    await this.fs.sync();
    this.changed(dirname(normalized));
  }

  async exists(path: string): Promise<boolean> {
    try {
      await this.fs.stat(normalize(path));
      return true;
    } catch (err) {
      if (err instanceof SysError && err.code === 'ENOENT') return false;
      throw err;
    }
  }

  /** How many descriptors in any process still point at this inode. */
  openCount(ino: number): number {
    return this.opens.get(ino) ?? 0;
  }

  private check(ctx: VfsContext, path: string): string {
    return ctx === null ? normalize(path) : requirePath(ctx, path);
  }

  private fileOf(ctx: Process, fd: number): OpenFile {
    const file = ctx.fds.get(fd);
    if (!file) throw new SysError('EBADF', `descriptor ${fd} is not open`);
    return file;
  }

  private nextFd(ctx: Process): number {
    for (let fd = FIRST_FD; fd < FIRST_FD + MAX_FDS; fd += 1) {
      if (!ctx.fds.has(fd)) return fd;
    }
    throw new SysError('EMFILE', 'too many open files');
  }

  private release(ino: number): void {
    const count = this.opens.get(ino) ?? 0;
    if (count <= 1) this.opens.delete(ino);
    else this.opens.set(ino, count - 1);
  }

  private changed(dir: string): void {
    try {
      this.onChange(dir);
    } catch (err) {
      console.error('watch notification failed', err);
    }
  }
}
