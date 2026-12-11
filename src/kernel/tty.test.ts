import { describe, expect, it } from 'vitest';
import { Tty, TtyTable } from './tty';

describe('Tty', () => {
  it('buffers writes and drains them on read', () => {
    const tty = new Tty(1);
    tty.write('hello');
    tty.write(' world');
    expect(tty.pending()).toBe(11);
    expect(tty.read()).toBe('hello world');
    expect(tty.read()).toBe('');
  });

  it('keeps the buffer bounded and rejects bad sizes', () => {
    const tty = new Tty(2);
    tty.write('x'.repeat(70 * 1024));
    expect(tty.pending()).toBeLessThanOrEqual(64 * 1024);
    expect(() => tty.resize(0, 10)).toThrowError(/bad tty size/);
    tty.resize(120, 30);
    expect(tty.size()).toEqual({ cols: 120, rows: 30 });
  });

  it('allocates, looks up and frees ttys', () => {
    const table = new TtyTable();
    const tty = table.alloc();
    expect(table.get(tty.id)).toBe(tty);
    table.free(tty.id);
    expect(() => table.get(tty.id)).toThrowError(/no such tty/);
  });
});
