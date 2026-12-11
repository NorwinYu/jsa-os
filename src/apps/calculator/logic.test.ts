import { describe, expect, it } from 'vitest';
import { evaluate, format } from './logic';

describe('evaluate', () => {
  it('keeps the basic arithmetic and percentages', () => {
    expect(evaluate('1+2×3')).toBe(7);
    expect(evaluate('(1+2)×3')).toBe(9);
    expect(evaluate('50%')).toBe(0.5);
    expect(evaluate('-4+1')).toBe(-3);
  });

  it('supports powers and constants', () => {
    expect(evaluate('2^10')).toBe(1024);
    expect(evaluate('2^3^2')).toBe(512);
    expect(format(evaluate('π'))).toBe('3.14159265359');
  });

  it('supports scientific functions', () => {
    expect(evaluate('sqrt(9)')).toBe(3);
    expect(evaluate('log(1000)')).toBe(3);
    expect(evaluate('abs(-5)+1')).toBe(6);
    expect(evaluate('sin(0)')).toBe(0);
  });

  it('reports bad input', () => {
    expect(() => evaluate('1+')).toThrow(/calc\.incomplete/);
    expect(() => evaluate('(1+2')).toThrow(/calc\.missingParen/);
    expect(() => evaluate('1÷0')).toThrow(/calc\.divZero/);
  });
});
