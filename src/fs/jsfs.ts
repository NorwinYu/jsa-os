import { SysError } from '../shared/errors';
import { normalize } from '../shared/path';
import { BLOCK_SIZE } from '../devices/disk';
import type { BlockCache } from './block-cache';
import {
  DIRENT_SIZE,
  DIRECT_BLOCKS,
  INODE_COUNT,
  INODE_SIZE,
  INODE_TYPE_DIR,
  INODE_TYPE_FILE,
  INODE_TYPE_FREE,
  INODES_PER_BLOCK,
  buildSuperblock,
  inodeLocation,
  parseDirent,
  parseInode,
  readSuperblock,
  writeDirent,
  writeInodeBytes,
  type Inode,
  type Superblock,
} from './layout';

export interface Layout {
  blockCount: number;
  bitmapStart: number;
  bitmapBlocks: number;
  inodeTableStart: number;
  inodeTableBlocks: number;
  dataStart: number;
}

export interface OpenedInode {
  ino: number;
  created: boolean;
}

export interface FsStat {
  type: 'file' | 'dir';
  size: number;
  mtime: number;
  ctime: number;
  ino: number;
}

export interface FsDirEntry {
  name: string;
  type: 'file' | 'dir';
  size: number;
  mtime: number;
}

export interface FsStatFs {
  blockSize: number;
  totalBlocks: number;
  freeBlocks: number;
  totalInodes: number;
  freeInodes: number;
}

const u32 = (bytes: Uint8Array, offset: number): number =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);

const putU32 = (bytes: Uint8Array, offset: number, value: number): void => {
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(offset, value, true);
};

const MAX_INDIRECT = 1024;

/**
 * JSFS. Every public method queues behind the previous one, and flushing happens
 * between complete operations only (spec-storage 5 and 6).
 */
export class JsFs {
  private tail: Promise<unknown> = Promise.resolve();
  private hint: number;

  private constructor(
    private readonly cache: BlockCache,
    private readonly superblock: Superblock,
    private readonly bitmap: Uint8Array,
    private freeBlocks: number,
    private freeInodes: number,
  ) {
    this.hint = superblock.dataStart;
  }

  // ---- mounting and formatting -----------------------------------------

  /** spec-storage 5.9. Returns 'unformatted' when the disk has no JSFS magic. */
  static async mount(cache: BlockCache): Promise<JsFs | 'unformatted'> {
    const block0 = await cache.read(0);
    const superblock = readSuperblock(block0);
    if (superblock === 'unformatted') return 'unformatted';

    if (superblock.version !== 1) throw new Error(`JSFS version ${superblock.version} is not supported`);
    if (superblock.blockSize !== BLOCK_SIZE) throw new Error('JSFS block size mismatch');
    if (superblock.blockCount !== cache.blockCount) throw new Error('JSFS block count does not match the device');
    if (superblock.rootIno < 1 || superblock.rootIno >= superblock.inodeCount) throw new Error('bad root inode');

    const bitmap = new Uint8Array(superblock.bitmapBlocks * BLOCK_SIZE);
    for (let i = 0; i < superblock.bitmapBlocks; i += 1) {
      bitmap.set(await cache.read(superblock.bitmapStart + i), i * BLOCK_SIZE);
    }

    let freeBlocks = 0;
    for (let block = superblock.dataStart; block < superblock.blockCount; block += 1) {
      if (!isUsed(bitmap, block)) freeBlocks += 1;
    }

    let freeInodes = 0;
    for (let ino = 1; ino < superblock.inodeCount; ino += 1) {
      const location = inodeLocation(superblock, ino);
      const bytes = await cache.read(location.block);
      if (parseInode(bytes, location.offset).type === INODE_TYPE_FREE) freeInodes += 1;
    }

    return new JsFs(cache, superblock, bitmap, freeBlocks, freeInodes);
  }

