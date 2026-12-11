/** Recursive-descent evaluator: + - × ÷ ^, parentheses, unary minus, postfix %,
 *  constants (π, e) and functions (sin, cos, tan, log, ln, sqrt, abs). */
export class CalcError extends Error {}

const FUNCTIONS: Record<string, (value: number) => number> = {
  sin: (value) => Math.sin(value),
  cos: (value) => Math.cos(value),
  tan: (value) => Math.tan(value),
  log: (value) => Math.log10(value),
  ln: (value) => Math.log(value),
  sqrt: (value) => Math.sqrt(value),
  abs: (value) => Math.abs(value),
};

export function evaluate(source: string): number {
  let index = 0;
  const input = source.replace(/\s+/g, '');
  const peek = (): string => input[index] ?? '';

  const percent = (value: number): number => {
    let result = value;
    while (peek() === '%') {
      index += 1;
      result /= 100;
    }
    return result;
  };

  const power = (): number => {
    const base = postfix();
    if (peek() === '^') {
      index += 1;
      return Math.pow(base, power());
    }
    return base;
  };

  const postfix = (): number => {
    const character = peek();
    if (character === '-' || character === '+') {
      index += 1;
      const value = power();
      return percent(character === '-' ? -value : value);
    }
    if (character === '(') {
      index += 1;
      const value = expression();
      if (peek() !== ')') throw new CalcError('calc.missingParen');
      index += 1;
      return percent(value);
    }
    if (character === 'π') {
      index += 1;
      return percent(Math.PI);
    }
    if (input.startsWith('e', index) && !/[a-z]/i.test(input.charAt(index + 1) || '')) {
      index += 1;
      return percent(Math.E);
    }
    const name = /^[a-z]+/i.exec(input.slice(index))?.[0];
    if (name && FUNCTIONS[name.toLowerCase()]) {
      index += name.length;
      if (peek() !== '(') throw new CalcError('calc.incomplete');
      index += 1;
      const argument = expression();
      if (peek() !== ')') throw new CalcError('calc.missingParen');
      index += 1;
      return percent((FUNCTIONS[name.toLowerCase()] as (value: number) => number)(argument));
    }
    let number = '';
    while (/[0-9.]/.test(peek())) {
      number += input[index];
      index += 1;
    }
    if (number === '' || number === '.' || (number.match(/\./g) ?? []).length > 1) {
      throw new CalcError('calc.incomplete');
    }
    return percent(Number.parseFloat(number));
  };

  const term = (): number => {
    let value = power();
    for (;;) {
      const character = peek();
      if (character !== '×' && character !== '÷') return value;
      index += 1;
      const right = power();
      if (character === '÷' && right === 0) throw new CalcError('calc.divZero');
      value = character === '×' ? value * right : value / right;
    }
  };

  const expression = (): number => {
    let value = term();
    for (;;) {
      const character = peek();
      if (character !== '+' && character !== '-') return value;
      index += 1;
      const right = term();
      value = character === '+' ? value + right : value - right;
    }
  };

  if (input === '') throw new CalcError('calc.empty');
  const value = expression();
  if (index !== input.length) throw new CalcError('calc.invalid');
  if (!Number.isFinite(value)) throw new CalcError('calc.badResult');
  return value;
}

export function format(value: number): string {
  const rounded = Number(value.toPrecision(12));
  if (Math.abs(rounded) >= 1e12 || (rounded !== 0 && Math.abs(rounded) < 1e-9)) return rounded.toExponential(6);
  return String(rounded);
}
