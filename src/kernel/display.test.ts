import { describe, expect, it } from 'vitest';
import { DisplayBuffer } from './display';

describe('DisplayBuffer', () => {
  it('writes text into cells and tracks the cursor', () => {
    const display = new DisplayBuffer(10, 3);
    display.write('hello');
    const snapshot = display.snapshot();
    expect(snapshot.cells[0]).toBe('hello     ');
    expect(snapshot.cursor).toEqual({ row: 0, col: 5 });
  });

  it('scrolls when writing past the last row', () => {
    const display = new DisplayBuffer(6, 2);
    display.write('a\nb\nc');
    const snapshot = display.snapshot();
    expect(snapshot.cells[0]).toBe('b     ');
    expect(snapshot.cells[1]).toBe('c     ');
  });

  it('honours ANSI clear and cursor placement', () => {
    const display = new DisplayBuffer(8, 3);
    display.write('old text');
    display.write('\u001b[2J');
    display.write('\u001b[2;3Hnew');
    const snapshot = display.snapshot();
    expect(snapshot.cells[1]).toBe('  new   ');
    expect(snapshot.cursor).toEqual({ row: 1, col: 5 });
  });

  it('reports framebuffer bytes for memory accounting', () => {
    const display = new DisplayBuffer(80, 24);
    expect(display.bytes).toBe(80 * 24 * 4);
  });
});