  /** spec-storage 5.8: write the metadata, then the initial content. */
  static async format(cache: BlockCache, blockCount = cache.blockCount): Promise<JsFs> {
    const inodeTableBlocks = (INODE_COUNT * INODE_SIZE) / BLOCK_SIZE;
    const bitmapBlocks = Math.max(1, Math.ceil(blockCount / (BLOCK_SIZE * 8)));
    const superblock: Superblock = {
      version: 1,
      blockSize: BLOCK_SIZE,
      blockCount,
      inodeCount: INODE_COUNT,
      bitmapStart: 1,
      bitmapBlocks,
      inodeTableStart: 1 + bitmapBlocks,
      inodeTableBlocks,
      dataStart: 1 + bitmapBlocks + inodeTableBlocks,
      rootIno: 1,
    };

    await cache.write(0, buildSuperblock(superblock));

    // Every metadata block is marked used before the data area starts.
    const bitmap = new Uint8Array(bitmapBlocks * BLOCK_SIZE);
    for (let block = 0; block < superblock.dataStart; block += 1) markUsed(bitmap, block);
    for (let i = 0; i < bitmapBlocks; i += 1) {
      await cache.write(superblock.bitmapStart + i, bitmap.slice(i * BLOCK_SIZE, (i + 1) * BLOCK_SIZE));
    }

    for (let i = 0; i < inodeTableBlocks; i += 1) {
      await cache.write(superblock.inodeTableStart + i, new Uint8Array(BLOCK_SIZE));
    }

    const fs = new JsFs(
      cache,
      superblock,
      bitmap,
      blockCount - superblock.dataStart,
      INODE_COUNT - 2,
    );

    const now = Date.now();
    await fs.writeInode(superblock.rootIno, {
      type: INODE_TYPE_DIR,
      links: 1,
      size: 0,
      mtime: now,
      ctime: now,
      direct: new Array<number>(DIRECT_BLOCKS).fill(0),
      indirect: 0,
      doubleIndirect: 0,
    });

    for (const dir of ['/apps', '/home', '/home/文档', '/home/图片', '/system', '/tmp']) {
      await fs.mkdirInner(dir);
    }
    await fs.createFileInner('/home/文档/欢迎.txt', new TextEncoder().encode(WELCOME_TEXT));

    await cache.flush();
    return fs;
  }

  // ---- public API -------------------------------------------------------

  stat(path: string): Promise<FsStat> {
    return this.enqueue(() => this.statInner(path));
  }

  readdir(path: string): Promise<FsDirEntry[]> {
    return this.enqueue(() => this.readdirInner(path));
  }

  openFile(path: string, mode: { create: boolean; truncate: boolean }): Promise<OpenedInode> {
    return this.enqueue(() => this.openFileInner(path, mode));
  }

  read(ino: number, position: number, length: number): Promise<Uint8Array> {
    return this.enqueue(() => this.readInner(ino, position, length));
  }

  write(ino: number, position: number | 'end', data: Uint8Array): Promise<number> {
    return this.enqueue(() => this.writeInner(ino, position, data));
  }

  mkdir(path: string): Promise<void> {
    return this.enqueue(() => this.mkdirInner(path));
  }

  unlink(path: string, isBusy: (ino: number) => boolean): Promise<void> {
    return this.enqueue(() => this.unlinkInner(path, isBusy));
  }

  rmdir(path: string): Promise<void> {
    return this.enqueue(() => this.rmdirInner(path));
  }

  rename(from: string, to: string): Promise<void> {
    return this.enqueue(() => this.renameInner(from, to));
  }

  statfs(): Promise<FsStatFs> {
    return this.enqueue(async () => this.statfsInner());
  }

  sync(): Promise<void> {
    return this.enqueue(() => this.cache.flush());
  }

  /** Synchronous view of the metadata for the inspector. */
  layout(): Layout {
    return {
      blockCount: this.superblock.blockCount,
      bitmapStart: this.superblock.bitmapStart,
      bitmapBlocks: this.superblock.bitmapBlocks,
      inodeTableStart: this.superblock.inodeTableStart,
      inodeTableBlocks: this.superblock.inodeTableBlocks,
      dataStart: this.superblock.dataStart,
    };
  }

