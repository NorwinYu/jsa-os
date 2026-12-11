/** On-disk structures of JSFS (spec-storage 4). All integers are little endian. */

export const JSFS_MAGIC = 0x53464a53; // 'JSFS'
export const JSFS_VERSION = 1;

export const SUPERBLOCK_SIZE = 4096;
export const INODE_SIZE = 128;
export const INODES_PER_BLOCK = 32;
export const DIRENT_SIZE = 256;
export const DIRENTS_PER_BLOCK = 16;
export const INODE_COUNT = 1024;
export const BLOCK_SIZE = 4096;
export const MAX_NAME_BYTES = 251;
export const MAX_PATH_BYTES = 1024;

export const INODE_TYPE_FREE = 0;
export const INODE_TYPE_FILE = 1;
export const INODE_TYPE_DIR = 2;

export const DIRECT_BLOCKS = 12;

export interface Superblock {
  version: number;
  blockSize: number;
  blockCount: number;
  inodeCount: number;
  bitmapStart: number;
  bitmapBlocks: number;
  inodeTableStart: number;
  inodeTableBlocks: number;
  dataStart: number;
  rootIno: number;
}

export interface Inode {
  type: number;
  /** Link count; always 1 for files and directories. */
  links: number;
  size: number;
  mtime: number;
  ctime: number;
  direct: number[];
  indirect: number;
  doubleIndirect: number;
}

/** Read the superblock out of block 0. Returns 'unformatted' when the magic is missing. */
export function readSuperblock(block: Uint8Array): Superblock | 'unformatted' {
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
  if (view.getUint32(0, true) !== JSFS_MAGIC) return 'unformatted';
  return {
    version: view.getUint32(4, true),
    blockSize: view.getUint32(8, true),
    blockCount: view.getUint32(12, true),
    inodeCount: view.getUint32(16, true),
    bitmapStart: view.getUint32(20, true),
    bitmapBlocks: view.getUint32(24, true),
    inodeTableStart: view.getUint32(28, true),
    inodeTableBlocks: view.getUint32(32, true),
    dataStart: view.getUint32(36, true),
    rootIno: view.getUint32(40, true),
  };
}

export function buildSuperblock(superblock: Superblock): Uint8Array {
  const block = new Uint8Array(SUPERBLOCK_SIZE);
  const view = new DataView(block.buffer);
  view.setUint32(0, JSFS_MAGIC, true);
  view.setUint32(4, superblock.version, true);
  view.setUint32(8, superblock.blockSize, true);
  view.setUint32(12, superblock.blockCount, true);
  view.setUint32(16, superblock.inodeCount, true);
  view.setUint32(20, superblock.bitmapStart, true);
  view.setUint32(24, superblock.bitmapBlocks, true);
  view.setUint32(28, superblock.inodeTableStart, true);
  view.setUint32(32, superblock.inodeTableBlocks, true);
  view.setUint32(36, superblock.dataStart, true);
  view.setUint32(40, superblock.rootIno, true);
  return block;
}

/** Byte offset of an inode inside its block, plus the block that holds it. */
export function inodeLocation(superblock: Superblock, ino: number): { block: number; offset: number } {
  const index = ino;
  return {
    block: superblock.inodeTableStart + Math.floor(index / INODES_PER_BLOCK),
    offset: (index % INODES_PER_BLOCK) * INODE_SIZE,
  };
}

export function parseInode(bytes: Uint8Array, offset: number): Inode {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const direct: number[] = [];
  for (let i = 0; i < DIRECT_BLOCKS; i += 1) direct.push(view.getUint32(offset + 24 + i * 4, true));
  return {
    type: view.getUint16(offset, true),
    links: view.getUint16(offset + 2, true),
    size: view.getUint32(offset + 4, true),
    mtime: view.getFloat64(offset + 8, true),
    ctime: view.getFloat64(offset + 16, true),
    direct,
    indirect: view.getUint32(offset + 72, true),
    doubleIndirect: view.getUint32(offset + 76, true),
  };
}

export function writeInodeBytes(bytes: Uint8Array, offset: number, inode: Inode): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint16(offset, inode.type, true);
  view.setUint16(offset + 2, inode.links, true);
  view.setUint32(offset + 4, inode.size, true);
  view.setFloat64(offset + 8, inode.mtime, true);
  view.setFloat64(offset + 16, inode.ctime, true);
  for (let i = 0; i < DIRECT_BLOCKS; i += 1) {
    view.setUint32(offset + 24 + i * 4, inode.direct[i] ?? 0, true);
  }
  view.setUint32(offset + 72, inode.indirect, true);
  view.setUint32(offset + 76, inode.doubleIndirect, true);
  // 80..127 are reserved and stay zero.
}

export interface Dirent {
  ino: number;
  name: string;
}

const decoder = new TextDecoder('utf-8', { fatal: false });

/** Read one 256-byte directory entry. Returns null for an empty slot. */
export function parseDirent(bytes: Uint8Array, offset: number): Dirent | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ino = view.getUint32(offset, true);
  if (ino === 0) return null;
  const length = bytes[offset + 4] ?? 0;
  const nameBytes = bytes.subarray(offset + 5, offset + 5 + length);
  return { ino, name: decoder.decode(nameBytes) };
}

export function writeDirent(bytes: Uint8Array, offset: number, ino: number, name: string): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const encoded = new TextEncoder().encode(name);
  if (encoded.length > MAX_NAME_BYTES) throw new Error('name too long');
  bytes.fill(0, offset, offset + DIRENT_SIZE);
  view.setUint32(offset, ino, true);
  bytes[offset + 4] = encoded.length;
  bytes.set(encoded, offset + 5);
}

/** The blocks a directory entry array occupies, given its byte size. */
export function blocksForSize(size: number): number {
  return Math.ceil(size / BLOCK_SIZE);
}
