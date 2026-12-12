import { describe, expect, it } from 'vitest';
import { EventBus } from '../shared/bus';
import { BLOCK_SIZE, MemoryDisk } from '../devices/disk';
import { CachedDisk } from './block-cache';
import { fsck } from './fsck';
import { JsFs } from './jsfs';
import { readSuperblock } from './layout';

const MiB = 1024 * 1024;

async function setup(blockCount = 16384): Promise<{ disk: MemoryDisk; cache: CachedDisk; fs: JsFs }> {
  const disk = new MemoryDisk(blockCount);
  const cache = new CachedDisk(disk, new EventBus());
  const fs = await JsFs.format(cache);
  return { disk, cache, fs };
}

function freshCache(disk: MemoryDisk): CachedDisk {
  return new CachedDisk(disk, new EventBus());
}

async function remount(disk: MemoryDisk): Promise<JsFs> {
  const mounted = await JsFs.mount(freshCache(disk));
  if (mounted === 'unformatted') throw new Error('disk is not formatted');
  return mounted;
}

async function writeFile(fs: JsFs, path: string, data: Uint8Array): Promise<number> {
  const { ino } = await fs.openFile(path, { create: true, truncate: true });
  return fs.write(ino, 0, data);
}

async function readFile(fs: JsFs, path: string): Promise<Uint8Array> {
  const { ino } = await fs.openFile(path, { create: false, truncate: false });
  const stat = await fs.stat(path);
  return fs.read(ino, 0, stat.size);
}

async function listDir(fs: JsFs, path: string): Promise<string[]> {
  return (await fs.readdir(path)).map((entry) => entry.name).sort();
}

async function expectClean(cache: CachedDisk): Promise<void> {
  expect(await fsck(cache)).toEqual([]);
}

describe('JSFS formatting and mounting', () => {
  it('T1 writes the documented superblock and the initial tree', async () => {
    const { disk, cache, fs } = await setup();
    const superblock = readSuperblock(await disk.read(0));
    if (superblock === 'unformatted') throw new Error('not formatted');

    expect(superblock).toEqual({
      version: 1,
      blockSize: BLOCK_SIZE,
      blockCount: 16384,
      inodeCount: 1024,
      bitmapStart: 1,
      bitmapBlocks: 1,
      inodeTableStart: 2,
      inodeTableBlocks: 32,
      dataStart: 34,
      rootIno: 1,
    });

    expect(await listDir(fs, '/')).toEqual(['apps', 'home', 'system', 'tmp']);
    expect(await listDir(fs, '/home')).toEqual(['图片', '文档']);
    expect(await listDir(fs, '/home/文档')).toEqual(['欢迎.txt']);
    expect(new TextDecoder().decode(await readFile(fs, '/home/文档/欢迎.txt'))).toContain('JS Anything');

    const stats = await fs.statfs();
    expect(stats.totalBlocks).toBe(16384);
    // Four blocks for the initial tree: root, /home, /home/文档 and the welcome file.
    expect(stats.freeBlocks).toBe(16346);
    expect(stats.totalInodes).toBe(1024);
    expect(stats.freeInodes).toBe(1015);

    expect(await JsFs.mount(freshCache(disk))).toBeInstanceOf(JsFs);
    await expectClean(cache);
  });

  it('T19 refuses a disk with a different version and changes nothing', async () => {
    const { disk } = await setup();
    const block0 = (await disk.read(0)).slice();
    new DataView(block0.buffer).setUint32(4, 2, true);
    await disk.writeBatch(new Map([[0, block0]]));
    const snapshot = disk.snapshot();

    await expect(JsFs.mount(freshCache(disk))).rejects.toThrow(/version/);
    expect(disk.snapshot()).toEqual(snapshot);
  });
});