  /** A copy of the block bitmap; the caller may keep it. */
  bitmapSnapshot(): Uint8Array {
    return this.bitmap.slice();
  }

  /** Number of allocated inodes, for the inspector. */
  get usedInodes(): number {
    return this.superblock.inodeCount - this.freeInodes;
  }

  get freeBlockCount(): number {
    return this.freeBlocks;
  }

  get freeInodeCount(): number {
    return this.freeInodes;
  }

  // ---- queue ------------------------------------------------------------

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.catch(() => {});
    return result;
  }

  // ---- paths and directories -------------------------------------------

  private async resolve(path: string): Promise<{ ino: number; node: Inode; name: string; parentIno: number }> {
    const parts = normalize(path).split('/').filter(Boolean);
    let ino = this.superblock.rootIno;
    let node = await this.readInode(ino);
    let parentIno = ino;

    for (const part of parts) {
      if (node.type !== INODE_TYPE_DIR) throw new SysError('ENOTDIR');
      const entry = await this.lookup(ino, part);
      if (!entry) throw new SysError('ENOENT', part);
      parentIno = ino;
      ino = entry.ino;
      node = await this.readInode(ino);
    }

    return { ino, node, name: parts[parts.length - 1] ?? '', parentIno };
  }

  private async resolveParent(path: string): Promise<{ parentIno: number; parent: Inode; name: string }> {
    const parts = normalize(path).split('/').filter(Boolean);
    const name = parts[parts.length - 1] ?? '';
    if (name === '' || name === '.' || name === '..') throw new SysError('EINVAL');

    const parentPath = '/' + parts.slice(0, -1).join('/');
    const ino = parts.length === 1 ? this.superblock.rootIno : (await this.resolve(parentPath)).ino;
    const parent = await this.readInode(ino);
    if (parent.type !== INODE_TYPE_DIR) throw new SysError('ENOTDIR');
    return { parentIno: ino, parent, name };
  }

  private async readDirEntries(dirIno: number): Promise<{ ino: number; name: string; index: number }[]> {
    const node = await this.readInode(dirIno);
    if (node.type !== INODE_TYPE_DIR) throw new SysError('ENOTDIR');
    const bytes = await this.readInner(dirIno, 0, node.size);
    const entries: { ino: number; name: string; index: number }[] = [];
    for (let offset = 0; offset + DIRENT_SIZE <= bytes.length; offset += DIRENT_SIZE) {
      const dirent = parseDirent(bytes, offset);
      if (!dirent) continue;
      // A torn write can leave an entry with a name no path can address
      // (separator or NUL). Hide it instead of surfacing an unusable row.
      if (dirent.name === '' || dirent.name === '.' || dirent.name === '..') continue;
      if (dirent.name.includes('/') || /[\u0000-\u001f]/.test(dirent.name)) continue;
      entries.push({ ...dirent, index: offset / DIRENT_SIZE });
    }
    return entries;
  }

  private async lookup(dirIno: number, name: string): Promise<{ ino: number; index: number } | null> {
    const entries = await this.readDirEntries(dirIno);
    const found = entries.find((entry) => entry.name === name);
    return found ? { ino: found.ino, index: found.index } : null;
  }

  private async addEntry(dirIno: number, name: string, childIno: number): Promise<void> {
    if (name === '' || name.includes('/') || /[\u0000-\u001f]/.test(name)) {
      throw new SysError('EINVAL', 'invalid entry name');
    }
    const node = await this.readInode(dirIno);
    const bytes = await this.readInner(dirIno, 0, node.size);

    let position = node.size;
    for (let offset = 0; offset + DIRENT_SIZE <= bytes.length; offset += DIRENT_SIZE) {
      if (!parseDirent(bytes, offset)) {
        position = offset;
        break;
      }
    }

    const entry = new Uint8Array(DIRENT_SIZE);
    writeDirent(entry, 0, childIno, name);
    await this.writeInner(dirIno, position, entry);
  }

  private async removeEntry(dirIno: number, index: number): Promise<void> {
    const empty = new Uint8Array(DIRENT_SIZE);
    await this.writeInner(dirIno, index * DIRENT_SIZE, empty);
  }

  private async statInner(path: string): Promise<FsStat> {
    const { ino, node } = await this.resolve(path);
    return {
      type: node.type === INODE_TYPE_DIR ? 'dir' : 'file',
      size: node.type === INODE_TYPE_DIR ? 0 : node.size,
      mtime: node.mtime,
      ctime: node.ctime,
      ino,
    };
  }

  private async readdirInner(path: string): Promise<FsDirEntry[]> {
    const { ino, node } = await this.resolve(path);
    if (node.type !== INODE_TYPE_DIR) throw new SysError('ENOTDIR');
    const entries = await this.readDirEntries(ino);
    const result: FsDirEntry[] = [];
    for (const entry of entries) {
      const child = await this.readInode(entry.ino);
      result.push({
        name: entry.name,
        type: child.type === INODE_TYPE_DIR ? 'dir' : 'file',
        size: child.type === INODE_TYPE_DIR ? 0 : child.size,
        mtime: child.mtime,
      });
    }
    return result;
  }

  private async statfsInner(): Promise<FsStatFs> {
    return {
      blockSize: BLOCK_SIZE,
      totalBlocks: this.superblock.blockCount,
      freeBlocks: this.freeBlocks,
      totalInodes: this.superblock.inodeCount,
      freeInodes: this.freeInodes,
    };
  }

  // ---- files ------------------------------------------------------------

  private async openFileInner(path: string, mode: { create: boolean; truncate: boolean }): Promise<OpenedInode> {
    let resolved: { ino: number; node: Inode } | null = null;
    try {
      const found = await this.resolve(path);
      resolved = { ino: found.ino, node: found.node };
    } catch (err) {
      if (!(err instanceof SysError && err.code === 'ENOENT')) throw err;
    }

    if (resolved) {
      if (resolved.node.type === INODE_TYPE_DIR) throw new SysError('EISDIR');
      if (mode.truncate) await this.truncateInner(resolved.ino);
      return { ino: resolved.ino, created: false };
    }

    if (!mode.create) throw new SysError('ENOENT');
    return { ino: await this.createFileInner(path, new Uint8Array(0)), created: true };
  }

  private async createFileInner(path: string, content: Uint8Array): Promise<number> {
    const { parentIno, name } = await this.resolveParent(path);
    if (await this.lookup(parentIno, name)) throw new SysError('EEXIST');

    const ino = await this.allocateInode();
    const now = Date.now();
    try {
      await this.writeInode(ino, {
        type: INODE_TYPE_FILE,
        links: 1,
        size: 0,
        mtime: now,
        ctime: now,
        direct: new Array<number>(DIRECT_BLOCKS).fill(0),
        indirect: 0,
        doubleIndirect: 0,
      });
      await this.addEntry(parentIno, name, ino);
    } catch (err) {
      await this.freeInode(ino);
      throw err;
    }

    if (content.length > 0) await this.writeInner(ino, 0, content);
    return ino;
  }

  private async readInner(ino: number, position: number, length: number): Promise<Uint8Array> {
    const node = await this.readInode(ino);
    if (position >= node.size || length <= 0) return new Uint8Array(0);

    const total = Math.min(length, node.size - position);
    const out = new Uint8Array(total);
    let done = 0;
    while (done < total) {
      const at = position + done;
      const index = Math.floor(at / BLOCK_SIZE);
      const offset = at % BLOCK_SIZE;
      const span = Math.min(BLOCK_SIZE - offset, total - done);
      const block = await this.blockOf(node, index);
      if (block !== 0) {
        const data = await this.cache.read(block);
        out.set(data.subarray(offset, offset + span), done);
      }
      done += span;
    }
    return out;
  }

  private async writeInner(ino: number, position: number | 'end', data: Uint8Array): Promise<number> {
    const node = await this.readInode(ino);
    const start = position === 'end' ? node.size : position;
    let at = start;
    let written = 0;
    let outOfSpace = false;

    while (written < data.length) {
      const index = Math.floor(at / BLOCK_SIZE);
      const offset = at % BLOCK_SIZE;
      const span = Math.min(BLOCK_SIZE - offset, data.length - written);

      let block: number;
      try {
        block = await this.ensureBlock(node, index);
      } catch (err) {
        if (err instanceof SysError && err.code === 'ENOSPC') {
          outOfSpace = true;
          break;
        }
        throw err;
      }

      if (offset === 0 && span === BLOCK_SIZE) {
        const buffer = new Uint8Array(BLOCK_SIZE);
        buffer.set(data.subarray(written, written + span));
        await this.cache.write(block, buffer);
      } else {
        const old = await this.cache.read(block);
        const buffer = old.slice();
        buffer.set(data.subarray(written, written + span), offset);
        await this.cache.write(block, buffer);
      }

      written += span;
      at += span;
    }

    node.size = Math.max(node.size, start + written);
    node.mtime = Date.now();
    await this.writeInode(ino, node);

    if (outOfSpace) throw new SysError('ENOSPC');
    return written;
  }

  private async blockOf(node: Inode, index: number): Promise<number> {
    if (index < DIRECT_BLOCKS) return node.direct[index] ?? 0;

    if (index < DIRECT_BLOCKS + MAX_INDIRECT) {
      if (!node.indirect) return 0;
      const table = await this.cache.read(node.indirect);
      return u32(table, (index - DIRECT_BLOCKS) * 4);
    }

    const double = index - (DIRECT_BLOCKS + MAX_INDIRECT);
    if (!node.doubleIndirect) return 0;
    const outer = await this.cache.read(node.doubleIndirect);
    const inner = u32(outer, (double >> 10) * 4);
    if (!inner) return 0;
    const table = await this.cache.read(inner);
    return u32(table, (double & (MAX_INDIRECT - 1)) * 4);
  }

  private async ensureBlock(node: Inode, index: number): Promise<number> {
    if (index < DIRECT_BLOCKS) {
      const existing = node.direct[index] ?? 0;
      if (existing !== 0) return existing;
      const block = await this.allocateBlock();
      node.direct[index] = block;
      return block;
    }

    if (index < DIRECT_BLOCKS + MAX_INDIRECT) {
      if (!node.indirect) node.indirect = await this.allocateBlock();
      const table = (await this.cache.read(node.indirect)).slice();
      const slot = (index - DIRECT_BLOCKS) * 4;
      const existing = u32(table, slot);
      if (existing !== 0) return existing;
      const block = await this.allocateBlock();
      putU32(table, slot, block);
      await this.cache.write(node.indirect, table);
      return block;
    }

    const double = index - (DIRECT_BLOCKS + MAX_INDIRECT);
    if (!node.doubleIndirect) node.doubleIndirect = await this.allocateBlock();

    const outer = (await this.cache.read(node.doubleIndirect)).slice();
    const outerSlot = (double >> 10) * 4;
    let inner = u32(outer, outerSlot);
    if (inner === 0) {
      inner = await this.allocateBlock();
      putU32(outer, outerSlot, inner);
      await this.cache.write(node.doubleIndirect, outer);
    }

    const table = (await this.cache.read(inner)).slice();
    const innerSlot = (double & (MAX_INDIRECT - 1)) * 4;
    const existing = u32(table, innerSlot);
    if (existing !== 0) return existing;

    const block = await this.allocateBlock();
    putU32(table, innerSlot, block);
    await this.cache.write(inner, table);
    return block;
  }

  private async truncateInner(ino: number): Promise<void> {
    const node = await this.readInode(ino);

    for (let i = 0; i < DIRECT_BLOCKS; i += 1) {
      const block = node.direct[i] ?? 0;
      if (block) await this.freeBlock(block);
      node.direct[i] = 0;
    }

    if (node.indirect) {
      const table = await this.cache.read(node.indirect);
      for (let i = 0; i < MAX_INDIRECT; i += 1) {
        const block = u32(table, i * 4);
        if (block) await this.freeBlock(block);
      }
      await this.freeBlock(node.indirect);
      node.indirect = 0;
    }

    if (node.doubleIndirect) {
      const outer = await this.cache.read(node.doubleIndirect);
      for (let i = 0; i < MAX_INDIRECT; i += 1) {
        const inner = u32(outer, i * 4);
        if (!inner) continue;
        const table = await this.cache.read(inner);
        for (let j = 0; j < MAX_INDIRECT; j += 1) {
          const block = u32(table, j * 4);
          if (block) await this.freeBlock(block);
        }
        await this.freeBlock(inner);
      }
      await this.freeBlock(node.doubleIndirect);
      node.doubleIndirect = 0;
    }

    node.size = 0;
    node.mtime = Date.now();
    await this.writeInode(ino, node);
  }

  // ---- create, remove, rename ------------------------------------------

  private async mkdirInner(path: string): Promise<void> {
    const { parentIno, name } = await this.resolveParent(path);
    if (await this.lookup(parentIno, name)) throw new SysError('EEXIST');

    const ino = await this.allocateInode();
    const now = Date.now();
    try {
      await this.writeInode(ino, {
        type: INODE_TYPE_DIR,
        links: 1,
        size: 0,
        mtime: now,
        ctime: now,
        direct: new Array<number>(DIRECT_BLOCKS).fill(0),
        indirect: 0,
        doubleIndirect: 0,
      });
      await this.addEntry(parentIno, name, ino);
    } catch (err) {
      await this.freeInode(ino);
      throw err;
    }
  }

  private async unlinkInner(path: string, isBusy: (ino: number) => boolean): Promise<void> {
    const normalized = normalize(path);
    const { ino, node } = await this.resolve(normalized);
    if (node.type === INODE_TYPE_DIR) throw new SysError('EISDIR');
    if (isBusy(ino)) throw new SysError('EBUSY');

    const { parentIno, name } = await this.resolveParent(normalized);
    const entry = await this.lookup(parentIno, name);
    if (!entry) throw new SysError('ENOENT');

    await this.removeEntry(parentIno, entry.index);
    await this.truncateInner(ino);
    await this.freeInode(ino);
  }

  private async rmdirInner(path: string): Promise<void> {
    const normalized = normalize(path);
    if (normalized === '/') throw new SysError('EINVAL');

    const { ino, node } = await this.resolve(normalized);
    if (node.type !== INODE_TYPE_DIR) throw new SysError('ENOTDIR');
    const entries = await this.readDirEntries(ino);
    if (entries.length > 0) throw new SysError('ENOTEMPTY');

    const { parentIno, name } = await this.resolveParent(normalized);
    const entry = await this.lookup(parentIno, name);
    if (!entry) throw new SysError('ENOENT');

    await this.removeEntry(parentIno, entry.index);
    await this.truncateInner(ino);
    await this.freeInode(ino);
  }

  private async renameInner(from: string, to: string): Promise<void> {
    const source = normalize(from);
    const target = normalize(to);
    if (source === target) return;
    if (source === '/') throw new SysError('EINVAL');

    if (target.startsWith(source + '/')) throw new SysError('EINVAL');

    const { ino } = await this.resolve(source);
    const { parentIno, name } = await this.resolveParent(target);
    if (await this.lookup(parentIno, name)) throw new SysError('EEXIST');

    const fromParentPath = normalize(source).split('/').filter(Boolean).slice(0, -1).join('/');
    const fromParentIno = fromParentPath === '' ? this.superblock.rootIno : (await this.resolve('/' + fromParentPath)).ino;
    const oldName = source.split('/').pop() ?? '';
    const oldEntry = await this.lookup(fromParentIno, oldName);
    if (!oldEntry) throw new SysError('ENOENT');

    if (fromParentIno === parentIno) {
      // Same directory: rewrite the name in place so the directory never grows.
      const entry = new Uint8Array(DIRENT_SIZE);
      writeDirent(entry, 0, ino, name);
      await this.writeInner(parentIno, oldEntry.index * DIRENT_SIZE, entry);
      return;
    }

    await this.addEntry(parentIno, name, ino);
    const current = await this.lookup(fromParentIno, oldName);
    if (current) await this.removeEntry(fromParentIno, current.index);
  }

  // ---- blocks and inodes ------------------------------------------------

  private async readInode(ino: number): Promise<Inode> {
    const location = inodeLocation(this.superblock, ino);
    const block = await this.cache.read(location.block);
    return parseInode(block, location.offset);
  }

  private async writeInode(ino: number, node: Inode): Promise<void> {
    const location = inodeLocation(this.superblock, ino);
    const block = (await this.cache.read(location.block)).slice();
    writeInodeBytes(block, location.offset, node);
    await this.cache.write(location.block, block);
  }

  private async allocateInode(): Promise<number> {
    for (let ino = 2; ino < this.superblock.inodeCount; ino += 1) {
      const node = await this.readInode(ino);
      if (node.type === INODE_TYPE_FREE) {
        this.freeInodes -= 1;
        return ino;
      }
    }
    throw new SysError('ENOSPC', 'no free inode');
  }

  private async freeInode(ino: number): Promise<void> {
    const location = inodeLocation(this.superblock, ino);
    const block = (await this.cache.read(location.block)).slice();
    block.fill(0, location.offset, location.offset + INODE_SIZE);
    await this.cache.write(location.block, block);
    this.freeInodes += 1;
  }

  private async allocateBlock(): Promise<number> {
    const total = this.superblock.blockCount - this.superblock.dataStart;
    for (let i = 0; i < total; i += 1) {
      const block = this.superblock.dataStart + ((this.hint - this.superblock.dataStart + i) % total);
      if (isUsed(this.bitmap, block)) continue;

      markUsed(this.bitmap, block);
      await this.flushBitmap();
      this.freeBlocks -= 1;
      this.hint = block + 1 >= this.superblock.blockCount ? this.superblock.dataStart : block + 1;
      await this.cache.write(block, new Uint8Array(BLOCK_SIZE));
      return block;
    }
    throw new SysError('ENOSPC', 'no free block');
  }

  private async freeBlock(block: number): Promise<void> {
    if (!isUsed(this.bitmap, block)) return;
    markFree(this.bitmap, block);
    await this.flushBitmap();
    this.cache.discard(block);
    this.freeBlocks += 1;
    if (block < this.hint) this.hint = block;
  }

  private async flushBitmap(): Promise<void> {
    for (let i = 0; i < this.superblock.bitmapBlocks; i += 1) {
      const data = new Uint8Array(BLOCK_SIZE);
      data.set(this.bitmap.subarray(i * BLOCK_SIZE, (i + 1) * BLOCK_SIZE));
      await this.cache.write(this.superblock.bitmapStart + i, data);
    }
  }
}

function isUsed(bitmap: Uint8Array, block: number): boolean {
  const byte = bitmap[block >> 3] ?? 0;
  return (byte & (1 << (block & 7))) !== 0;
}

function markUsed(bitmap: Uint8Array, block: number): void {
  const index = block >> 3;
  bitmap[index] = (bitmap[index] ?? 0) | (1 << (block & 7));
}

function markFree(bitmap: Uint8Array, block: number): void {
  const index = block >> 3;
  bitmap[index] = (bitmap[index] ?? 0) & ~(1 << (block & 7));
}

const WELCOME_TEXT = `欢迎使用 JS Anything。

这是一个运行在浏览器里的模拟操作系统。
你正在看的这个文件保存在一块虚拟磁盘上，磁盘的数据存在浏览器里。

试一试：
- 修改这段文字并保存，观察监视面板里的磁盘块。
- 打开“画图”画一张图，保存到“图片”目录。
- 在监视面板里打开慢速模式，再保存一次文件。
`;

export { INODE_SIZE, INODES_PER_BLOCK };
