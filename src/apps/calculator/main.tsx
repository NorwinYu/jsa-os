import { useEffect, useRef, useState } from 'react';
import { documentLanguage, tr } from '../../shared/i18n';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import './style.css';

interface Key {
  label: string;
  kind: 'num' | 'op' | 'fn' | 'eq';
  span?: number;
  action: string;
}

const t = (key: string): string => tr(documentLanguage(), key);

const HISTORY_FILE = '/home/计算器历史.json';
const HISTORY_LIMIT = 50;

interface HistoryEntry {
  expression: string;
  result: string;
}

const KEYS: Key[] = [
  { label: 'C', kind: 'fn', action: 'clear' },
  { label: '(', kind: 'fn', action: 'append:(' },
  { label: ')', kind: 'fn', action: 'append:)' },
  { label: '⌫', kind: 'fn', action: 'back' },
  { label: '7', kind: 'num', action: 'append:7' },
  { label: '8', kind: 'num', action: 'append:8' },
  { label: '9', kind: 'num', action: 'append:9' },
  { label: '÷', kind: 'op', action: 'append:÷' },
  { label: '4', kind: 'num', action: 'append:4' },
  { label: '5', kind: 'num', action: 'append:5' },
  { label: '6', kind: 'num', action: 'append:6' },
  { label: '×', kind: 'op', action: 'append:×' },
  { label: '1', kind: 'num', action: 'append:1' },
  { label: '2', kind: 'num', action: 'append:2' },
  { label: '3', kind: 'num', action: 'append:3' },
  { label: '−', kind: 'op', action: 'append:-' },
  { label: '0', kind: 'num', action: 'append:0' },
  { label: '.', kind: 'num', action: 'append:.' },
  { label: '%', kind: 'op', action: 'append:%' },
  { label: '+', kind: 'op', action: 'append:+' },
  { label: '=', kind: 'eq', span: 4, action: 'equals' },
];

