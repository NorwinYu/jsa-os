import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);
const DIR = '/home/备份';
const SCHEDULE = '/home/.backup-schedule.json';

interface SnapshotFile {
  path: string;
  type: 'file' | 'dir';
  mtime?: number;
  data?: string;
}

/** An incremental snapshot: only files changed since `base` are stored. */
interface Snapshot {
  version: 2;
  id: string;
  at: number;
  base: string | null;
  files: SnapshotFile[];
  deleted: string[];
  changed: number;
  total: number;
}

interface Schedule {
  hours: number;
  lastAt: number;
}

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

const fromBase64 = (text: string): Uint8Array => {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

const skipped = (path: string): boolean =>
  path === DIR || path.startsWith(`${DIR}/`) || path === SCHEDULE || path.startsWith('/home/.backup-');

const collect = async (path: string, out: SnapshotFile[]): Promise<void> => {
  if (skipped(path)) return;
  const stat = await sys.fs.stat(path);
  if (stat.type === 'dir') {
    out.push({ path, type: 'dir', mtime: stat.mtime });
    for (const entry of await sys.fs.readdir(path)) await collect(`${path}/${entry.name}`, out);
    return;
  }
  out.push({ path, type: 'file', mtime: stat.mtime, data: toBase64(await sys.fs.readFile(path)) });
};

async function listSnapshots(): Promise<Snapshot[]> {
  const found: Snapshot[] = [];
  try {
    for (const entry of await sys.fs.readdir(DIR)) {
      if (entry.type !== 'file' || !entry.name.endsWith('.json')) continue;
      try {
        const snapshot = JSON.parse(await sys.fs.readText(`${DIR}/${entry.name}`)) as Snapshot;
        if (snapshot.version === 2 && Array.isArray(snapshot.files)) found.push(snapshot);
      } catch {
        // Skip unreadable snapshots.
      }
    }
  } catch {
    return [];
  }
  return found.sort((a, b) => a.at - b.at);
}

/** Walk the base chain and return the effective file list for a snapshot. */
async function effectiveFiles(
  snapshot: Snapshot,
  history: Snapshot[],
): Promise<{ files: Map<string, SnapshotFile>; missingBase: boolean }> {
  const byId = new Map(history.map((item) => [item.id, item]));
  const chain: Snapshot[] = [];
  let cursor: Snapshot | undefined = snapshot;
  while (cursor) {
    chain.unshift(cursor);
    const baseId: string | null = cursor.base;
    cursor = baseId ? byId.get(baseId) : undefined;
  }
  const files = new Map<string, SnapshotFile>();
  const missingBase = snapshot.base !== null && !byId.has(chain[0]?.id ?? '');
  for (const item of chain) {
    for (const file of item.files) files.set(file.path, file);
    for (const path of item.deleted) files.delete(path);
  }
  return { files, missingBase };
}

function App(): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [schedule, setSchedule] = useState<Schedule>({ hours: 0, lastAt: 0 });
  const [restoring, setRestoring] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = async (): Promise<void> => {
    setHistory(await listSnapshots());
    try {
      const raw = JSON.parse(await sys.fs.readText(SCHEDULE)) as Schedule;
      if (typeof raw.hours === 'number') setSchedule({ hours: raw.hours, lastAt: raw.lastAt ?? 0 });
    } catch {
      setSchedule({ hours: 0, lastAt: 0 });
    }
  };

  const saveSchedule = async (next: Schedule): Promise<void> => {
    setSchedule(next);
    await sys.fs.writeText(SCHEDULE, JSON.stringify(next, null, 2)).catch(() => undefined);
  };

  const backup = async (auto = false): Promise<void> => {
    setBusy(true);
    try {
      try {
        await sys.fs.mkdir(DIR);
      } catch {
        // Already exists.
      }
      const snapshots = await listSnapshots();
      const latest = snapshots[snapshots.length - 1];
      let previous = new Map<string, SnapshotFile>();
      if (latest) {
        const effective = await effectiveFiles(latest, snapshots);
        previous = effective.files;
      }
      const current: SnapshotFile[] = [];
      await collect('/home', current);
      const files: SnapshotFile[] = [];
      let changed = 0;
      for (const file of current) {
        const before = previous.get(file.path);
        if (!before || before.mtime !== file.mtime || before.type !== file.type) {
          files.push(file);
          changed += 1;
        }
      }
      const currentPaths = new Set(current.map((file) => file.path));
      const deleted = [...previous.keys()].filter((path) => !currentPaths.has(path));
      const at = Date.now();
      const snapshot: Snapshot = {
        version: 2,
        id: `bk-${new Date(at).toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}`,
        at,
        base: latest ? latest.id : null,
        files,
        deleted,
        changed,
        total: current.length,
      };
      await sys.fs.writeText(`${DIR}/${snapshot.id}.json`, JSON.stringify(snapshot));
      await saveSchedule({
        hours: schedule.hours,
        lastAt: at,
      });
      setNotice(
        `${auto ? `${t('bk.autoRun')} · ` : ''}${t('bk.changed').replace('{n}', String(changed))} / ${current.length} ${t('bk.items')}`,
      );
      await refresh();
    } catch (err) {
      setNotice(`${t('bk.failed')}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const restore = async (snapshot: Snapshot): Promise<boolean> => {
    setBusy(true);
    setRestoring(snapshot.id);
    try {
      const snapshots = await listSnapshots();
      const { files, missingBase } = await effectiveFiles(snapshot, snapshots);
      if (missingBase) {
        setNotice(t('bk.missingBase'));
        return false;
      }
      const dirs = [...files.values()]
        .filter((file) => file.type === 'dir')
        .sort((a, b) => a.path.length - b.path.length);
      for (const dir of dirs) {
        try {
          await sys.fs.mkdir(dir.path);
        } catch {
          // Already exists.
        }
      }
      let restored = 0;
      for (const file of files.values()) {
        if (file.type !== 'file' || !file.data) continue;
        const parent = file.path.slice(0, file.path.lastIndexOf('/'));
        try {
          await sys.fs.mkdir(parent);
        } catch {
          // Already exists.
        }
        await sys.fs.writeFile(file.path, fromBase64(file.data));
        restored += 1;
      }
      setNotice(`${t('bk.restored')} · ${restored} ${t('bk.items')}`);
      return true;
    } catch (err) {
      setNotice(`${t('bk.failed')}: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    } finally {
      setBusy(false);
      setRestoring(null);
    }
  };

  const askRestore = async (snapshot: Snapshot): Promise<void> => {
    const choice = await sys.dialog.message({
      title: t('bk.restoreLast'),
      message: `${new Date(snapshot.at).toLocaleString()} · ${snapshot.changed} ${t('bk.changedCount')}`,
      buttons: [t('fm.cancel'), t('bk.restoreLast')],
      kind: 'warning',
    });
    if (choice === 1) await restore(snapshot);
  };

  const remove = async (snapshot: Snapshot): Promise<void> => {
    const choice = await sys.dialog.message({
      title: t('bk.delete'),
      message: new Date(snapshot.at).toLocaleString(),
      buttons: [t('fm.cancel'), t('bk.delete')],
      kind: 'warning',
    });
    if (choice !== 1) return;
    try {
      await sys.fs.unlink(`${DIR}/${snapshot.id}.json`);
      await refresh();
      setNotice(t('bk.deletedNotice'));
    } catch (err) {
      setNotice(`${t('bk.failed')}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const restoreFromFile = async (file: File): Promise<void> => {
    try {
      const snapshot = JSON.parse(await file.text()) as Snapshot;
      if (!Array.isArray(snapshot.files)) throw new Error('bad snapshot');
      if (snapshot.version === 2) {
        const choice = await sys.dialog.message({
          title: t('bk.restoreFile'),
          message: t('bk.importHint'),
          buttons: [t('fm.cancel'), t('bk.restoreLast')],
          kind: 'warning',
        });
        if (choice !== 1) return;
        // Imported snapshot is a delta; restore needs its chain in this disk.
        setNotice(t('bk.importChain'));
        return;
      }
      setNotice(t('bk.importOld'));
    } catch (err) {
      setNotice(`${t('bk.failed')}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  useEffect(() => {
    void (async () => {
      await refresh();
      try {
        const raw = JSON.parse(await sys.fs.readText(SCHEDULE)) as Schedule;
        if (raw.hours > 0 && Date.now() - (raw.lastAt ?? 0) >= raw.hours * 3_600_000) {
          await backup(true);
        }
      } catch {
        // No schedule yet.
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const latest = history[history.length - 1];

  return (
    <div className="backup">
      <header className="backup-head">
        <span className="backup-title">{t('bk.title')}</span>
      </header>

      <div className="backup-body">
        <p className="backup-text">{t('bk.description')}</p>
        <div className="backup-actions">
          <button type="button" className="backup-button" disabled={busy} onClick={() => void backup()}>
            {t('bk.backup')}
          </button>
          <button type="button" className="backup-button" disabled={busy || !latest} onClick={() => latest && void askRestore(latest)}>
            {t('bk.restoreLast')}
          </button>
          <button type="button" className="backup-button" disabled={busy} onClick={() => fileRef.current?.click()}>
            {t('bk.restoreFile')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void restoreFromFile(file);
              event.target.value = '';
            }}
          />
        </div>

        <div className="backup-schedule">
          <span className="backup-label">{t('bk.auto')}</span>
          <select
            className="backup-select"
            value={String(schedule.hours)}
            onChange={(event) => {
              const hours = Number(event.target.value);
              void saveSchedule({ hours, lastAt: schedule.lastAt });
            }}
          >
            <option value="0">{t('bk.autoOff')}</option>
            <option value="1">{t('bk.autoHours').replace('{n}', '1')}</option>
            <option value="6">{t('bk.autoHours').replace('{n}', '6')}</option>
            <option value="24">{t('bk.autoHours').replace('{n}', '24')}</option>
          </select>
          <span className="backup-meta">
            {schedule.lastAt > 0
              ? `${t('bk.lastAuto')} ${new Date(schedule.lastAt).toLocaleString()}`
              : t('bk.never')}
          </span>
        </div>

        <div className="backup-last">
          {latest ? (
            <>
              <div className="backup-label">{t('bk.last')}</div>
              <div className="backup-meta">
                {new Date(latest.at).toLocaleString()} · {latest.changed} {t('bk.changedCount')} ·{' '}
                {t('bk.totalFiles').replace('{n}', String(latest.total))}
              </div>
            </>
          ) : (
            <div className="backup-meta">{t('bk.noBackup')}</div>
          )}
        </div>

        <div className="backup-history">
          <div className="backup-label">{t('bk.history')}</div>
          {history.length === 0 ? (
            <div className="backup-meta">{t('bk.empty')}</div>
          ) : (
            <ul className="backup-list">
              {[...history].reverse().map((snapshot) => (
                <li key={snapshot.id} className="backup-item">
                  <div className="backup-item-main">
                    <div className="backup-item-date">{new Date(snapshot.at).toLocaleString()}</div>
                    <div className="backup-meta">
                      {snapshot.changed} {t('bk.changedCount')} · {t('bk.totalFiles').replace('{n}', String(snapshot.total))}
                      {snapshot.base ? ` · ${t('bk.incremental')}` : ` · ${t('bk.full')}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="backup-button"
                    disabled={busy || restoring !== null}
                    onClick={() => void askRestore(snapshot)}
                  >
                    {restoring === snapshot.id ? t('bk.restoring') : t('bk.restore')}
                  </button>
                  <button
                    type="button"
                    className="backup-remove"
                    disabled={busy}
                    aria-label={t('bk.delete')}
                    onClick={() => void remove(snapshot)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <footer className="backup-foot">{notice || t('bk.stored')}</footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
