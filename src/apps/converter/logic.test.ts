import { describe, expect, it } from 'vitest';
import { convert, format, UNITS } from './logic';

const unit = (category: keyof typeof UNITS, id: string) => {
  const found = UNITS[category].find((item) => item.id === id);
  if (!found) throw new Error(`missing ${id}`);
  return found;
};

describe('converter', () => {
  it('converts length', () => {
    expect(convert('length', 1, unit('length', 'm'), unit('length', 'cm'))).toBeCloseTo(100);
    expect(convert('length', 1, unit('length', 'mi'), unit('length', 'km'))).toBeCloseTo(1.609344);
  });

  it('converts weight and data', () => {
    expect(convert('weight', 1, unit('weight', 'kg'), unit('weight', 'lb'))).toBeCloseTo(2.2046226218);
    expect(convert('data', 1, unit('data', 'gb'), unit('data', 'mb'))).toBeCloseTo(1024);
  });

  it('converts temperature both ways', () => {
    expect(convert('temperature', 212, unit('temperature', 'f'), unit('temperature', 'c'))).toBeCloseTo(100);
    expect(convert('temperature', 0, unit('temperature', 'c'), unit('temperature', 'f'))).toBeCloseTo(32);
    expect(convert('temperature', 0, unit('temperature', 'c'), unit('temperature', 'k'))).toBeCloseTo(273.15);
  });

  it('formats without floating point noise', () => {
    expect(format(0.1 + 0.2)).toBe('0.3');
    expect(format(Number.NaN)).toBe('—');
  });
});
