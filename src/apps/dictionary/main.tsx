import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { documentLanguage, tr } from '../../shared/i18n';
import { WORDS } from './words';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

function App(): React.ReactElement {
  const [query, setQuery] = useState('');
  const en = documentLanguage() === 'en';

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
      </header>

      <div className="dict-list">
        {results.length === 0 ? (
          <div className="dict-empty">{t('dict.empty')}</div>
        ) : (
          results.map((entry) => (
            <div key={entry.en} className="dict-entry">
              <div className="dict-word">
                {entry.en} <span className="dict-pos">{entry.pos}</span>
              </div>
              <div className="dict-zh">{entry.zh}</div>
              <div className="dict-example">{entry.example}</div>
            </div>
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
