/** Every observable action in the system goes through this bus (spec-kernel 2). */

export type BusEventType =
  | 'boot.step'
  | 'settings.change'
  | 'irq.key'
  | 'irq.pointer'
  | 'irq.clock'
  | 'sys.enter'
  | 'sys.exit'
  | 'disk.read'
  | 'disk.write'
  | 'disk.flush'
  | 'cache.hit'
  | 'cache.miss'
  | 'cache.dirty'
  | 'proc.spawn'
  | 'proc.ready'
  | 'proc.exit'
  | 'win.create'
  | 'win.move'
  | 'win.state'
  | 'win.focus'
  | 'win.close'
  | 'images.change'
  | 'notify'
  | 'clipboard.change'
  | 'desktop.toggleIcons'
  | 'system.reload'
  | 'system.lock';

export interface BusEvent {
  /** Starts at 1 and grows by one for every event. */
  readonly seq: number;
  /** `performance.now()` at the moment the event was emitted. */
  readonly t: number;
  readonly type: BusEventType;
  /** Related process; 0 for kernel and shell. */
  readonly pid: number;
  /** A short summary. Never file contents. */
  readonly data: unknown;
}

export type BusListener = (event: BusEvent) => void;

export interface Bus {
  emit(type: BusEventType, pid?: number, data?: unknown): void;
  subscribe(listener: BusListener): () => void;
  history(): readonly BusEvent[];
  counts(): Readonly<Record<string, number>>;
}

export const HISTORY_LIMIT = 5000;

/**
 * Synchronous event bus with a ring buffer for the inspector.
 * A throwing listener never prevents the event from reaching the others.
 */
export class EventBus implements Bus {
  private readonly buffer: (BusEvent | undefined)[] = new Array(HISTORY_LIMIT);
  private start = 0;
  private size = 0;
  private nextSeq = 1;
  private readonly listeners = new Set<BusListener>();
  private readonly byType = new Map<string, number>();

  emit(type: BusEventType, pid = 0, data?: unknown): void {
    const event: BusEvent = { seq: this.nextSeq++, t: performance.now(), type, pid, data };

    if (this.size < HISTORY_LIMIT) {
      this.buffer[(this.start + this.size) % HISTORY_LIMIT] = event;
      this.size += 1;
    } else {
      this.buffer[this.start] = event;
      this.start = (this.start + 1) % HISTORY_LIMIT;
    }

    this.byType.set(type, (this.byType.get(type) ?? 0) + 1);

    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (err) {
        console.error('bus listener failed', err);
      }
    }
  }

  subscribe(listener: BusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  history(): readonly BusEvent[] {
    const result: BusEvent[] = [];
    for (let i = 0; i < this.size; i += 1) {
      const event = this.buffer[(this.start + i) % HISTORY_LIMIT];
      if (event) result.push(event);
    }
    return result;
  }

  counts(): Readonly<Record<string, number>> {
    return Object.fromEntries(this.byType);
  }
}
