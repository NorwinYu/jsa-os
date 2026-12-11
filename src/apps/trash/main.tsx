import { useEffect, useState, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

interface TrashItem {
  stored: string;
  original: string;
  at: number;
}

const DIR = '/home/.trash';
const INDEX = `${DIR}/.index.json`;
const t = (key: string): string => tr(documentLanguage(), key);
const stamp = (ms: number): string => new Date(ms).toLocaleString(documentLanguage() === 'en' ? 'en-US' : 'zh-CN', { hour12: false });

const readIndex = async (): Promise<TrashItem[]> => {
  try {
    const parsed = JSON.parse(await sys.fs.readText(INDEX)) as TrashItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeIndex = async (items: TrashItem[]): Promise<void> => {
  try {
    await sys.fs.mkdir(DIR);
  } catch {
    // Already there.
  }
  await sys.fs.writeText(INDEX, JSON.stringify(items, null, 2));
};

const removeTree = async (target: string): Promise<void> => {
  const stat = await sys.fs.stat(target);
  if (stat.type === 'dir') {
    for (const entry of await sys.fs.readdir(target)) await removeTree(`${target}/${entry.name}`);
    await sys.fs.rmdir(target);
    return;
  }
  await sys.fs.unlink(target);
};

function App(): ReactElement {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [notice, setNotice] = useState('');

  const refresh = async (): Promise<void> => setItems(await readIndex());

  useEffect(() => {
    void refresh();
  }, []);

  const restore = async (item: TrashItem): Promise<void> => {
    try {
      const parent = item.original.slice(0, item.original.lastIndexOf('/')) || '/home';
      try {
        await sys.fs.stat(parent);
      } catch {
        await sys.fs.mkdir(parent);
      }
      let target = item.original;
      try {
        await sys.fs.stat(target);
        target = `${item.original} 2`;
      } catch {
        // Free.
      }
      await sys.fs.rename(`${DIR}/${item.stored}`, target);
      const next = (await readIndex()).filter((entry) => entry.stored !== item.stored);
      await writeIndex(next);
      setItems(next);
      setNotice(`${t('trash.restored')}: ${target}`);
    } catch (err) {
      setNotice(`${t('trash.restoreFailed')}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const removeForever = async (item: TrashItem): Promise<void> => {
    try {
      await removeTree(`${DIR}/${item.stored}`);
    } catch {
      // Missing is fine.
    }
    const next = (await readIndex()).filter((entry) => entry.stored !== item.stored);
    await writeIndex(next);
    setItems(next);
    setNotice(t('trash.deleted'));
  };

  const emptyAll = async (): Promise<void> => {
    const choice = await sys.dialog.message({
      title: t('trash.emptyConfirm'),
      message: t('trash.emptyHint'),
      buttons: [t('fm.cancel'), t('trash.emptyAll')],
      kind: 'warning',
    });
    if (choice !== 1) return;
    for (const item of items) {
      try {
        await removeTree(`${DIR}/${item.stored}`);
      } catch {
        // Ignore.
      }
    }
    await writeIndex([]);
    setItems([]);
    setNotice(t('trash.deleted'));
  };

  return (
    <div className="trash">
      <header className="trash-head">
        <span className="trash-title">{t('trash.title')}</span>
        <span className="trash-count">{items.length}</span>
        <button type="button" className="trash-button" disabled={items.length === 0} onClick={() => void emptyAll()}>
          {t('trash.emptyAll')}
        </button>
      </header>
      <div className="trash-body">
        {items.length === 0 ? (
          <div className="trash-empty">{t('trash.empty')}</div>
        ) : (
          items.map((item) => (
            <div key={item.stored} className="trash-row">
              <div className="trash-meta">
                <span className="trash-name">{item.original}</span>
                <span className="trash-time">{stamp(item.at)}</span>
              </div>
              <button type="button" className="trash-button" onClick={() => void restore(item)}>
                {t('trash.restore')}
              </button>
              <button type="button" className="trash-button" onClick={() => void removeForever(item)}>
                {t('trash.deleteForever')}
              </button>
            </div>
          ))
        )}
      </div>
      <footer className="trash-foot">{notice || ' '}</footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
