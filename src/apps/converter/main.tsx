import { useMemo, useState } from 'react';
import { sys } from '@js-anything/sdk';
import { createRoot } from 'react-dom/client';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';
import { convert, format, UNITS, type Category, type Unit } from './logic';

const t = (key: string): string => tr(documentLanguage(), key);

const label = (unit: Unit, en: boolean): string => (en ? unit.labelEn : unit.labelZh);

function App(): React.ReactElement {
  const en = documentLanguage() === 'en';
  const [category, setCategory] = useState<Category>('length');
  const units = UNITS[category];
  const [from, setFrom] = useState('m');
  const [to, setTo] = useState('cm');
  const [input, setInput] = useState('1');
  const [copied, setCopied] = useState(false);
  const [recent, setRecent] = useState<{ category: Category; from: string; to: string; input: string; result: string }[]>([]);

  const fromUnit = units.find((unit) => unit.id === from) ?? units[0]!;
  const toUnit = units.find((unit) => unit.id === to) ?? units[1] ?? units[0]!;
  const value = Number(input.replace(',', '.'));
  const result = useMemo(
    () => (Number.isFinite(value) ? format(convert(category, value, fromUnit, toUnit)) : '—'),
    [category, value, fromUnit, toUnit],
  );

  const changeCategory = (next: Category): void => {
    setCategory(next);
    const list = UNITS[next];
    setFrom(list[0]!.id);
    setTo((list[1] ?? list[0]!).id);
  };

  return (
    <div className="conv">
      <div className="conv-categories">
        {(['length', 'weight', 'temperature', 'data', 'time'] as Category[]).map((item) => (
          <button
            key={item}
            type="button"
            className={`conv-category${item === category ? ' is-active' : ''}`}
            onClick={() => changeCategory(item)}
          >
            {t(`conv.${item}`)}
          </button>
        ))}
      </div>

      <div className="conv-row">
        <input
          className="conv-input"
          value={input}
          inputMode="decimal"
          onChange={(event) => setInput(event.target.value)}
          aria-label={t('conv.value')}
        />
        <select className="conv-select" value={from} onChange={(event) => setFrom(event.target.value)}>
          {units.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {label(unit, en)}
            </option>
          ))}
        </select>
      </div>

      <div className="conv-equals">=</div>

      <div className="conv-row">
        <div className="conv-output">{result}</div>
        <button
          type="button"
          className="conv-button conv-copy"
          disabled={result === '—'}
          onClick={() => {
            if (result === '—') return;
            void sys.clipboard.write(result).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1200);
              setRecent((previous) =>
                [
                  { category, from, to, input, result },
                  ...previous.filter(
                    (item) =>
                      !(item.category === category && item.from === from && item.to === to && item.input === input),
                  ),
                ].slice(0, 5),
              );
            }).catch(() => undefined);
          }}
        >
          {copied ? t('conv.copied') : t('conv.copy')}
        </button>
        <select className="conv-select" value={to} onChange={(event) => setTo(event.target.value)}>
          {units.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {label(unit, en)}
            </option>
          ))}
        </select>
      </div>

      <div className="conv-formula">
        {t('conv.formula')
          .replace('{a}', format(1))
          .replace('{from}', label(fromUnit, en))
          .replace('{b}', format(convert(category, 1, fromUnit, toUnit)))
          .replace('{to}', label(toUnit, en))}
      </div>

      {recent.length > 0 ? (
        <div className="conv-recent">
          <span className="conv-recent-label">{t('conv.recent')}</span>
          {recent.map((item) => (
            <button
              key={`${item.category}-${item.from}-${item.to}-${item.input}`}
              type="button"
              className="conv-chip"
              onClick={() => {
                setCategory(item.category);
                setFrom(item.from);
                setTo(item.to);
                setInput(item.input);
              }}
            >
              {item.input} → {item.result}
            </button>
          ))}
        </div>
      ) : null}

      <div className="conv-swap">
        <button
          type="button"
          className="conv-button"
          onClick={() => {
            setFrom(to);
            setTo(from);
            setInput(result === '—' ? input : result);
          }}
        >
          {t('conv.swap')}
        </button>
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
