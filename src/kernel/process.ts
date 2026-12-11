import type { Manifest } from '../shared/protocol';
import { SysError } from '../shared/errors';

export type ProcState = 'starting' | 'running' | 'exited';

/** A file description owned by one process (spec-storage 7.2). */
export interface OpenFile {
  ino: number;
  /** Normalized path at open time, used for notifications and display. */
  path: string;
  readable: boolean;
  writable: boolean;
  append: boolean;
  offset: number;
  /** Whether anything was written through this descriptor. */
  written: boolean;
}

export interface Process {
  pid: number;
  appId: string;
  manifest: Manifest;
  args: string[];
  state: ProcState;
  /** Set once the container has been loaded and the port created. */
  port: MessagePort | null;
  fds: Map<number, OpenFile>;
  /** Extra path grants from dialogs and spawn arguments. */
  grants: Set<string>;
  /** Absolute directory this process sees as `/home` (per-user home). */
  home: string;
  /** Directories this process watches. */
  watches: Set<string>;
  dialogOpen: boolean;
  syscallCount: number;
  startedAt: number;
}

export interface ProcessTable {
  get(pid: number): Process | undefined;
  list(): readonly Process[];
  subscribe(listener: () => void): () => void;
}

export class Processes implements ProcessTable {
  private readonly map = new Map<number, Process>();
  private readonly listeners = new Set<() => void>();
  /** Cached so `useSyncExternalStore` gets a stable snapshot. */
  private current: readonly Process[] = [];

  get(pid: number): Process | undefined {
    return this.map.get(pid);
  }

  list(): readonly Process[] {
    return this.current;
  }

  add(proc: Process): void {
    this.map.set(proc.pid, proc);
    this.notify();
  }

  remove(pid: number): void {
    if (this.map.delete(pid)) this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Called by the kernel whenever a field the shell renders changes. */
  notify(): void {
    this.current = [...this.map.values()].sort((a, b) => a.pid - b.pid);
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (err) {
        console.error('process listener failed', err);
      }
    }
  }
}

export function assertPid(pid: unknown): asserts pid is number {
  if (typeof pid !== 'number' || !Number.isInteger(pid)) throw new SysError('EINVAL', 'bad pid');
}
