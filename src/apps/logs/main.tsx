import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

interface LogEntry {
  at: number;
  type: string;
  pid: number;
  data: string;
}

function App(): React.ReactElement {
  const [rows, setRows] = useState<LogEntry[]>([]);
  const [filter, setFilter] = useState('');
  const [types, setTypes] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [paused, setPaused] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        setRows(await sys.log.list());
      } catch {
        // Keep the previous rows.
      }
    };
    void load();
    const timer = window.setInterval(() => {
      if (!paused) void load();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [paused]);

  useEffect(() => {
    setTypes([...new Set(rows.map((row) => row.type))].sort());
  }, [rows]);

  const needle = query.trim().toLowerCase();
  const visible = rows
    .filter((row) => filter === '' || row.type === filter)
    .filter(
      (row) =>
        needle === '' ||
        row.type.toLowerCase().includes(needle) ||
        row.data.toLowerCase().includes(needle),
    )
    .slice()
    .reverse();

  const kindOf = (type: string): string => type.split('.')[0] ?? 'other';

  const copyRow = async (row: LogEntry, key: string): Promise<void> => {
    const text = `${new Date(row.at).toISOString()} ${row.type} pid=${row.pid} ${row.data}`;
    await sys.clipboard.write(text).catch(() => undefined);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(''), 1200);
  };

  return (
    <div className="logs">
      <header className="logs-head">
        <span className="logs-title">{t('logs.title')}</span>
        <select className="logs-select" value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="">{t('logs.all')}</option>
          {types.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <input
          className="logs-search"
          value={query}
          placeholder={t('logs.search')}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button
          type="button"
          className={`logs-pause${paused ? ' is-on' : ''}`}
          onClick={() => setPaused((value) => !value)}
        >
          {paused ? t('logs.resume') : t('logs.pause')}
        </button>
        <span className="logs-count">{t('logs.count').replace('{n}', String(visible.length))}</span>
      </header>
      <div className="logs-list">
        {visible.length === 0 ? <div className="logs-empty">{t('logs.empty')}</div> : null}
        {visible.map((row, index) => {
          const key = `${row.at}-${row.type}-${index}`;
          return (
            <button
              type="button"
              key={key}
              className="logs-row"
              onClick={() => void copyRow(row, key)}
              title={t('logs.copyHint')}
            >
              <span className="logs-time">{new Date(row.at).toLocaleTimeString(documentLanguage() === 'en' ? 'en-US' : 'zh-CN', { hour12: false })}</span>
              <span className={`logs-type kind-${kindOf(row.type)}`}>{row.type}</span>
              <span className="logs-pid">{row.pid}</span>
              <span className="logs-data">{row.data}</span>
              {copiedKey === key ? <span className="logs-copied">{t('logs.copied')}</span> : null}
            </button>
          );
        })}
      </div>
      <footer className="logs-foot">{t('logs.foot')}</footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
