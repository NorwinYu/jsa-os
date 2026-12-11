import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { BLOCK_SIZE, IndexedDbDisk, MemoryDisk } from './disk';

const block = (fill: number): Uint8Array => new Uint8Array(BLOCK_SIZE).fill(fill);

describe('MemoryDisk', () => {
  it('reads unwritten blocks as zeros', async () => {
    const disk = new MemoryDisk(16);
    const data = await disk.read(3);
    expect(data.length).toBe(BLOCK_SIZE);
    expect(data.every((byte) => byte === 0)).toBe(true);
  });

  it('writes and reads batches back', async () => {
    const disk = new MemoryDisk(16);
    await disk.writeBatch(new Map([[1, block(1)], [2, block(2)]]));

    expect((await disk.read(1))[0]).toBe(1);
    expect((await disk.read(2))[0]).toBe(2);
    expect((await disk.read(3))[0]).toBe(0);
  });

  it('does not share buffers with the caller', async () => {
    const disk = new MemoryDisk(16);
    const input = block(9);
    await disk.writeBatch(new Map([[4, input]]));
    input[0] = 0;

    const output = await disk.read(4);
    expect(output[0]).toBe(9);
    output[0] = 0;
    expect((await disk.read(4))[0]).toBe(9);
  });

  it('rejects out-of-range blocks and wrong sizes', async () => {
    const disk = new MemoryDisk(4);
    await expect(disk.read(4)).rejects.toThrow(/out of range/);
    await expect(disk.writeBatch(new Map([[0, new Uint8Array(10)]]))).rejects.toThrow(/not 4096/);
  });

  it('snapshots and restores', async () => {
    const disk = new MemoryDisk(8);
    await disk.writeBatch(new Map([[1, block(5)]]));
    const snapshot = disk.snapshot();
    await disk.writeBatch(new Map([[1, block(6)]]));

    disk.restore(snapshot);
    expect((await disk.read(1))[0]).toBe(5);
    expect(snapshot.size).toBe(1);
  });
});

describe('IndexedDbDisk', () => {
  afterEach(async () => {
    await IndexedDbDisk.destroy();
  });

  it('behaves like MemoryDisk', async () => {
    const disk = await IndexedDbDisk.open(16);

    const empty = await disk.read(9);
    expect(empty.length).toBe(BLOCK_SIZE);
    expect(empty.every((byte) => byte === 0)).toBe(true);

    await disk.writeBatch(new Map([[2, block(2)], [5, block(5)]]));
    expect((await disk.read(2))[0]).toBe(2);
    expect((await disk.read(5))[0]).toBe(5);
    expect((await disk.read(6))[0]).toBe(0);

    const readAgain = await disk.read(2);
    readAgain[0] = 0;
    expect((await disk.read(2))[0]).toBe(2);
    disk.close();
  });

  it('writes a batch atomically', async () => {
    const disk = await IndexedDbDisk.open(16);
    await disk.writeBatch(new Map([[1, block(1)]]));
    await disk.writeBatch(new Map([[1, block(2)], [2, block(2)]]));

    expect((await disk.read(1))[0]).toBe(2);
    expect((await disk.read(2))[0]).toBe(2);
    disk.close();
  });

  it('can be destroyed and reopened empty', async () => {
    const first = await IndexedDbDisk.open(8);
    await first.writeBatch(new Map([[0, block(7)]]));
    expect((await first.read(0))[0]).toBe(7);
    first.close();

    await IndexedDbDisk.destroy();

    const second = await IndexedDbDisk.open(8);
    expect((await second.read(0))[0]).toBe(0);
    second.close();
  });
});