describe('JSFS files', () => {
  it('T2 stores and returns a small file', async () => {
    const { cache, fs } = await setup();
    const data = new TextEncoder().encode('你好，JSFS。\nSecond line.');
    await writeFile(fs, '/home/a.txt', data);
    expect(await readFile(fs, '/home/a.txt')).toEqual(data);
    await expectClean(cache);
  });

  // Large block writes are slow under parallel test workers; give it headroom.
  it('T3 handles a 5 MiB file across direct, indirect and double indirect blocks', { timeout: 20_000 }, async () => {
    const { cache, fs } = await setup();
    const size = 5 * MiB;
    const data = new Uint8Array(size);
    for (let i = 0; i < size; i += 1) data[i] = i % 251;

    const before = (await fs.statfs()).freeBlocks;
    await writeFile(fs, '/home/big.bin', data);
    expect((await fs.stat('/home/big.bin')).size).toBe(size);
    expect(await readFile(fs, '/home/big.bin')).toEqual(data);

    const used = before - (await fs.statfs()).freeBlocks;
    expect(used).toBe(Math.ceil(size / BLOCK_SIZE) + 1 + 1 + 1);
    await expectClean(cache);
  });

  it('T4 leaves a hole when writing past the end', async () => {
    const { cache, fs } = await setup();
    const before = (await fs.statfs()).freeBlocks;
    const { ino } = await fs.openFile('/home/sparse.bin', { create: true, truncate: true });
    await fs.write(ino, 1_000_000, new Uint8Array(10).fill(7));

    const stat = await fs.stat('/home/sparse.bin');
    expect(stat.size).toBe(1_000_010);

    const head = await fs.read(ino, 0, 1000);
    expect(head.every((byte) => byte === 0)).toBe(true);

    const tail = await fs.read(ino, 1_000_000, 10);
    expect([...tail]).toEqual(new Array(10).fill(7));

    expect(before - (await fs.statfs()).freeBlocks).toBeLessThanOrEqual(2);
    await expectClean(cache);
  });

  it('T5 overwrites only the requested range', async () => {
    const { cache, fs } = await setup();
    const original = new Uint8Array(9000).fill(1);
    await writeFile(fs, '/home/part.bin', original);

    const { ino } = await fs.openFile('/home/part.bin', { create: false, truncate: false });
    await fs.write(ino, 4000, new Uint8Array(500).fill(2));

    const result = await fs.read(ino, 0, 9000);
    expect(result.subarray(0, 4000).every((byte) => byte === 1)).toBe(true);
    expect(result.subarray(4000, 4500).every((byte) => byte === 2)).toBe(true);
    expect(result.subarray(4500).every((byte) => byte === 1)).toBe(true);
    expect(await fs.stat('/home/part.bin')).toMatchObject({ size: 9000 });
    await expectClean(cache);
  });

  it('T6 appends repeatedly', async () => {
    const { fs } = await setup();
    const { ino } = await fs.openFile('/home/append.txt', { create: true, truncate: true });
    await fs.write(ino, 'end', new TextEncoder().encode('one'));
    await fs.write(ino, 'end', new TextEncoder().encode('two'));
    await fs.write(ino, 'end', new TextEncoder().encode('three'));

    expect(new TextDecoder().decode(await readFile(fs, '/home/append.txt'))).toBe('onetwothree');
  });

  it('T7 truncates when opened with w', async () => {
    const { cache, fs } = await setup();
    await writeFile(fs, '/home/trunc.txt', new Uint8Array(3 * BLOCK_SIZE).fill(5));
    const before = (await fs.statfs()).freeBlocks;

    const { ino } = await fs.openFile('/home/trunc.txt', { create: true, truncate: true });
    expect(await fs.read(ino, 0, 10)).toEqual(new Uint8Array(0));
    expect((await fs.statfs()).freeBlocks).toBe(before + 3);
    await expectClean(cache);
  });

  it('T8 frees every block and inode when a large file is deleted', async () => {
    const { cache, fs } = await setup();
    const before = await fs.statfs();
    await writeFile(fs, '/home/gone.bin', new Uint8Array(5 * MiB).fill(3));

    const ino = (await fs.stat('/home/gone.bin')).ino;
    await fs.unlink('/home/gone.bin', () => false);

    const after = await fs.statfs();
    expect(after.freeBlocks).toBe(before.freeBlocks);
    expect(after.freeInodes).toBe(before.freeInodes);
    expect(ino).toBeGreaterThan(1);
    await expectClean(cache);
  });

  it('T9 reuses directory slots instead of growing the directory', async () => {
    const { cache, fs } = await setup();
    await fs.mkdir('/home/many');
    for (let i = 0; i < 40; i += 1) await writeFile(fs, `/home/many/f${i}.txt`, new Uint8Array(1));

    expect((await fs.readdir('/home/many')).length).toBe(40);
    const withForty = (await fs.statfs()).freeBlocks;

    for (let i = 0; i < 8; i += 1) await fs.unlink(`/home/many/f${i}.txt`, () => false);
    for (let i = 0; i < 8; i += 1) await writeFile(fs, `/home/many/n${i}.txt`, new Uint8Array(1));

    expect((await fs.statfs()).freeBlocks).toBe(withForty);
    expect((await fs.readdir('/home/many')).length).toBe(40);
    await expectClean(cache);
  });

  it('T10 accepts long and Chinese names and rejects names over 251 bytes', async () => {
    const { cache, fs } = await setup();
    const name = '文 件 名.txt';
    await writeFile(fs, `/home/${name}`, new Uint8Array(3));
    expect(await listDir(fs, '/home')).toContain(name);

    const longName = 'a'.repeat(251);
    await writeFile(fs, `/home/${longName}`, new Uint8Array(1));
    expect(await listDir(fs, '/home')).toContain(longName);

    await expect(writeFile(fs, `/home/${'a'.repeat(252)}`, new Uint8Array(1))).rejects.toMatchObject({
      code: 'ENAMETOOLONG',
    });
    await expectClean(cache);
  });
});

