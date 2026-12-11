import { describe, expect, it } from 'vitest';
import { summarizeArgs } from './syscalls';

describe('summarizeArgs', () => {
  it('quotes strings and truncates long ones', () => {
    expect(summarizeArgs(['/home/文档/a.txt'])).toBe('"/home/文档/a.txt"');
    expect(summarizeArgs(['x'.repeat(50)])).toBe(`"${'x'.repeat(40)}…"`);
  });

  it('formats numbers, booleans and nullish values', () => {
    expect(summarizeArgs([1, true, null, undefined])).toBe('1, true, null, undefined');
  });

  it('does not dump buffers, arrays or objects', () => {
    expect(summarizeArgs([new Uint8Array(120)])).toBe('<120 bytes>');
    expect(summarizeArgs([[1, 2, 3]])).toBe('[3 items]');
    expect(summarizeArgs([{ a: 1 }])).toBe('{…}');
  });

  it('caps the whole summary at 120 characters', () => {
    const summary = summarizeArgs(Array.from({ length: 20 }, () => 'abcdefghij'));
    expect(summary.length).toBe(120);
  });
});
