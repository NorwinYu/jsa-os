import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../shared/bus';
import { MemoryDisk } from '../devices/disk';
import type { Manifest } from '../shared/protocol';
import { CachedDisk } from '../fs/block-cache';
import { JsFs } from '../fs/jsfs';
import type { Process } from './process';
import { VfsImpl } from './vfs';

const MANIFEST: Manifest = {
  id: 'textedit',
  name: '文本编辑',
  version: '1',
  window: { width: 640, height: 480 },
  permissions: { fs: ['/home', '/tmp'], spawn: false },
};

function makeProcess(overrides: Partial<Process> = {}): Process {
  return {
    pid: 1,
    home: '/home',
    appId: 'textedit',
    manifest: MANIFEST,
    args: [],
    state: 'running',
    port: null,
    fds: new Map(),
    grants: new Set(),
    watches: new Set(),
    dialogOpen: false,
    syscallCount: 0,
    startedAt: Date.now(),
    ...overrides,
  };
}

describe('Vfs', () => {
  let vfs: VfsImpl;
  let proc: Process;
  let changes: string[];

  beforeEach(async () => {
    const cache = new CachedDisk(new MemoryDisk(512), new EventBus());
    const fs = await JsFs.format(cache);
    changes = [];
    vfs = new VfsImpl(fs, (dir) => changes.push(dir));
    proc = makeProcess();
  });

  it('opens files with the four modes', async () => {
    await expect(vfs.open(proc, '/home/missing.txt', 'r')).rejects.toMatchObject({ code: 'ENOENT' });

    const fd = await vfs.open(proc, '/home/a.txt', 'w');
    expect(fd).toBe(3);
    await vfs.write(proc, fd, new TextEncoder().encode('hello'));
    await vfs.close(proc, fd);

    const readFd = await vfs.open(proc, '/home/a.txt', 'r');
    expect(new TextDecoder().decode(await vfs.read(proc, readFd, 100))).toBe('hello');
    expect(changes).toContain('/home');
  });

  it('truncates with w and appends with a', async () => {
    const fd = await vfs.open(proc, '/home/b.txt', 'w');
    await vfs.write(proc, fd, new TextEncoder().encode('abc'));
    await vfs.close(proc, fd);

    const append = await vfs.open(proc, '/home/b.txt', 'a');
    await vfs.write(proc, append, new TextEncoder().encode('def'));
    await vfs.close(proc, append);

    const truncate = await vfs.open(proc, '/home/b.txt', 'w');
    await vfs.write(proc, truncate, new TextEncoder().encode('x'));
    await vfs.close(proc, truncate);

    expect(new TextDecoder().decode(await vfs.readFile('/home/b.txt'))).toBe('x');
  });

  it('advances the offset only when no position is given', async () => {
    await vfs.writeFile('/home/offset.bin', new Uint8Array([1, 2, 3, 4, 5, 6]));
    const fd = await vfs.open(proc, '/home/offset.bin', 'r+');

    expect([...(await vfs.read(proc, fd, 2))]).toEqual([1, 2]);
    expect([...(await vfs.read(proc, fd, 2))]).toEqual([3, 4]);
    expect([...(await vfs.read(proc, fd, 2, 0))]).toEqual([1, 2]);
    expect([...(await vfs.read(proc, fd, 2))]).toEqual([5, 6]);
  });

  it('rejects reads on write-only and writes on read-only descriptors', async () => {
    const writeOnly = await vfs.open(proc, '/home/wo.txt', 'w');
    await expect(vfs.read(proc, writeOnly, 10)).rejects.toMatchObject({ code: 'EBADF' });

    await vfs.close(proc, writeOnly);
    const readOnly = await vfs.open(proc, '/home/wo.txt', 'r');
    await expect(vfs.write(proc, readOnly, new Uint8Array(1))).rejects.toMatchObject({ code: 'EBADF' });
  });

  it('reports EBADF for unknown descriptors', async () => {
    await expect(vfs.read(proc, 99, 10)).rejects.toMatchObject({ code: 'EBADF' });
    await expect(vfs.write(proc, 99, new Uint8Array(1))).rejects.toMatchObject({ code: 'EBADF' });
    await expect(vfs.close(proc, 99)).rejects.toMatchObject({ code: 'EBADF' });
  });

  it('stops at 64 open descriptors with EMFILE', async () => {
    const fds: number[] = [];
    for (let i = 0; i < 64; i += 1) fds.push(await vfs.open(proc, `/home/f${i}.txt`, 'w'));
    expect(fds[0]).toBe(3);
    expect(fds[63]).toBe(66);
    await expect(vfs.open(proc, '/home/one-more.txt', 'w')).rejects.toMatchObject({ code: 'EMFILE' });

    await vfs.close(proc, fds[10] as number);
    expect(await vfs.open(proc, '/home/reused.txt', 'w')).toBe(13);
  });

  it('reports EBUSY while a file is open and frees it after close', async () => {
    await vfs.writeFile('/home/busy.txt', new Uint8Array(1));
    const fd = await vfs.open(proc, '/home/busy.txt', 'r');

    await expect(vfs.unlink(proc, '/home/busy.txt')).rejects.toMatchObject({ code: 'EBUSY' });
    await vfs.close(proc, fd);
    await vfs.unlink(proc, '/home/busy.txt');
    await expect(vfs.stat(proc, '/home/busy.txt')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('checks permissions per operation', async () => {
    await expect(vfs.open(proc, '/system/x.txt', 'w')).rejects.toMatchObject({ code: 'EACCES' });
    await expect(vfs.readdir(proc, '/etc')).rejects.toMatchObject({ code: 'EACCES' });
    await expect(vfs.mkdir(proc, '/root/dir')).rejects.toMatchObject({ code: 'EACCES' });

    proc.grants.add('/system/x.txt');
    const fd = await vfs.open(proc, '/system/x.txt', 'w');
    await vfs.close(proc, fd);
  });

  it('checks both paths when renaming', async () => {
    await vfs.writeFile('/home/move.txt', new Uint8Array(1));
    await expect(vfs.rename(proc, '/home/move.txt', '/system/move.txt')).rejects.toMatchObject({ code: 'EACCES' });
    await expect(vfs.rename(proc, '/home/move.txt', '/home/moved.txt')).resolves.toBeUndefined();
  });

  it('notifies the directory on every mutation', async () => {
    await vfs.mkdir(proc, '/home/new');
    await vfs.writeFile('/home/new/a.txt', new Uint8Array(1));
    await vfs.rename(proc, '/home/new/a.txt', '/home/new/b.txt');
    await vfs.unlink(proc, '/home/new/b.txt');
    await vfs.rmdir(proc, '/home/new');

    expect(changes).toContain('/home');
    expect(changes.filter((dir) => dir === '/home/new').length).toBeGreaterThanOrEqual(2);
  });

  it('records and clears watches', async () => {
    await vfs.watch(proc, '/home');
    expect(proc.watches.has('/home')).toBe(true);
    await vfs.watch(proc, '/home');
    expect(proc.watches.size).toBe(1);
    vfs.unwatch(proc, '/home');
    expect(proc.watches.size).toBe(0);

    await expect(vfs.watch(proc, '/home/none')).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(vfs.watch(proc, '/home/文档/欢迎.txt')).rejects.toMatchObject({ code: 'ENOTDIR' });
  });

  it('closes every descriptor on process exit', async () => {
    const a = await vfs.open(proc, '/home/a.txt', 'w');
    await vfs.write(proc, a, new Uint8Array(10));
    const b = await vfs.open(proc, '/home/b.txt', 'r').catch(() => -1);
    expect(b).toBe(-1); // missing file, the point is only the cleanup below

    await vfs.closeAll(proc);
    expect(proc.fds.size).toBe(0);
    expect(vfs.openCount((await vfs.stat(null, '/home/a.txt')).ino)).toBe(0);
    await expect(vfs.unlink(proc, '/home/a.txt')).resolves.toBeUndefined();
  });

  it('reads and writes whole files', async () => {
    const data = new Uint8Array(100_000).fill(4);
    await vfs.writeFile('/home/whole.bin', data);
    expect(await vfs.readFile('/home/whole.bin')).toEqual(data);
    expect(await vfs.exists('/home/whole.bin')).toBe(true);
    expect(await vfs.exists('/home/nothing.bin')).toBe(false);
  });

  it('rejects directories and type mismatches', async () => {
    await expect(vfs.open(proc, '/home', 'r')).rejects.toMatchObject({ code: 'EISDIR' });
    await expect(vfs.readdir(proc, '/home/文档/欢迎.txt')).rejects.toMatchObject({ code: 'ENOTDIR' });
  });

  it('validates read and write arguments', async () => {
    await vfs.writeFile('/home/args.bin', new Uint8Array(1));
    const fd = await vfs.open(proc, '/home/args.bin', 'r+');
    await expect(vfs.read(proc, fd, 0)).rejects.toMatchObject({ code: 'EINVAL' });
    await expect(vfs.read(proc, fd, 17 * 1024 * 1024)).rejects.toMatchObject({ code: 'EINVAL' });
    await expect(vfs.write(proc, fd, 'nope' as unknown as Uint8Array)).rejects.toMatchObject({ code: 'EINVAL' });
  });
});
