import { BLOCK_SIZE } from '../devices/disk';
import type { BlockCache } from './block-cache';
import {
  DIRENT_SIZE,
  DIRECT_BLOCKS,
  INODE_TYPE_DIR,
  INODE_TYPE_FILE,
  INODE_TYPE_FREE,
  inodeLocation,
  parseDirent,
  parseInode,
  readSuperblock,
  type Inode,
  type Superblock,
} from './layout';

const MAX_INDIRECT = 1024;

const u32 = (bytes: Uint8Array, offset: number): number =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);

/**
 * Offline consistency check (spec-storage 11). Only used by tests; it never runs
 * in production. Returns a list of problems, empty when the filesystem is sound.
 */
export async function fsck(cache: BlockCache): Promise<string[]> {
  const problems: string[] = [];
  const superblock = readSuperblock(await cache.read(0));
  if (superblock === 'unformatted') return ['superblock: magic is missing'];

  if (superblock.version !== 1) problems.push(`superblock: version ${superblock.version}`);
  if (superblock.blockSize !== BLOCK_SIZE) problems.push(`superblock: block size ${superblock.blockSize}`);
  if (superblock.blockCount !== cache.blockCount) {
    problems.push(`superblock: ${superblock.blockCount} blocks, device has ${cache.blockCount}`);
  }
  if (superblock.rootIno < 1 || superblock.rootIno >= superblock.inodeCount) {
    problems.push(`superblock: bad root inode ${superblock.rootIno}`);
  }
  const metadataEnd = superblock.dataStart;
  if (
    superblock.bitmapStart < 1 ||
    superblock.bitmapBlocks < 1 ||
    superblock.inodeTableStart < superblock.bitmapStart + superblock.bitmapBlocks ||
    metadataEnd !== superblock.inodeTableStart + superblock.inodeTableBlocks ||
    metadataEnd >= superblock.blockCount
  ) {
    problems.push('superblock: layout is inconsistent');
  }
  if (problems.length > 0) return problems;

  const bitmap = new Uint8Array(superblock.bitmapBlocks * BLOCK_SIZE);
  for (let i = 0; i < superblock.bitmapBlocks; i += 1) {
    bitmap.set(await cache.read(superblock.bitmapStart + i), i * BLOCK_SIZE);
  }

  const inodeRefs = new Map<number, number>();
  const blockRefs = new Map<number, number>();
  const visitedInodes = new Set<number>();
  const dirsSeen = new Set<number>();

  const readInode = async (ino: number): Promise<Inode> => {
    const location = inodeLocation(superblock, ino);
    const block = await cache.read(location.block);
    return parseInode(block, location.offset);
  };

  const referenceBlock = (block: number, what: string): void => {
    if (block < superblock.dataStart || block >= superblock.blockCount) {
      problems.push(`${what}: block ${block} is outside the data area`);
      return;
    }
    blockRefs.set(block, (blockRefs.get(block) ?? 0) + 1);
  };

  const countBlocks = async (node: Inode, ino: number): Promise<void> => {
    for (let i = 0; i < DIRECT_BLOCKS; i += 1) {
      const block = node.direct[i] ?? 0;
      if (block) referenceBlock(block, `inode ${ino} direct ${i}`);
    }

    if (node.indirect) {
      referenceBlock(node.indirect, `inode ${ino} indirect`);
      const table = await cache.read(node.indirect);
      for (let i = 0; i < MAX_INDIRECT; i += 1) {
        const block = u32(table, i * 4);
        if (block) referenceBlock(block, `inode ${ino} indirect entry ${i}`);
      }
    }

    if (node.doubleIndirect) {
      referenceBlock(node.doubleIndirect, `inode ${ino} double indirect`);
      const outer = await cache.read(node.doubleIndirect);
      for (let i = 0; i < MAX_INDIRECT; i += 1) {
        const inner = u32(outer, i * 4);
        if (!inner) continue;
        referenceBlock(inner, `inode ${ino} double entry ${i}`);
        const table = await cache.read(inner);
        for (let j = 0; j < MAX_INDIRECT; j += 1) {
          const block = u32(table, j * 4);
          if (block) referenceBlock(block, `inode ${ino} double[${i}][${j}]`);
        }
      }
    }
  };

  const readData = async (node: Inode, position: number, length: number): Promise<Uint8Array> => {
    const out = new Uint8Array(length);
    let done = 0;
    while (done < length) {
      const at = position + done;
      const index = Math.floor(at / BLOCK_SIZE);
      const offset = at % BLOCK_SIZE;
      const span = Math.min(BLOCK_SIZE - offset, length - done);
      const block = await lookupBlock(node, index, cache);
      if (block !== 0) {
        const data = await cache.read(block);
        out.set(data.subarray(offset, offset + span), done);
      }
      done += span;
    }
    return out;
  };

  const walk = async (ino: number, path: string): Promise<void> => {
    if (visitedInodes.has(ino)) {
      problems.push(`${path}: inode ${ino} is reachable more than once`);
      return;
    }
    visitedInodes.add(ino);

    const node = await readInode(ino);
    if (node.type === INODE_TYPE_FREE) {
      problems.push(`${path}: inode ${ino} is free but referenced`);
      return;
    }
    if (node.type !== INODE_TYPE_FILE && node.type !== INODE_TYPE_DIR) {
      problems.push(`${path}: inode ${ino} has type ${node.type}`);
      return;
    }

    await countBlocks(node, ino);

    if (node.type !== INODE_TYPE_DIR) return;
    if (node.size % DIRENT_SIZE !== 0) {
      problems.push(`${path}: directory size ${node.size} is not a multiple of 256`);
    }

    const bytes = await readData(node, 0, node.size);
    for (let offset = 0; offset + DIRENT_SIZE <= bytes.length; offset += DIRENT_SIZE) {
      const dirent = parseDirent(bytes, offset);
      if (!dirent) continue;
      inodeRefs.set(dirent.ino, (inodeRefs.get(dirent.ino) ?? 0) + 1);
      await walk(dirent.ino, `${path === '/' ? '' : path}/${dirent.name}`);
    }
  };

  await walk(superblock.rootIno, '/');

  for (const [ino, count] of inodeRefs) {
    if (count > 1) problems.push(`inode ${ino} is referenced by ${count} directory entries`);
  }

  for (let ino = 1; ino < superblock.inodeCount; ino += 1) {
    const node = await readInode(ino);
    if (node.type === INODE_TYPE_FREE) {
      if (inodeRefs.has(ino)) problems.push(`inode ${ino} is referenced but free`);
      continue;
    }
    if (ino !== superblock.rootIno && !inodeRefs.has(ino)) {
      problems.push(`inode ${ino} is allocated but unreachable`);
    }
  }

  for (const [block, count] of blockRefs) {
    if (count > 1) problems.push(`block ${block} is referenced ${count} times`);
  }

  for (let block = 0; block < superblock.blockCount; block += 1) {
    const marked = isUsed(bitmap, block);
    const expected = block < metadataEnd || blockRefs.has(block);
    if (marked !== expected) {
      problems.push(`block ${block} is ${marked ? 'marked used' : 'marked free'} but ${expected ? 'referenced' : 'unused'}`);
    }
  }

  return problems;
}

async function lookupBlock(node: Inode, index: number, cache: BlockCache): Promise<number> {
  if (index < DIRECT_BLOCKS) return node.direct[index] ?? 0;

  if (index < DIRECT_BLOCKS + MAX_INDIRECT) {
    if (!node.indirect) return 0;
    const table = await cache.read(node.indirect);
    return u32(table, (index - DIRECT_BLOCKS) * 4);
  }

  const double = index - (DIRECT_BLOCKS + MAX_INDIRECT);
  if (!node.doubleIndirect) return 0;
  const outer = await cache.read(node.doubleIndirect);
  const inner = u32(outer, (double >> 10) * 4);
  if (!inner) return 0;
  const table = await cache.read(inner);
  return u32(table, (double & (MAX_INDIRECT - 1)) * 4);
}

function isUsed(bitmap: Uint8Array, block: number): boolean {
  return ((bitmap[block >> 3] ?? 0) & (1 << (block & 7))) !== 0;
}

export type { Superblock };
