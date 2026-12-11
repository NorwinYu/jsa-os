import type { Bus } from '../shared/bus';

/** One `irq.clock` per second, and one flush hook per tick (spec-kernel 3.1). */
export class Clock {
  private timer: ReturnType<typeof setInterval> | null = null;
  private tick = 0;

  constructor(
    private readonly bus: Bus,
    private readonly onTick: () => void,
    private readonly periodMs = 1000,
  ) {}

  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => {
      this.tick += 1;
      this.bus.emit('irq.clock', 0, { tick: this.tick });
      try {
        this.onTick();
      } catch (err) {
        console.error('clock tick failed', err);
      }
    }, this.periodMs);
  }

  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  get currentTick(): number {
    return this.tick;
  }
}