describe('JSFS tree operations', () => {
  it('T11 renames within and across directories', async () => {
    const { cache, fs } = await setup();
    await fs.mkdir('/home/dir1');
    await fs.mkdir('/home/dir2');
    await writeFile(fs, '/home/dir1/a.txt', new TextEncoder().encode('a'));

    await fs.rename('/home/dir1/a.txt', '/home/dir1/b.txt');
    expect(await listDir(fs, '/home/dir1')).toEqual(['b.txt']);

    await fs.rename('/home/dir1/b.txt', '/home/dir2/c.txt');
    expect(await listDir(fs, '/home/dir1')).toEqual([]);
    expect(await listDir(fs, '/home/dir2')).toEqual(['c.txt']);
    expect(new TextDecoder().decode(await readFile(fs, '/home/dir2/c.txt'))).toBe('a');

    await writeFile(fs, '/home/dir2/d.txt', new Uint8Array(1));
    await expect(fs.rename('/home/dir2/c.txt', '/home/dir2/d.txt')).rejects.toMatchObject({ code: 'EEXIST' });
    await expect(fs.rename('/home/dir2', '/home/dir2/sub')).rejects.toMatchObject({ code: 'EINVAL' });
    await expect(fs.rename('/home/dir2/missing', '/home/x')).rejects.toMatchObject({ code: 'ENOENT' });
    await expectClean(cache);
  });

  it('T12 reports the right error for dir/file mix-ups', async () => {
    const { fs } = await setup();
    await fs.mkdir('/home/notempty');
    await writeFile(fs, '/home/notempty/a.txt', new Uint8Array(1));

    await expect(fs.rmdir('/home/notempty')).rejects.toMatchObject({ code: 'ENOTEMPTY' });
    await expect(fs.unlink('/home/notempty', () => false)).rejects.toMatchObject({ code: 'EISDIR' });
    await expect(fs.rmdir('/home/notempty/a.txt')).rejects.toMatchObject({ code: 'ENOTDIR' });
    await expect(fs.rmdir('/')).rejects.toMatchObject({ code: 'EINVAL' });
    await expect(fs.mkdir('/home/notempty')).rejects.toMatchObject({ code: 'EEXIST' });
  });
});

