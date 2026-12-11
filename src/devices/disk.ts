/** The block device only knows fixed-size blocks; it never emits events (spec-storage 2). */

export const BLOCK_SIZE = 4096;
export const DEFAULT_BLOCK_COUNT = 16384; // 64 MiB

export interface BlockDevice {
  readonly blockCount: number;
  /** Always returns a freshly allocated 4096-byte array. */
  read(block: number): Promise<Uint8Array>;
  /** Writes every block or none of them. */
  writeBatch(blocks: Map<number, Uint8Array>): Promise<void>;
}

const zeros = (): Uint8Array => new Uint8Array(BLOCK_SIZE);

/** In-memory device for tests and for the fsck snapshots. */
export class MemoryDisk implements BlockDevice {
  private readonly blocks = new Map<number, Uint8Array>();

  constructor(readonly blockCount = DEFAULT_BLOCK_COUNT) {}

  async read(block: number): Promise<Uint8Array> {
    this.assertBlock(block);
    const stored = this.blocks.get(block);
    return stored ? new Uint8Array(stored) : zeros();
  }

  async writeBatch(blocks: Map<number, Uint8Array>): Promise<void> {
    for (const [block, data] of blocks) {
      this.assertBlock(block);
      if (data.length !== BLOCK_SIZE) throw new Error(`block ${block} is not ${BLOCK_SIZE} bytes`);
      this.blocks.set(block, new Uint8Array(data));
    }
  }

  /** Deep copy of every written block, used to simulate a crash before the next flush. */
  snapshot(): Map<number, Uint8Array> {
    const copy = new Map<number, Uint8Array>();
    for (const [block, data] of this.blocks) copy.set(block, new Uint8Array(data));
    return copy;
  }

  restore(snapshot: Map<number, Uint8Array>): void {
    this.blocks.clear();
    for (const [block, data] of snapshot) this.blocks.set(block, new Uint8Array(data));
  }

  private assertBlock(block: number): void {
    if (!Number.isInteger(block) || block < 0 || block >= this.blockCount) {
      throw new Error(`block ${block} out of range`);
    }
  }
}

const DB_NAME = 'js-anything-disk';
const STORE = 'blocks';

/** The real device. One IndexedDB transaction per flush is what keeps JSFS consistent. */
export class IndexedDbDisk implements BlockDevice {
  readonly blockCount: number;
  private readonly db: IDBDatabase;

  private constructor(db: IDBDatabase, blockCount: number) {
    this.db = db;
    this.blockCount = blockCount;
  }

  static async open(blockCount = DEFAULT_BLOCK_COUNT): Promise<IndexedDbDisk> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('could not open the disk'));
    });

    void (globalThis.navigator as Navigator | undefined)?.storage?.persist?.().catch(() => {
      // The browser may refuse; that only means the data can be evicted.
    });

    return new IndexedDbDisk(db, blockCount);
  }

  async read(block: number): Promise<Uint8Array> {
    const stored = await new Promise<ArrayBuffer | undefined>((resolve, reject) => {
      const tx = this.db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(block) as IDBRequest<ArrayBuffer | undefined>;
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('read failed'));
    });
    if (!stored || stored.byteLength !== BLOCK_SIZE) return zeros();
    return new Uint8Array(stored.slice(0));
  }

  async writeBatch(blocks: Map<number, Uint8Array>): Promise<void> {
    if (blocks.size === 0) return;
    await new Promise<void>((resolve, reject) => {
      const tx = this.db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      for (const [block, data] of blocks) {
        store.put(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), block);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('write aborted'));
    });
  }

  close(): void {
    this.db.close();
  }

  /** Used by "reinstall the system". */
  static async destroy(): Promise<void> {
    await new Promise<void>((resolve) => {
      const request = indexedDB.deleteDatabase(DB_NAME);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      request.onblocked = () => resolve();
    });
  }
}
