import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import { WORDS, type Entry } from './words';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

function App(): React.ReactElement {
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [copied, setCopied] = useState('');
  const en = documentLanguage() === 'en';

  const remember = (word: string): void => {
    setHistory((previous) => [word, ...previous.filter((item) => item !== word)].slice(0, 8));
  };

  const copy = async (entry: Entry): Promise<void> => {
    await sys.clipboard.write(`${entry.en} ${entry.pos} ${entry.zh} — ${entry.example}`).catch(() => undefined);
    setCopied(entry.en);
    remember(entry.en);
    window.setTimeout(() => setCopied(''), 1400);
  };

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle === '') return WORDS.slice(0, 12);
    return WORDS.filter((entry) => entry.en.toLowerCase().includes(needle) || entry.zh.includes(query.trim())).slice(0, 40);
  }, [query]);

  return (
    <div className="dict">
      <header className="dict-head">
        <input
          className="dict-input"
          value={query}
          placeholder={t('dict.search')}
          spellCheck={false}
          autoFocus
          onChange={(event) => setQuery(event.target.value)}
        />
        <span className="dict-count">{t('dict.count').replace('{n}', String(results.length))}</span>
        {copied !== '' ? <span className="dict-copied">{t('dict.copied')}</span> : null}
      </header>

      {query.trim() === '' && history.length > 0 ? (
        <div className="dict-recent">
          <span className="dict-recent-label">{t('dict.recent')}</span>
          {history.map((word) => (
            <button key={word} type="button" className="dict-chip" onClick={() => setQuery(word)}>
              {word}
            </button>
          ))}
        </div>
      ) : null}

      <div className="dict-list">
        {results.length === 0 ? (
          <div className="dict-empty">{t('dict.empty')}</div>
        ) : (
          results.map((entry) => (
            <button type="button" key={entry.en} className="dict-entry" onClick={() => void copy(entry)}>
              <div className="dict-word">
                {entry.en} <span className="dict-pos">{entry.pos}</span>
              </div>
              <div className="dict-zh">{entry.zh}</div>
              <div className="dict-example">{entry.example}</div>
            </button>
          ))
        )}
      </div>

      <footer className="dict-foot">
        {en ? 'Offline dictionary' : '离线词典'} · {t('dict.count').replace('{n}', String(results.length))} / 40
      </footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
