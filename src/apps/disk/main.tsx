import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

interface StatFs {
  blockSize: number;
  totalBlocks: number;
  freeBlocks: number;
  totalInodes: number;
  freeInodes: number;
}

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
};

function App(): React.ReactElement {
  const [stat, setStat] = useState<StatFs | null>(null);
  const [cache, setCache] = useState<{ cached: number; dirty: number; hits: number; misses: number; lastFlushCount: number } | null>(null);
  const [notice, setNotice] = useState('');
  const [usage, setUsage] = useState<{ path: string; bytes: number }[]>([]);
  const [scan, setScan] = useState<{ running: boolean; dirs: number; files: number; bytes: number; errors: number; ms: number } | null>(null);

  const measure = async (path: string, budget: { count: number }): Promise<number> => {
    if (budget.count <= 0) return 0;
    budget.count -= 1;
    let total = 0;
    let entries: { name: string; type: string }[] = [];
    try {
      entries = await sys.fs.readdir(path);
    } catch {
      return 0;
    }
    for (const entry of entries) {
      const child = `${path === '/' ? '' : path}/${entry.name}`;
      try {
        if (entry.type === 'dir') {
          total += await measure(child, budget);
        } else {
          total += (await sys.fs.stat(child)).size;
        }
      } catch {
        // Skip unreadable entries.
      }
    }
    return total;
  };
  const [error, setError] = useState('');

  const refresh = async (): Promise<void> => {
    try {
      setStat(await sys.fs.statfs());
      setCache(await sys.disk.cache());
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void (async () => {
      const result: { path: string; bytes: number }[] = [];
      for (const path of ['/home', '/apps', '/system']) {
        result.push({ path, bytes: await measure(path, { count: 4000 }) });
      }
      setUsage(result);
    })();
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    return () => window.clearInterval(timer);
  }, []);

  const total = stat ? stat.totalBlocks * stat.blockSize : 0;
  const free = stat ? stat.freeBlocks * stat.blockSize : 0;
  const used = Math.max(0, total - free);
  const percent = total > 0 ? (used / total) * 100 : 0;
  const hits = cache?.hits ?? 0;
  const misses = cache?.misses ?? 0;
  const checkFilesystem = async (): Promise<void> => {
    if (scan?.running) return;
    const started = performance.now();
    const state = { running: true, dirs: 0, files: 0, bytes: 0, errors: 0, ms: 0 };
    setScan({ ...state });
    const walk = async (path: string, budget: { left: number }): Promise<void> => {
      if (budget.left <= 0) return;
      budget.left -= 1;
      state.dirs += 1;
      let entries: { name: string; type: 'file' | 'dir' }[] = [];
      try {
        entries = await sys.fs.readdir(path);
      } catch {
        state.errors += 1;
        return;
      }
      for (const entry of entries) {
        if (budget.left <= 0) return;
        const child = `${path === '/' ? '' : path}/${entry.name}`;
        if (entry.type === 'dir') {
          await walk(child, budget);
          continue;
        }
        try {
          const bytes = await sys.fs.readFile(child);
          state.files += 1;
          state.bytes += bytes.byteLength;
        } catch {
          state.errors += 1;
        }
        if (state.files % 25 === 0) setScan({ ...state, ms: performance.now() - started });
      }
    };
    try {
      await walk('/home', { left: 5000 });
      state.running = false;
      state.ms = performance.now() - started;
      setScan({ ...state });
      setNotice(
        `${t('disk.checkDone')} · ${state.files} ${t('disk.checkFiles')} · ${formatBytes(state.bytes)} · ${state.errors} ${t('disk.checkErrors')} · ${Math.round(state.ms)} ms`,
      );
    } catch (err) {
      setScan({ ...state, running: false });
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const hitRate = hits + misses === 0 ? '—' : `${Math.round((hits / (hits + misses)) * 100)}%`;

  return (
    <div className="disk">
      <header className="disk-head">
        <span className="disk-title">{t('disk.title')}</span>
        <button type="button" className="disk-button" onClick={() => void refresh()}>
          {t('disk.refresh')}
        </button>
        <button
          type="button"
          className="disk-button"
          disabled={scan?.running === true}
          onClick={() => void checkFilesystem()}
        >
          {scan?.running ? t('disk.checking') : t('disk.check')}
        </button>
        <button
          type="button"
          className="disk-button"
          onClick={() => {
            void (async () => {
              try {
                await sys.fs.sync();
                setNotice(t('disk.synced'));
                await refresh();
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
            })();
          }}
        >
          {t('disk.sync')}
        </button>
      </header>

      {stat ? (
        <>
          <div className="disk-usage">
            <div className="disk-bar">
              <div className="disk-fill" style={{ width: `${percent.toFixed(1)}%` }} />
            </div>
            <div className="disk-usage-text">
              {formatBytes(used)} / {formatBytes(total)} · {percent.toFixed(1)}%
            </div>
          </div>

          <div className="disk-section">{t('disk.filesystem')}</div>
          <div className="disk-grid">
            <span>{t('disk.total')}</span>
            <span>{formatBytes(total)}</span>
            <span>{t('disk.used')}</span>
            <span>{formatBytes(used)}</span>
            <span>{t('disk.free')}</span>
            <span>{formatBytes(free)}</span>
            <span>{t('disk.blockSize')}</span>
            <span>{formatBytes(stat.blockSize)}</span>
            <span>{t('disk.blocks')}</span>
            <span>{stat.totalBlocks}</span>
            <span>{t('disk.inodes')}</span>
            <span>
              {stat.totalInodes - stat.freeInodes} / {stat.totalInodes}
            </span>
          </div>

          <div className="disk-section">{t('disk.usageByArea')}</div>
          <div className="disk-areas">
            {usage.map((area) => (
              <div key={area.path} className="disk-area">
                <span className="disk-area-path">{area.path}</span>
                <span className="disk-area-bar">
                  <span
                    className="disk-area-fill"
                    style={{ width: `${total > 0 ? Math.max(2, (area.bytes / total) * 100) : 0}%` }}
                  />
                </span>
                <span className="disk-area-bytes">{formatBytes(area.bytes)}</span>
              </div>
            ))}
          </div>

          {scan ? (
            <>
              <div className="disk-section">{t('disk.check')}</div>
              <div className="disk-scan">
                <div className="disk-bar">
                  <div
                    className={`disk-fill${scan.errors > 0 ? ' is-warn' : ''}`}
                    style={{ width: `${scan.running ? 15 : 100}%` }}
                  />
                </div>
                <div className="disk-grid">
                  <span>{t('disk.checkDirs')}</span>
                  <span>{scan.dirs}</span>
                  <span>{t('disk.checkFiles')}</span>
                  <span>{scan.files}</span>
                  <span>{t('disk.checkRead')}</span>
                  <span>{formatBytes(scan.bytes)}</span>
                  <span>{t('disk.checkErrors')}</span>
                  <span>{scan.errors}</span>
                  <span>{t('disk.checkTime')}</span>
                  <span>{Math.round(scan.ms)} ms</span>
                </div>
              </div>
            </>
          ) : null}

          <div className="disk-section">{t('disk.cache')}</div>
          <div className="disk-grid">
            <span>{t('disk.cachedBlocks')}</span>
            <span>{cache?.cached ?? 0}</span>
            <span>{t('disk.dirtyBlocks')}</span>
            <span>{cache?.dirty ?? 0}</span>
            <span>{t('disk.hitRate')}</span>
            <span>{hitRate}</span>
            <span>{t('disk.lastFlush')}</span>
            <span>{cache?.lastFlushCount ?? 0}</span>
          </div>
        </>
      ) : (
        <div className="disk-loading">{error || t('disk.loading')}</div>
      )}

      <footer className="disk-foot">{error || notice || t('disk.hint')}</footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
