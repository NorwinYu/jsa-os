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

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        setRows(await sys.log.list());
      } catch {
        // Keep the previous rows.
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 2000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setTypes([...new Set(rows.map((row) => row.type))].sort());
  }, [rows]);

  const visible = rows.filter((row) => filter === '' || row.type === filter).slice().reverse();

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
        <span className="logs-count">{t('logs.count').replace('{n}', String(visible.length))}</span>
      </header>
      <div className="logs-list">
        {visible.length === 0 ? <div className="logs-empty">{t('logs.empty')}</div> : null}
        {visible.map((row, index) => (
          <div key={`${row.at}-${row.type}-${index}`} className="logs-row">
            <span className="logs-time">{new Date(row.at).toLocaleTimeString(documentLanguage() === 'en' ? 'en-US' : 'zh-CN', { hour12: false })}</span>
            <span className="logs-type">{row.type}</span>
            <span className="logs-pid">{row.pid}</span>
            <span className="logs-data">{row.data}</span>
          </div>
        ))}
      </div>
      <footer className="logs-foot">{t('logs.foot')}</footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
