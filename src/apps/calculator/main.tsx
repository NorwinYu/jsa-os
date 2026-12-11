import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

type Op = '+' | '-' | '×' | '÷';

const BUTTONS: { label: string; kind: 'num' | 'op' | 'fn' | 'eq'; span?: number; key: string }[] = [
  { label: 'C', kind: 'fn', key: 'clear' },
  { label: '±', kind: 'fn', key: 'sign' },
  { label: '%', kind: 'fn', key: 'percent' },
  { label: '÷', kind: 'op', key: 'op:÷' },
  { label: '7', kind: 'num', key: 'digit:7' },
  { label: '8', kind: 'num', key: 'digit:8' },
  { label: '9', kind: 'num', key: 'digit:9' },
  { label: '×', kind: 'op', key: 'op:×' },
  { label: '4', kind: 'num', key: 'digit:4' },
  { label: '5', kind: 'num', key: 'digit:5' },
  { label: '6', kind: 'num', key: 'digit:6' },
  { label: '−', kind: 'op', key: 'op:-' },
  { label: '1', kind: 'num', key: 'digit:1' },
  { label: '2', kind: 'num', key: 'digit:2' },
  { label: '3', kind: 'num', key: 'digit:3' },
  { label: '+', kind: 'op', key: 'op:+' },
  { label: '0', kind: 'num', key: 'digit:0', span: 2 },
  { label: '.', kind: 'num', key: 'decimal' },
  { label: '=', kind: 'eq', key: 'equals' },
];

function compute(a: number, b: number, op: Op): number {
  switch (op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '×':
      return a * b;
    case '÷':
      return b === 0 ? Number.NaN : a / b;
  }
}

function format(value: number): string {
  if (!Number.isFinite(value)) return '错误';
  const rounded = Number(value.toPrecision(12));
  return String(rounded);
}

function App() {
  const [display, setDisplay] = useState('0');
  const [acc, setAcc] = useState<number | null>(null);
  const [op, setOp] = useState<Op | null>(null);
  const [fresh, setFresh] = useState(true);

  const stateRef = useRef({ display, acc, op, fresh });
  stateRef.current = { display, acc, op, fresh };

  const press = (key: string): void => {
    const { display: current, acc, op, fresh } = stateRef.current;

    if (key.startsWith('digit:')) {
      const digit = key.slice(6);
      if (fresh) {
        setDisplay(digit);
        setFresh(false);
      } else {
        const next = current === '0' ? digit : current + digit;
        if (next.replace(/[-.]/g, '').length <= 14) setDisplay(next);
      }
      return;
    }

    if (key === 'decimal') {
      if (fresh) {
        setDisplay('0.');
        setFresh(false);
      } else if (!current.includes('.')) {
        setDisplay(`${current}.`);
      }
      return;
    }

    if (key.startsWith('op:')) {
      const nextOp = key.slice(3) as Op;
      const value = Number.parseFloat(current);
      if (acc === null || op === null) {
        setAcc(value);
      } else if (!fresh) {
        const result = compute(acc, value, op);
        setAcc(Number.isFinite(result) ? result : null);
        setDisplay(format(result));
      }
      setOp(nextOp);
      setFresh(true);
      return;
    }

    if (key === 'equals') {
      if (acc === null || op === null) return;
      const result = compute(acc, Number.parseFloat(current), op);
      setDisplay(format(result));
      setAcc(null);
      setOp(null);
      setFresh(true);
      return;
    }

    if (key === 'clear') {
      setDisplay('0');
      setAcc(null);
      setOp(null);
      setFresh(true);
      return;
    }

    if (key === 'sign') {
      if (current === '0' || current === '错误') return;
      setDisplay(current.startsWith('-') ? current.slice(1) : `-${current}`);
      return;
    }

    if (key === 'percent') {
      const value = Number.parseFloat(current);
      setDisplay(format(value / 100));
      setFresh(true);
      return;
    }

    if (key === 'backspace') {
      if (fresh) return;
      const next = current.slice(0, -1);
      setDisplay(next === '' || next === '-' ? '0' : next);
    }
  };

  const pressRef = useRef(press);
  pressRef.current = press;

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      const { key } = event;
      if (/^[0-9]$/.test(key)) {
        event.preventDefault();
        pressRef.current(`digit:${key}`);
      } else if (key === '.') {
        event.preventDefault();
        pressRef.current('decimal');
      } else if (key === '+' || key === '-') {
        event.preventDefault();
        pressRef.current(`op:${key}`);
      } else if (key === '*' || key === 'x') {
        event.preventDefault();
        pressRef.current('op:×');
      } else if (key === '/') {
        event.preventDefault();
        pressRef.current('op:÷');
      } else if (key === 'Enter' || key === '=') {
        event.preventDefault();
        pressRef.current('equals');
      } else if (key === 'Escape') {
        event.preventDefault();
        pressRef.current('clear');
      } else if (key === 'Backspace') {
        event.preventDefault();
        pressRef.current('backspace');
      } else if (key === '%') {
        event.preventDefault();
        pressRef.current('percent');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="calc">
      <div className="calc-display">
        <div className="calc-expr">
          {acc !== null ? `${format(acc)} ${op ?? ''}` : '\u00a0'}
        </div>
        <div className="calc-value">{display}</div>
      </div>
      <div className="calc-pad">
        {BUTTONS.map((button) => (
          <button
            key={button.key}
            type="button"
            className={`calc-key calc-${button.kind}`}
            style={button.span ? { gridColumn: `span ${button.span}` } : undefined}
            onClick={() => press(button.key)}
          >
            {button.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
