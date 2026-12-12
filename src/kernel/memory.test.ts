import { describe, expect, it } from 'vitest';
import { MemoryManager } from './memory';

describe('MemoryManager', () => {
  it('charges and releases tagged allocations', () => {
    const memory = new MemoryManager();
    memory.charge(1, 1024, 'window');
    memory.charge(1, 512, 'fd:3');
    expect(memory.usage(1)).toBe(1536);
    memory.release(1, 'fd:3');
    expect(memory.usage(1)).toBe(1024);
    memory.freeProcess(1);
    expect(memory.usage(1)).toBe(0);
    expect(memory.total).toBe(0);
  });

  it('refuses allocations past the per-process limit', () => {
    const memory = new MemoryManager();
    memory.charge(2, memory.perProcessLimit, 'window');
    expect(() => memory.charge(2, 1, 'fd:4')).toThrowError(/memory limit/);
    memory.freeProcess(2);
  });

  it('tracks the system-wide total across processes', () => {
    const memory = new MemoryManager();
    memory.charge(1, 1024, 'window');
    memory.charge(2, 2048, 'window');
    expect(memory.total).toBe(3072);
    expect(memory.list().map((entry) => entry.pid).sort()).toEqual([1, 2]);
  });
});
