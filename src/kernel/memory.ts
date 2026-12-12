import { SysError } from '../shared/errors';

/**
 * Physical memory manager. Every process gets a hard quota; the kernel charges
 * the resources it owns for that process (window backing store, file
 * descriptors, pseudo terminals) and refuses allocations past the limit.
 */
export class MemoryManager {
  readonly totalLimit = 512 * 1024 * 1024;
  readonly perProcessLimit = 32 * 1024 * 1024;

  private readonly used = new Map<number, Map<string, number>>();

  private bytesOf(pid: number): number {
    let total = 0;
    for (const bytes of this.used.get(pid)?.values() ?? []) total += bytes;
    return total;
  }

  charge(pid: number, bytes: number, tag: string): void {
    if (!Number.isFinite(bytes) || bytes < 0) throw new SysError('EINVAL', 'bad allocation');
    const owned = this.used.get(pid) ?? new Map<string, number>();
    const next = this.bytesOf(pid) + bytes;
    if (next > this.perProcessLimit) throw new SysError('ENOMEM', `process memory limit reached (${tag})`);
    if (this.total + bytes > this.totalLimit) throw new SysError('ENOMEM', 'system memory exhausted');
    owned.set(tag, (owned.get(tag) ?? 0) + bytes);
    this.used.set(pid, owned);
  }

  release(pid: number, tag: string): void {
    const owned = this.used.get(pid);
    if (!owned) return;
    owned.delete(tag);
    if (owned.size === 0) this.used.delete(pid);
  }

  freeProcess(pid: number): void {
    this.used.delete(pid);
  }

  usage(pid: number): number {
    return this.bytesOf(pid);
  }

  get total(): number {
    let total = 0;
    for (const pid of this.used.keys()) total += this.bytesOf(pid);
    return total;
  }

  list(): { pid: number; bytes: number }[] {
    return [...this.used.keys()].map((pid) => ({ pid, bytes: this.bytesOf(pid) }));
  }
}
