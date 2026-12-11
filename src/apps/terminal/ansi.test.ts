import { describe, expect, it } from 'vitest';
import { Screen } from './ansi';

describe('Screen', () => {
  it('writes text, wraps at the width and grows when the cursor leaves the last row', () => {
    const screen = new Screen(4, 2);
    screen.write('abcd');
    expect(screen.lines()[0]!.text).toBe('abcd');
    screen.write('efgh');
    expect(screen.lines()[1]!.text).toBe('efgh');
    screen.write('ij');
    expect(screen.lines()[0]!.text).toBe('efgh');
    expect(screen.lines()[1]!.text).toBe('ij');
  });

  it('supports colours, cursor positioning and clear', () => {
    const screen = new Screen(10, 3);
    screen.write('\u001b[32mgreen\u001b[0m');
    expect(screen.lines()[0]!.segments[0]).toEqual({ text: 'green', color: '#30d158' });
    screen.write('\u001b[2;3HX');
    expect(screen.lines()[1]!.text).toBe('  X');
    screen.write('\u001b[2J');
    expect(screen.lines().every((line) => line.text === '')).toBe(true);
    expect(screen.cursorPosition()).toEqual({ row: 0, col: 0 });
  });

  it('erases to the end of the line', () => {
    const screen = new Screen(6, 1);
    screen.write('abcdef');
    screen.write('\u001b[1;3H\u001b[K');
    expect(screen.lines()[0]!.text).toBe('ab');
  });
});