describe('JSFS limits and durability', () => {
  it('T13 fills the disk, reports ENOSPC and keeps everything consistent', async () => {
    const { cache, fs } = await setup(200);
    const chunk = new Uint8Array(BLOCK_SIZE).fill(9);
    const { ino } = await fs.openFile('/home/full.bin', { create: true, truncate: true });

    let written = 0;
    let failed = false;
    try {
      for (let i = 0; i < 500; i += 1) written += await fs.write(ino, 'end', chunk);
    } catch (err) {
      expect(err).toMatchObject({ code: 'ENOSPC' });
      failed = true;
    }

    expect(failed).toBe(true);
    expect((await fs.stat('/home/full.bin')).size).toBe(written);
    await expectClean(cache);

    await fs.unlink('/home/full.bin', () => false);
    await writeFile(fs, '/home/again.bin', new Uint8Array(10));
    expect((await fs.stat('/home/again.bin')).size).toBe(10);
    await expectClean(cache);
  });

  it('T14 reports ENOSPC when the inodes run out and leaves no dangling entry', async () => {
    const { cache, fs } = await setup(400);
    await fs.mkdir('/home/inodes');

    let created = 0;
    for (;;) {
      try {
        await writeFile(fs, `/home/inodes/f${created}.bin`, new Uint8Array(0));
        created += 1;
      } catch (err) {
        expect(err).toMatchObject({ code: 'ENOSPC' });
        break;
      }
      if (created > 2000) throw new Error('the inodes never ran out');
    }

    expect(created).toBeGreaterThan(900);
    expect((await fs.readdir('/home/inodes')).length).toBe(created);
    await expectClean(cache);

    await fs.unlink(`/home/inodes/f0.bin`, () => false);
    await writeFile(fs, '/home/inodes/last.bin', new Uint8Array(1));
    await expectClean(cache);
  });

  it('T15 survives a remount', async () => {
    const { disk, fs } = await setup();
    await fs.mkdir('/home/persist');
    await writeFile(fs, '/home/persist/a.txt', new TextEncoder().encode('first'));
    await fs.sync();

    const again = await remount(disk);
    expect(await listDir(again, '/home/persist')).toEqual(['a.txt']);
    expect(new TextDecoder().decode(await readFile(again, '/home/persist/a.txt'))).toBe('first');
  });

  it('T16 recovers to the last flush after a crash', async () => {
    const { disk, cache, fs } = await setup();
    await writeFile(fs, '/home/before.txt', new TextEncoder().encode('saved'));
    await fs.sync();
    const snapshot = disk.snapshot();
    expect(await fsck(cache)).toEqual([]);

    await writeFile(fs, '/home/after.txt', new TextEncoder().encode('lost'));
    disk.restore(snapshot);

    const recovered = await remount(disk);
    expect(await listDir(recovered, '/home')).toEqual(['before.txt', '图片', '文档'].sort());
    expect(await fsck(freshCache(disk))).toEqual([]);
  });

  it('T17 settles 50 concurrent operations without corrupting the disk', async () => {
    const { cache, fs } = await setup();
    await fs.mkdir('/home/parallel');

    const tasks: Promise<unknown>[] = [];
    for (let i = 0; i < 50; i += 1) {
      if (i % 5 === 0) tasks.push(fs.mkdir(`/home/parallel/dir${i}`));
      else tasks.push(writeFile(fs, `/home/parallel/f${i}.txt`, new Uint8Array(i).fill(i % 251)));
    }
    await Promise.all(tasks);

    expect((await fs.readdir('/home/parallel')).length).toBe(50);
    await expectClean(cache);
  });
});

describe('JSFS initial content', () => {
  it('mounts what format created', async () => {
    const { disk } = await setup();
    const mounted = await remount(disk);
    expect(await listDir(mounted, '/home/文档')).toEqual(['欢迎.txt']);
    expect(await fsck(freshCache(disk))).toEqual([]);
  });
});

