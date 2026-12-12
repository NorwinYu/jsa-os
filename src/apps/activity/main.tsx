import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

interface ProcRow {
  pid: number;
  appId: string;
  state: string;
  calls: number;
  files: number;
  startedAt: number;
  cpuMs: number;
  memory: number;
}

const formatUptime = (startedAt: number): string => {
  const seconds = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
};

const formatMemory = (bytes: number): string =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}M` : `${Math.round(bytes / 1024)}K`;

function App(): React.ReactElement {
  const [rows, setRows] = useState<ProcRow[]>([]);
  const [sortKey, setSortKey] = useState<'pid' | 'appId' | 'calls' | 'rate' | 'files' | 'cpu' | 'memory'>('pid');
  const [descending, setDescending] = useState(false);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [rates, setRates] = useState<Record<number, number>>({});
  const lastSample = useRef<{ at: number; calls: Map<number, number> }>({ at: 0, calls: new Map() });

  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<void> => {
      try {
        const list = await sys.proc.list();
        if (cancelled) return;
        const now = performance.now();
        const previous = lastSample.current;
        if (previous.at > 0) {
          const seconds = (now - previous.at) / 1000;
          const next: Record<number, number> = {};
          for (const row of list) {
            const before = previous.calls.get(row.pid) ?? row.calls;
            next[row.pid] = Math.max(0, (row.calls - before) / Math.max(0.2, seconds));
          }
          setRates(next);
        }
        lastSample.current = { at: now, calls: new Map(list.map((row) => [row.pid, row.calls])) };
        setRows(list);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const sorted = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const copy = rows.filter((row) => needle === '' || row.appId.toLowerCase().includes(needle));
    copy.sort((a, b) => {
      let diff = 0;
      if (sortKey === 'pid') diff = a.pid - b.pid;
      else if (sortKey === 'appId') diff = a.appId.localeCompare(b.appId);
      else if (sortKey === 'files') diff = a.files - b.files;
      else if (sortKey === 'cpu') diff = a.cpuMs - b.cpuMs;
      else if (sortKey === 'memory') diff = a.memory - b.memory;
      else if (sortKey === 'rate') diff = (rates[a.pid] ?? 0) - (rates[b.pid] ?? 0);
      else diff = a.calls - b.calls;
      return descending ? -diff : diff;
    });
    return copy;
  }, [rows, sortKey, descending, filter, rates]);

  const totalCalls = rows.reduce((sum, row) => sum + row.calls, 0);

  const kill = async (row: ProcRow): Promise<void> => {
    const choice = await sys.dialog.message({
      title: t('act.killTitle').replace('{app}', row.appId).replace('{pid}', String(row.pid)),
      message: t('act.killHint'),
      buttons: [t('fm.cancel'), t('act.kill')],
      kind: 'warning',
    });
    if (choice !== 1) return;
    try {
      await sys.proc.kill(row.pid);
      setRows(await sys.proc.list());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="act">
      <header className="act-head">
        <span className="act-title">{t('act.title')}</span>
        <span className="act-summary">{t('act.summary').replace('{procs}', String(rows.length)).replace('{calls}', String(totalCalls))}</span>
        <input
          className="act-filter"
          value={filter}
          placeholder={t('act.filter')}
          onChange={(event) => setFilter(event.target.value)}
        />
        <button
          type="button"
          className="act-sort"
          onClick={() => setDescending((value) => !value)}
          title={t('act.toggleOrder')}
        >
          {descending ? '↓' : '↑'}
        </button>
      </header>

      <div className="act-table">
        <div className="act-row act-row-head">
          <button type="button" className={`act-col${sortKey === 'pid' ? ' is-on' : ''}`} onClick={() => setSortKey('pid')}>
            PID
          </button>
          <button type="button" className={`act-col${sortKey === 'appId' ? ' is-on' : ''}`} onClick={() => setSortKey('appId')}>
            {t('act.app')}
          </button>
          <span>{t('act.state')}</span>
          <button type="button" className={`act-col${sortKey === 'cpu' ? ' is-on' : ''}`} onClick={() => setSortKey('cpu')}>
            CPU
          </button>
          <button type="button" className={`act-col${sortKey === 'memory' ? ' is-on' : ''}`} onClick={() => setSortKey('memory')}>
            {t('act.memory')}
          </button>
          <button type="button" className={`act-col${sortKey === 'calls' ? ' is-on' : ''}`} onClick={() => setSortKey('calls')}>
            {t('act.calls')}
          </button>
          <button type="button" className={`act-col${sortKey === 'rate' ? ' is-on' : ''}`} onClick={() => setSortKey('rate')}>
            {t('act.rate')}
          </button>
          <button type="button" className={`act-col${sortKey === 'files' ? ' is-on' : ''}`} onClick={() => setSortKey('files')}>
            {t('act.files')}
          </button>
          <span>{t('act.uptime')}</span>
          <span />
        </div>
        {rows.length === 0 ? (
          <div className="act-empty">{t('act.empty')}</div>
        ) : (
          sorted.map((row) => (
            <div key={row.pid} className="act-row">
              <span className="act-pid">{row.pid}</span>
              <span>{row.appId}</span>
              <span className={`act-state act-state-${row.state}`}>{row.state}</span>
              <span className="act-num">{row.cpuMs}</span>
              <span className="act-num">{formatMemory(row.memory)}</span>
              <span>{row.calls}</span>
              <span className="act-rate">{(rates[row.pid] ?? 0).toFixed(1)}/s</span>
              <span>{row.files}</span>
              <span>{formatUptime(row.startedAt)}</span>
              <button type="button" className="act-kill" onClick={() => void kill(row)} title={t('act.kill')}>
                ×
              </button>
            </div>
          ))
        )}
      </div>

      <footer className="act-foot">{error || t('act.hint')}</footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
