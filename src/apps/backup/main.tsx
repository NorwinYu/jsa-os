import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);
const LAST = '/home/.backup-last.json';

interface SnapshotFile {
  path: string;
  type: 'file' | 'dir';
  data?: string;
}

interface Snapshot {
  version: 1;
  at: number;
  files: SnapshotFile[];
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

const collect = async (path: string, out: SnapshotFile[]): Promise<void> => {
  const stat = await sys.fs.stat(path);
  if (stat.type === 'dir') {
    out.push({ path, type: 'dir' });
    for (const entry of await sys.fs.readdir(path)) await collect(`${path}/${entry.name}`, out);
    return;
  }
  out.push({ path, type: 'file', data: toBase64(await sys.fs.readFile(path)) });
};

const formatSize = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function App(): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [last, setLast] = useState<{ at: number; count: number; bytes: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadLast = async (): Promise<void> => {
    try {
      const raw = await sys.fs.readText(LAST);
      const snapshot = JSON.parse(raw) as Snapshot;
      const bytes = snapshot.files.reduce((total, file) => total + (file.data ? file.data.length * 0.75 : 0), 0);
      setLast({ at: snapshot.at, count: snapshot.files.length, bytes });
    } catch {
      setLast(null);
    }
  };

  useEffect(() => {
    void loadLast();
  }, []);

  const backup = async (): Promise<void> => {
    setBusy(true);
    try {
      const files: SnapshotFile[] = [];
      await collect('/home', files);
      const snapshot: Snapshot = { version: 1, at: Date.now(), files };
      const text = JSON.stringify(snapshot);
      await sys.fs.writeText(LAST, text);
      // Offer the same snapshot as a browser download.
      try {
        const blob = new Blob([text], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `js-anything-backup-${new Date().toISOString().slice(0, 10)}.json`;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      } catch {
        // Downloads may be blocked; the copy in /home is the source of truth.
      }
      setNotice(`${t('bk.done')} · ${files.length} ${t('bk.items')}`);
      await loadLast();
    } catch (err) {
      setNotice(`${t('bk.failed')}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const restore = async (snapshot: Snapshot): Promise<void> => {
    setBusy(true);
    try {
      const dirs = snapshot.files.filter((file) => file.type === 'dir').sort((a, b) => a.path.length - b.path.length);
      for (const dir of dirs) {
        try {
          await sys.fs.mkdir(dir.path);
        } catch {
          // Already exists.
        }
      }
      let restored = 0;
      for (const file of snapshot.files) {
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
    } catch (err) {
      setNotice(`${t('bk.failed')}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const restoreLast = async (): Promise<void> => {
    try {
      const snapshot = JSON.parse(await sys.fs.readText(LAST)) as Snapshot;
      const choice = await sys.dialog.message({
        title: t('bk.restoreLast'),
        message: t('bk.restoreHint'),
        buttons: [t('fm.cancel'), t('bk.restoreLast')],
        kind: 'warning',
      });
      if (choice !== 1) return;
      await restore(snapshot);
    } catch {
      setNotice(t('bk.noBackup'));
    }
  };

  const restoreFromFile = async (file: File): Promise<void> => {
    try {
      const snapshot = JSON.parse(await file.text()) as Snapshot;
      if (!Array.isArray(snapshot.files)) throw new Error('bad snapshot');
      await restore(snapshot);
    } catch (err) {
      setNotice(`${t('bk.failed')}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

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
          <button type="button" className="backup-button" disabled={busy || last === null} onClick={() => void restoreLast()}>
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

        <div className="backup-last">
          {last ? (
            <>
              <div className="backup-label">{t('bk.last')}</div>
              <div className="backup-meta">
                {new Date(last.at).toLocaleString()} · {last.count} {t('bk.items')} · {formatSize(last.bytes)}
              </div>
            </>
          ) : (
            <div className="backup-meta">{t('bk.noBackup')}</div>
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