describe('JSFS randomized model check (T18)', () => {
  it('matches a reference model for 2000 fixed-seed operations', async () => {
    const { cache, fs } = await setup();
    const dirs = new Set<string>(['/', '/apps', '/home', '/home/文档', '/home/图片', '/system', '/tmp']);
    const files = new Map<string, Uint8Array>([['/home/文档/欢迎.txt', await readFile(fs, '/home/文档/欢迎.txt')]]);
    // Mulberry32: deterministic, so a failure is reproducible.
    let seed = 0x1234_5678;
    const random = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)] as T;
    const dirList = (): string[] => [...dirs].filter((dir) => dir !== '/');
    const fileList = (): string[] => [...files.keys()];
    const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/';
    const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

    const compareTree = async (): Promise<void> => {
      const seenFiles = new Set<string>();
      const walk = async (dir: string): Promise<void> => {
        for (const entry of await fs.readdir(dir)) {
          const path = dir === '/' ? `/${entry.name}` : `${dir}/${entry.name}`;
          if (entry.type === 'dir') {
            expect(dirs.has(path), `unexpected directory ${path}`).toBe(true);
            await walk(path);
          } else {
            const expected = files.get(path);
            expect(expected, `unexpected file ${path}`).toBeDefined();
            expect(await readFile(fs, path)).toEqual(expected);
            seenFiles.add(path);
          }
        }
      };
      await walk('/');

      for (const path of files.keys()) expect(seenFiles.has(path), `missing file ${path}`).toBe(true);
      for (const dir of dirs) {
        if (dir === '/') continue;
        const parent = parentOf(dir);
        const entries = await fs.readdir(parent);
        expect(entries.some((entry) => entry.name === nameOf(dir) && entry.type === 'dir')).toBe(true);
      }
      expect(await fsck(cache)).toEqual([]);
    };

    for (let step = 0; step < 2000; step += 1) {
      const roll = random();
      try {
        if (roll < 0.2 || dirs.size <= 1) {
          const name = `d${step}`;
          const parent = pick(['/', ...dirList()]);
          const path = parent === '/' ? `/${name}` : `${parent}/${name}`;
          await fs.mkdir(path);
          dirs.add(path);
        } else if (roll < 0.55) {
          const parent = pick(['/', ...dirList()]);
          const path = parent === '/' ? `/${pick(fileList().map(nameOf).concat(`f${step}`))}` : `${parent}/f${step}.txt`;
          const size = Math.floor(random() * 12000);
          const data = new Uint8Array(size);
          for (let i = 0; i < size; i += 1) data[i] = i % 253;
          await writeFile(fs, path, data);
          files.set(path, data);
        } else if (roll < 0.7 && fileList().length > 0) {
          const path = pick(fileList());
          const extra = new Uint8Array(Math.floor(random() * 600));
          extra.fill(step % 251);
          const { ino } = await fs.openFile(path, { create: false, truncate: false });
          await fs.write(ino, 'end', extra);
          const current = files.get(path) as Uint8Array;
          const merged = new Uint8Array(current.length + extra.length);
          merged.set(current);
          merged.set(extra, current.length);
          files.set(path, merged);
        } else if (roll < 0.8 && fileList().length > 0) {
          const path = pick(fileList());
          await fs.unlink(path, () => false);
          files.delete(path);
        } else if (roll < 0.86 && fileList().length > 0) {
          const path = pick(fileList());
          const parent = parentOf(path);
          const target = parent === '/' ? `/${pick(['r1', 'r2', 'r3'])}` : `${parent}/${pick(['r1', 'r2', 'r3'])}`;
          if (!files.has(target) && !dirs.has(target)) {
            await fs.rename(path, target);
            const data = files.get(path) as Uint8Array;
            files.delete(path);
            files.set(target, data);
          }
        } else if (roll < 0.9 && dirList().length > 0) {
          const path = pick(dirList());
          const entries = await fs.readdir(path);
          if (entries.length === 0) {
            await fs.rmdir(path);
            dirs.delete(path);
          }
        } else if (fileList().length > 0) {
          const path = pick(fileList());
          expect(await readFile(fs, path)).toEqual(files.get(path));
        }
      } catch (err) {
        throw new Error(`step ${step} (roll ${roll.toFixed(3)}) failed: ${String(err)}`);
      }

      if ((step + 1) % 100 === 0) await compareTree();
    }

    expect(files.size).toBeGreaterThan(20);
    await compareTree();
  }, 120_000);
});
