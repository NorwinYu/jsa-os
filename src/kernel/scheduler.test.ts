import { describe, expect, it } from 'vitest';
import { Scheduler } from './scheduler';

describe('Scheduler', () => {
  it('serialises syscalls: only one process holds the CPU', async () => {
    const scheduler = new Scheduler();
    scheduler.register(1);
    scheduler.register(2);

    const order: string[] = [];
    const first = await scheduler.acquire(1);
    let secondHeld = false;
    const secondPromise = scheduler.acquire(2).then((release) => {
      secondHeld = true;
      order.push('2');
      return release;
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(secondHeld).toBe(false);
    expect(scheduler.running).toBe(1);
    order.push('1');
    first();

    const second = await secondPromise;
    expect(secondHeld).toBe(true);
    expect(scheduler.running).toBe(2);
    second();
    expect(scheduler.running).toBeNull();
    expect(order).toEqual(['1', '2']);
  });

  it('keeps round-robin order and charges CPU time', async () => {
    const scheduler = new Scheduler();
    scheduler.register(1);
    scheduler.register(2);

    const release = await scheduler.acquire(1);
    // Burn a little time so the accounting is non-zero.
    const until = performance.now() + 3;
    while (performance.now() < until) {
      // busy wait
    }
    release();

    const stats = scheduler.list();
    expect(stats.map((proc) => proc.pid)).toEqual([1, 2]);
    expect(stats[0]?.ticks).toBe(1);
    expect(stats[0]?.cpuMs).toBeGreaterThanOrEqual(3);
    expect(scheduler.switches).toBe(1);
    expect(scheduler.cpuMs).toBeGreaterThanOrEqual(3);
    expect(scheduler.timeline().map((slice) => slice.pid)).toEqual([1]);
    expect(scheduler.timeline()[0]!.end).toBeGreaterThanOrEqual(scheduler.timeline()[0]!.start);
  });

  it('drops a killed process from the queue and frees the token', async () => {
    const scheduler = new Scheduler();
    scheduler.register(7);
    const release = await scheduler.acquire(7);
    scheduler.unregister(7);
    release();
    expect(scheduler.list()).toEqual([]);
    expect(scheduler.running).toBeNull();
  });
});
