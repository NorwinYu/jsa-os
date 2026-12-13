import { useEffect, useRef, useState } from 'react';
import { documentLanguage, tr } from '../../shared/i18n';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { evaluate, format } from './logic';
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

const SCI_KEYS: Key[] = [
  { label: 'sin', kind: 'fn', action: 'append:sin(' },
  { label: 'cos', kind: 'fn', action: 'append:cos(' },
  { label: 'tan', kind: 'fn', action: 'append:tan(' },
  { label: 'log', kind: 'fn', action: 'append:log(' },
  { label: 'ln', kind: 'fn', action: 'append:ln(' },
  { label: '√', kind: 'fn', action: 'append:sqrt(' },
  { label: 'x^y', kind: 'fn', action: 'append:^' },
  { label: 'π', kind: 'fn', action: 'append:π' },
];

function App() {
  const [expression, setExpression] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settled, setSettled] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [sci, setSci] = useState(false);
  const [prog, setProg] = useState(false);
  const [copied, setCopied] = useState(false);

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
        const message = err instanceof Error ? err.message : '';
        setError(message.startsWith('calc.') ? t(message) : t('calc.cannot'));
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

  useEffect(() => {
    const onCopy = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'c') return;
      if (display === '') return;
      event.preventDefault();
      void sys.clipboard.write(display).catch(() => undefined);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    };
    window.addEventListener('keydown', onCopy);
    return () => window.removeEventListener('keydown', onCopy);
  }, [display]);

  return (
    <div className="calc">
      <div className="calc-display">
        <div className="calc-expr">{settled ? expression : '\u00a0'}</div>
        <div className={`calc-value${display.length > 12 ? ' is-small' : ''}`}>{display || '0'}</div>
        <div className="calc-error">{error ?? '\u00a0'}</div>
        {copied ? <div className="calc-copied">{t('calc.copied')}</div> : null}
      </div>

      <div className="calc-history">
        {history.length === 0 ? (
          <span className="calc-history-empty">{t('calc.hint')}</span>
        ) : (
          <>
            <div className="calc-history-head">
              <span>{t('calc.history')}</span>
              <button type="button" onClick={clearHistory}>
                {t('calc.clearHistory')}
              </button>
            </div>
            {history.slice(0, 6).map((item, index) => (
            <div key={`${item.expression}-${index}`} className="calc-history-item">
              <button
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
              <button
                type="button"
                className="calc-history-action"
                title={t('calc.insertResult')}
                onClick={() => {
                  setExpression((previous) => `${previous}${item.result}`);
                  setResult(null);
                  setError(null);
                  setSettled(false);
                }}
              >
                ↵
              </button>
              <button
                type="button"
                className="calc-history-action"
                title={t('calc.copyResult')}
                onClick={() => void sys.clipboard.write(item.result).catch(() => undefined)}
              >
                ⧉
              </button>
            </div>
            ))}
          </>
        )}
      </div>

      <div className="calc-toolbar">
        <button type="button" className={`calc-sci-toggle${sci ? ' is-on' : ''}`} onClick={() => setSci((value) => !value)}>
          {t('calc.scientific')}
        </button>
        <button type="button" className={`calc-sci-toggle${prog ? ' is-on' : ''}`} onClick={() => setProg((value) => !value)}>
          {t('calc.programmer')}
        </button>
      </div>

      {prog ? (
        (() => {
          let numeric = result === null ? Number.NaN : Number(result);
          if (!Number.isFinite(numeric) && expression.trim() !== '') {
            try {
              numeric = evaluate(expression);
            } catch {
              numeric = Number.NaN;
            }
          }
          if (!Number.isFinite(numeric)) {
            return <div className="calc-bases">{t('calc.noValue')}</div>;
          }
          const whole = Math.trunc(numeric);
          const unsigned = whole >>> 0;
          const bases: [string, string][] = [
            [t('calc.hex'), unsigned.toString(16).toUpperCase()],
            [t('calc.dec'), String(whole)],
            [t('calc.oct'), unsigned.toString(8)],
            [t('calc.bin'), unsigned.toString(2).replace(/(.{4})(?=.)/g, '$1 ')],
          ];
          return (
            <div className="calc-bases">
              {bases.map(([label, value]) => (
                <button
                  key={label}
                  type="button"
                  className="calc-base-row"
                  title={t('calc.copy')}
                  onClick={() => void sys.clipboard.write(value).catch(() => undefined)}
                >
                  <span className="calc-base-label">{label}</span>
                  <span className="calc-base-value">{value}</span>
                </button>
              ))}
            </div>
          );
        })()
      ) : null}

      {sci ? (
        <div className="calc-pad calc-sci-pad">
          {SCI_KEYS.map((item) => (
            <button
              key={item.label}
              type="button"
              className={`calc-key calc-${item.kind}`}
              onClick={() => press(item.action)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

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