/** Recursive-descent evaluator: + - × ÷, parentheses, unary minus and a postfix %. */
function evaluate(source: string): number {
  let index = 0;
  const input = source.replace(/\s+/g, '');
  const peek = (): string => input[index] ?? '';

  const primary = (): number => {
    const character = peek();
    if (character === '-' || character === '+') {
      index += 1;
      const value = primary();
      return character === '-' ? -value : value;
    }
    if (character === '(') {
      index += 1;
      const value = expression();
      if (peek() !== ')') throw new Error(t('calc.missingParen'));
      index += 1;
      return percent(value);
    }
    let number = '';
    while (/[0-9.]/.test(peek())) {
      number += input[index];
      index += 1;
    }
    if (number === '' || number === '.' || (number.match(/\./g) ?? []).length > 1) {
      throw new Error(t('calc.incomplete'));
    }
    return percent(Number.parseFloat(number));
  };

  const percent = (value: number): number => {
    let result = value;
    while (peek() === '%') {
      index += 1;
      result /= 100;
    }
    return result;
  };

  const term = (): number => {
    let value = primary();
    for (;;) {
      const character = peek();
      if (character !== '×' && character !== '÷') return value;
      index += 1;
      const right = primary();
      if (character === '÷' && right === 0) throw new Error(t('calc.divZero'));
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

  if (input === '') throw new Error(t('calc.empty'));
  const value = expression();
  if (index !== input.length) throw new Error(t('calc.invalid'));
  if (!Number.isFinite(value)) throw new Error(t('calc.badResult'));
  return value;
}

function format(value: number): string {
  const rounded = Number(value.toPrecision(12));
  if (Math.abs(rounded) >= 1e12 || (rounded !== 0 && Math.abs(rounded) < 1e-9)) return rounded.toExponential(6);
  return String(rounded);
}

function App() {
  const [expression, setExpression] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settled, setSettled] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const stateRef = useRef({ expression, result, settled });
  stateRef.current = { expression, result, settled };

  useEffect(() => {
    void (async () => {
      try {
        const text = await sys.fs.readText(HISTORY_FILE);
        const parsed = JSON.parse(text) as unknown;
        if (Array.isArray(parsed)) {
          const entries = parsed
            .filter(
              (item): item is HistoryEntry =>
                typeof item === 'object' &&
                item !== null &&
                typeof (item as HistoryEntry).expression === 'string' &&
                typeof (item as HistoryEntry).result === 'string',
            )
            .slice(0, HISTORY_LIMIT);
          setHistory(entries);
        }
      } catch {
        // A missing history file is normal on first run.
      }
    })();
  }, []);

  const persist = (entries: HistoryEntry[]): void => {
    void sys.fs.writeText(HISTORY_FILE, JSON.stringify(entries, null, 2)).catch(() => {
      // The history is a convenience; failing to save it must not break the calculator.
    });
  };

  const clearHistory = (): void => {
    setHistory([]);
    persist([]);
  };

  const press = (action: string): void => {
    const { expression, settled } = stateRef.current;

    if (action === 'clear') {
      setExpression('');
      setResult(null);
      setError(null);
      setSettled(false);
      return;
    }

    if (action === 'back') {
      if (settled) {
        setExpression('');
        setResult(null);
        setSettled(false);
        return;
      }
      setExpression(expression.slice(0, -1));
      setError(null);
      return;
    }

    if (action === 'equals') {
      if (expression.trim() === '') return;
      try {
        const value = evaluate(expression);
        const text = format(value);
        setResult(text);
        setError(null);
        setSettled(true);
        setHistory((previous) => {
          const next = [{ expression, result: text }, ...previous].slice(0, HISTORY_LIMIT);
          persist(next);
          return next;
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : t('calc.cannot'));
        setSettled(false);
      }
      return;
    }

    if (action.startsWith('append:')) {
      const token = action.slice(7);
      const base = settled ? '' : expression;
      if (settled) {
        setResult(null);
        setSettled(false);
      }
      setError(null);
      setExpression(base + token);
    }
  };

  const pressRef = useRef(press);
  pressRef.current = press;

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      const { key } = event;
      const map: Record<string, string> = {
        Enter: 'equals',
        '=': 'equals',
        Escape: 'clear',
        Backspace: 'back',
        '(': 'append:(',
        ')': 'append:)',
        '+': 'append:+',
        '-': 'append:-',
        '*': 'append:×',
        x: 'append:×',
        X: 'append:×',
        '/': 'append:÷',
        '%': 'append:%',
        '.': 'append:.',
      };
      if (map[key]) {
        event.preventDefault();
        pressRef.current(map[key] as string);
      } else if (/^[0-9]$/.test(key)) {
        event.preventDefault();
        pressRef.current(`append:${key}`);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const display = result ?? expression;

  return (
    <div className="calc">
      <div className="calc-display">
        <div className="calc-expr">{settled ? expression : '\u00a0'}</div>
        <div className={`calc-value${display.length > 12 ? ' is-small' : ''}`}>{display || '0'}</div>
        <div className="calc-error">{error ?? '\u00a0'}</div>
      </div>

      <div className="calc-history">
        {history.length === 0 ? (
          <span className="calc-history-empty">{t('calc.hint')}</span>
        ) : (
          <>
            <div className="calc-history-head">
              <span>{t('calc.history')}</span>
              <button type="button" onClick={clearHistory}>
                清空
              </button>
            </div>
            {history.slice(0, 6).map((item, index) => (
            <button
              key={`${item.expression}-${index}`}
              type="button"
              className="calc-history-row"
              onClick={() => {
                setExpression(item.expression);
                setResult(null);
                setError(null);
                setSettled(false);
              }}
            >
              <span>{item.expression}</span>
              <span>= {item.result}</span>
            </button>
            ))}
          </>
        )}
      </div>

      <div className="calc-pad">
        {KEYS.map((item) => (
          <button
            key={item.label}
            type="button"
            className={`calc-key calc-${item.kind}`}
            style={item.span ? { gridColumn: `span ${item.span}` } : undefined}
            onClick={() => press(item.action)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
