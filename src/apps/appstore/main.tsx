import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import type { Manifest } from '../../shared/protocol';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

const sizeOf = async (id: string): Promise<number> => {
  try {
    const files = await sys.fs.readdir(`/apps/${id}`);
    return files.reduce((total, file) => total + file.size, 0);
  } catch {
    return 0;
  }
};

const formatSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

function App(): React.ReactElement {
  const [apps, setApps] = useState<Manifest[]>([]);
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const [dock, setDock] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [installPath, setInstallPath] = useState('/home/demo-app');
  const language = documentLanguage();

  const refresh = async (): Promise<void> => {
    try {
      const list = await sys.images.list();
      setApps([...list].sort((a, b) => a.id.localeCompare(b.id)));
      const entries = await Promise.all(list.map(async (app) => [app.id, await sizeOf(app.id)] as const));
      setSizes(Object.fromEntries(entries));
    } catch (err) {
      setNotice(String(err));
    }
  };

  useEffect(() => {
    void refresh();
    void sys.settings
      .get()
      .then((settings) => setDock(settings.dock))
      .catch(() => undefined);
  }, []);

  const toggleDock = async (id: string): Promise<void> => {
    const next = dock.includes(id) ? dock.filter((item) => item !== id) : [...dock, id];
    try {
      await sys.settings.set({ dock: next });
      setDock(next);
      setNotice(dock.includes(id) ? t('store.removedFromDock') : t('store.addedToDock'));
    } catch (err) {
      setNotice(String(err));
    }
  };

  const open = async (id: string): Promise<void> => {
    try {
      await sys.proc.spawn(id);
    } catch (err) {
      setNotice(String(err));
    }
  };

  const install = async (): Promise<void> => {
    try {
      const manifest = await sys.images.install(installPath.trim());
      await refresh();
      setNotice(`${t('store.installed')}: ${manifest.id}`);
    } catch (err) {
      setNotice(`${t('store.installFailed')}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="store">
      <header className="store-head">
        <span className="store-title">{t('store.title')}</span>
        <input
          className="store-path"
          value={installPath}
          spellCheck={false}
          onChange={(event) => setInstallPath(event.target.value)}
          placeholder="/home/demo-app"
        />
        <button type="button" className="store-button" onClick={() => void install()}>
          {t('store.installFromFolder')}
        </button>
      </header>

      <div className="store-grid">
        {apps.map((app) => {
          const inDock = dock.includes(app.id);
          const name = language === 'en' && app.nameEn ? app.nameEn : app.name;
          return (
            <div key={app.id} className="store-card">
              <div className="store-name">{name}</div>
              <div className="store-meta">
                {app.id} · {app.version} · {formatSize(sizes[app.id] ?? 0)}
              </div>
              <div className="store-actions">
                <button type="button" className="store-button" onClick={() => void open(app.id)}>
                  {t('store.open')}
                </button>
                <button type="button" className="store-button" onClick={() => void toggleDock(app.id)}>
                  {inDock ? t('store.removeFromDock') : t('store.addToDock')}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <footer className="store-foot">{notice || t('store.hint')}</footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
