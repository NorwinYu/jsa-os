import type { Bus } from '../shared/bus';
import { BLOCK_SIZE, type BlockDevice } from '../devices/disk';

/** The only way the file system touches the disk (spec-storage 3). */
export interface BlockCacheStats {
  cached: number;
  dirty: number;
  hits: number;
  misses: number;
  lastFlushAt: number;
  lastFlushCount: number;
}

export interface BlockCache {
  readonly blockCount: number;
  /** Per-block access counts for the inspector heat map. */
  heat(): { block: number; count: number }[];
  read(block: number): Promise<Uint8Array>;
  write(block: number, data: Uint8Array): Promise<void>;
  discard(block: number): void;
  flush(): Promise<void>;
  stats(): BlockCacheStats;
}

/** 2048 clean blocks = 8 MiB; dirty blocks are never evicted. */
export const CACHE_LIMIT = 2048;

export class CachedDisk implements BlockCache {
  /** Map order doubles as the LRU order: least recently used first. */
  private readonly blocks = new Map<number, Uint8Array>();
  private readonly dirty = new Set<number>();
  private hits = 0;
  private misses = 0;
  private readonly access = new Map<number, number>();
  private lastFlushAt = 0;
  private lastFlushCount = 0;

  readonly blockCount: number;

  constructor(
    private readonly device: BlockDevice,
    private readonly bus: Bus,
    private readonly delay: () => Promise<void> = async () => {},
  ) {
    this.blockCount = device.blockCount;
  }

  async read(block: number): Promise<Uint8Array> {
    this.noteAccess(block);
    const cached = this.blocks.get(block);
    if (cached) {
      this.hits += 1;
      this.touch(block, cached);
      this.bus.emit('cache.hit', 0, { block });
      return cached;
    }

    this.misses += 1;
    this.bus.emit('cache.miss', 0, { block });
    this.bus.emit('disk.read', 0, { block });
    await this.delay();
    const data = await this.device.read(block);
    this.store(block, data);
    return data;
  }

  async write(block: number, data: Uint8Array): Promise<void> {
    this.noteAccess(block);
    if (data.length !== BLOCK_SIZE) throw new Error(`block ${block} is not ${BLOCK_SIZE} bytes`);
    this.store(block, data);
    this.dirty.add(block);
    this.bus.emit('cache.dirty', 0, { block });
    await this.delay();
  }

  discard(block: number): void {
    this.blocks.delete(block);
    this.dirty.delete(block);
  }

  async flush(): Promise<void> {
    if (this.dirty.size === 0) return;

    const blocks = [...this.dirty].sort((a, b) => a - b);
    const batch = new Map<number, Uint8Array>();
    for (const block of blocks) {
      this.bus.emit('disk.write', 0, { block });
      await this.delay();
      const data = this.blocks.get(block);
      if (data) batch.set(block, data);
    }
    if (batch.size === 0) return;

    // A failed transaction keeps every block dirty so the next flush retries it.
    await this.device.writeBatch(batch);

    for (const block of batch.keys()) this.dirty.delete(block);
    this.lastFlushAt = performance.now();
    this.lastFlushCount = batch.size;
    this.bus.emit('disk.flush', 0, { count: batch.size });
  }

  stats(): BlockCacheStats {
    return {
      cached: this.blocks.size,
      dirty: this.dirty.size,
      hits: this.hits,
      misses: this.misses,
      lastFlushAt: this.lastFlushAt,
      lastFlushCount: this.lastFlushCount,
    };
  }

  private noteAccess(block: number): void {
    this.access.set(block, (this.access.get(block) ?? 0) + 1);
  }

  heat(): { block: number; count: number }[] {
    return [...this.access.entries()]
      .map(([block, count]) => ({ block, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 2048);
  }

  private touch(block: number, data: Uint8Array): void {
    this.blocks.delete(block);
    this.blocks.set(block, data);
  }

  private store(block: number, data: Uint8Array): void {
    this.blocks.delete(block);
    this.blocks.set(block, data);
    if (this.blocks.size <= CACHE_LIMIT) return;

    for (const key of this.blocks.keys()) {
      if (key === block || this.dirty.has(key)) continue;
      this.blocks.delete(key);
      return;
    }
  }
}
