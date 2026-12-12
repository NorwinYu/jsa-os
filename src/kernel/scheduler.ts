/**
 * Cooperative round-robin CPU scheduler.
 *
 * Applications cannot be preempted inside their iframe, so the scheduler owns
 * the point where they enter the kernel: each syscall takes a CPU token, the
 * time spent in the kernel is charged to the process, and a process that burns
 * through its quantum goes to the back of the queue. Long IO calls (network,
 * dialogs) give the CPU up before they block, the way a real kernel sleeps the
 * caller.
 */
export type SchedState = 'ready' | 'running';

export interface Slice {
  pid: number;
  start: number;
  end: number;
}

export interface SchedProc {
  pid: number;
  state: SchedState;
  ticks: number;
  cpuMs: number;
  switches: number;
}

export class Scheduler {
  /** Time slice in milliseconds. */
  quantumMs = 8;

  private readonly procs = new Map<number, SchedProc>();
  private readonly queue: number[] = [];
  private readonly waiters: (() => void)[] = [];
  private current: number | null = null;
  private started = 0;
  private switchCount = 0;
  private totalMs = 0;
  private readonly log: Slice[] = [];

  register(pid: number): void {
    if (this.procs.has(pid)) return;
    this.procs.set(pid, { pid, state: 'ready', ticks: 0, cpuMs: 0, switches: 0 });
    this.queue.push(pid);
  }

  unregister(pid: number): void {
    this.procs.delete(pid);
    const at = this.queue.indexOf(pid);
    if (at >= 0) this.queue.splice(at, 1);
    if (this.current === pid) {
      this.current = null;
      this.wake();
    }
  }

  /**
   * Wait for the CPU and hold it until the returned release function runs.
   * The caller must call release exactly once (a `finally` block is safest).
   */
  async acquire(pid: number): Promise<() => void> {
    if (!this.procs.has(pid)) this.register(pid);
    while (this.current !== null && this.current !== pid) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    this.current = pid;
    const record = this.procs.get(pid);
    if (record) {
      record.state = 'running';
      record.switches += 1;
    }
    this.switchCount += 1;
    this.started = performance.now();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const elapsed = performance.now() - this.started;
      this.totalMs += elapsed;
      if (record) {
        record.cpuMs = Math.round(record.cpuMs + elapsed);
        record.ticks += 1;
        record.state = 'ready';
      }
      this.current = null;
      this.log.push({ pid, start: this.started, end: this.started + elapsed });
      if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
      // Round robin: the process that just ran goes behind everyone waiting.
      const at = this.queue.indexOf(pid);
      if (at >= 0) this.queue.splice(at, 1);
      if (this.procs.has(pid)) this.queue.push(pid);
      this.wake();
    };
  }

  /** Yield without holding the CPU, e.g. while a network call blocks. */
  sleep(pid: number): void {
    const at = this.queue.indexOf(pid);
    if (at >= 0) {
      this.queue.splice(at, 1);
      this.queue.push(pid);
    }
  }

  get running(): number | null {
    return this.current;
  }

  get switches(): number {
    return this.switchCount;
  }

  get cpuMs(): number {
    return Math.round(this.totalMs);
  }

  /** Recent CPU slices (wall clock), newest last. */
  timeline(): Slice[] {
    return this.log.slice();
  }

  /** Pids waiting for the CPU, in service order. */
  readyQueue(): number[] {
    return this.queue.slice();
  }

  list(): SchedProc[] {
    return [...this.procs.values()].map((proc) => ({ ...proc, state: this.current === proc.pid ? 'running' : 'ready' }));
  }

  private wake(): void {
    const next = this.waiters.shift();
    if (next) next();
  }
}
