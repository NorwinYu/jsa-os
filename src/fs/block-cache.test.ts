import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../shared/bus';
import { BLOCK_SIZE, MemoryDisk } from '../devices/disk';
import { CACHE_LIMIT, CachedDisk } from './block-cache';

const block = (fill: number): Uint8Array => new Uint8Array(BLOCK_SIZE).fill(fill);

class FlakyDisk extends MemoryDisk {
  failNext = false;
  batches: Map<number, Uint8Array>[] = [];

  override async writeBatch(blocks: Map<number, Uint8Array>): Promise<void> {
    this.batches.push(new Map(blocks));
    if (this.failNext) {
      this.failNext = false;
      throw new Error('device error');
    }
    await super.writeBatch(blocks);
  }
}

describe('CachedDisk', () => {
  let disk: FlakyDisk;
  let bus: EventBus;
  let cache: CachedDisk;

  beforeEach(() => {
    disk = new FlakyDisk(CACHE_LIMIT + 200);
    bus = new EventBus();
    cache = new CachedDisk(disk, bus);
  });

  it('counts hits and misses and emits both events', async () => {
    await cache.read(1);
    await cache.read(1);

    const events = bus.history().map((event) => event.type);
    expect(events.filter((type) => type === 'cache.miss')).toHaveLength(1);
    expect(events.filter((type) => type === 'cache.hit')).toHaveLength(1);
    expect(events.filter((type) => type === 'disk.read')).toHaveLength(1);

    const stats = cache.stats();
    expect(stats.hits).toBe(1);
    expect(stats.misses).toBe(1);
    expect(stats.cached).toBe(1);
  });

  it('keeps writes in memory until a flush', async () => {
    await cache.write(2, block(2));
    expect(disk.batches).toHaveLength(0);
    expect(cache.stats().dirty).toBe(1);
    expect(bus.history().some((event) => event.type === 'cache.dirty')).toBe(true);

    await cache.flush();
    expect(disk.batches).toHaveLength(1);
    expect(cache.stats().dirty).toBe(0);
    expect((await disk.read(2))[0]).toBe(2);
  });

  it('flushes every dirty block in one sorted batch', async () => {
    await cache.write(5, block(5));
    await cache.write(3, block(3));
    await cache.write(4, block(4));
    await cache.flush();

    const batch = disk.batches[0];
    expect([...(batch?.keys() ?? [])]).toEqual([3, 4, 5]);
    expect(bus.history().filter((event) => event.type === 'disk.write')).toHaveLength(3);
    expect(bus.history().filter((event) => event.type === 'disk.flush')).toHaveLength(1);
  });

  it('keeps dirty blocks when the device fails', async () => {
    await cache.write(6, block(6));
    disk.failNext = true;

    await expect(cache.flush()).rejects.toThrow(/device error/);
    expect(cache.stats().dirty).toBe(1);

    await cache.flush();
    expect((await disk.read(6))[0]).toBe(6);
    expect(cache.stats().dirty).toBe(0);
  });

  it('does nothing when there is nothing dirty', async () => {
    await cache.flush();
    expect(disk.batches).toHaveLength(0);
    expect(bus.history().filter((event) => event.type === 'disk.flush')).toHaveLength(0);
  });

  it('evicts clean blocks but never dirty ones', async () => {
    await cache.write(7, block(7));
    for (let i = 0; i < CACHE_LIMIT + 10; i += 1) await cache.read(100 + i);

    const stats = cache.stats();
    expect(stats.cached).toBeLessThanOrEqual(CACHE_LIMIT);
    expect(stats.dirty).toBe(1);

    await cache.flush();
    expect((await disk.read(7))[0]).toBe(7);
  });

  it('discards a block from the cache and the dirty set', async () => {
    await cache.write(8, block(8));
    cache.discard(8);
    expect(cache.stats().cached).toBe(0);
    expect(cache.stats().dirty).toBe(0);

    await cache.flush();
    expect(disk.batches).toHaveLength(0);
  });

  it('rejects blocks of the wrong size', async () => {
    await expect(cache.write(1, new Uint8Array(10))).rejects.toThrow(/not 4096/);
  });
});
