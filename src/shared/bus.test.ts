import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus, HISTORY_LIMIT } from './bus';

describe('EventBus', () => {
  let bus: EventBus;

  beforeEach(() => {
    bus = new EventBus();
  });

  it('assigns increasing sequence numbers and keeps history in order', () => {
    bus.emit('irq.clock', 0, { tick: 1 });
    bus.emit('proc.spawn', 3, { appId: 'hello' });

    const history = bus.history();
    expect(history.map((e) => e.seq)).toEqual([1, 2]);
    expect(history.map((e) => e.type)).toEqual(['irq.clock', 'proc.spawn']);
    expect(history[1]?.pid).toBe(3);
  });

  it('calls listeners synchronously in subscription order', () => {
    const calls: string[] = [];
    bus.subscribe(() => calls.push('first'));
    bus.subscribe(() => calls.push('second'));
    bus.emit('win.focus');
    expect(calls).toEqual(['first', 'second']);
  });

  it('keeps the newest HISTORY_LIMIT events', () => {
    for (let i = 0; i < HISTORY_LIMIT + 10; i += 1) bus.emit('irq.clock', 0, { tick: i });

    const history = bus.history();
    expect(history.length).toBe(HISTORY_LIMIT);
    expect(history[0]?.seq).toBe(11);
    expect(history[history.length - 1]?.seq).toBe(HISTORY_LIMIT + 10);
  });

  it('does not let a throwing listener block the others', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const seen: number[] = [];
    bus.subscribe(() => {
      throw new Error('boom');
    });
    bus.subscribe((e) => seen.push(e.seq));

    expect(() => bus.emit('cache.hit', 0, { block: 1 })).not.toThrow();
    expect(seen).toEqual([1]);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('stops notifying after unsubscribe', () => {
    let count = 0;
    const off = bus.subscribe(() => (count += 1));
    bus.emit('win.focus');
    off();
    bus.emit('win.focus');
    expect(count).toBe(1);
  });

  it('counts events per type since boot', () => {
    bus.emit('disk.read');
    bus.emit('disk.read');
    bus.emit('sys.enter');

    expect(bus.counts()).toEqual({ 'disk.read': 2, 'sys.enter': 1 });
  });
});
