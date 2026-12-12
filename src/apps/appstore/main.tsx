import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import type { Manifest } from '../../shared/protocol';
import { documentLanguage, tr } from '../../shared/i18n';
import pinnedKey from '../../shared/store-public-key.json';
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

/** Groups shown in the installed grid, in display order. */
const CATEGORY_ORDER = ['tools', 'productivity', 'media', 'games', 'system'] as const;
type Category = (typeof CATEGORY_ORDER)[number];

const CATEGORY_OF: Record<string, Category> = {
  files: 'tools',
  terminal: 'tools',
  disk: 'tools',
  settings: 'tools',
  appstore: 'tools',
  activity: 'tools',
  logs: 'tools',
  vault: 'tools',
  backup: 'tools',
  notes: 'productivity',
  textedit: 'productivity',
  calendar: 'productivity',
  reminders: 'productivity',
  mail: 'productivity',
  automation: 'productivity',
  calculator: 'productivity',
  converter: 'productivity',
  dictionary: 'productivity',
  photos: 'media',
  imageviewer: 'media',
  paint: 'media',
  music: 'media',
  maps: 'media',
  '2048': 'games',
  game2048: 'games',
  minesweeper: 'games',
  agent: 'system',
  clock: 'system',
  trash: 'system',
  hello: 'system',
  'console-demo': 'system',
  'pi-console': 'system',
  pomodoro: 'productivity',
  weather: 'system',
};

const CATEGORY_LABEL: Record<Category, string> = {
  tools: 'store.catTools',
  productivity: 'store.catProductivity',
  media: 'store.catMedia',
  games: 'store.catGames',
  system: 'store.catSystem',
};

/** Development images; they stay installed but are hidden from the store grid. */
const DEMO_APPS = new Set(['hello', 'console-demo', 'pi-console']);

const compareVersions = (left: string, right: string): number => {
  const parse = (value: string): number[] => value.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

const fromBase64 = (text: string): Uint8Array => {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

const formatSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

interface CatalogEntry {
  id: string;
  mainHash?: string;
  signature?: string;
  name: string;
  nameEn: string;
  version: string;
  description: string;
  descriptionEn: string;
}

function App(): React.ReactElement {
  const [apps, setApps] = useState<Manifest[]>([]);
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const [dock, setDock] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [installPath, setInstallPath] = useState('/home/demo-app');
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [remoteUrl, setRemoteUrl] = useState('');
  const [query, setQuery] = useState('');
  const [remote, setRemote] = useState<CatalogEntry[]>([]);
  const [remotePublicKey, setRemotePublicKey] = useState<JsonWebKey | null>(null);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const [disabledApps, setDisabledApps] = useState<string[]>([]);
  const language = documentLanguage();

  const refresh = async (): Promise<void> => {
    try {
      const list = await sys.images.list();
      setApps([...list].sort((a, b) => a.id.localeCompare(b.id)));
      const entries = await Promise.all(list.map(async (app) => [app.id, await sizeOf(app.id)] as const));
      setSizes(Object.fromEntries(entries));
      let catalogEntries: CatalogEntry[] = [];
      try {
        const raw = JSON.parse(await sys.fs.readText('/system/store/index.json')) as { apps?: CatalogEntry[] };
        catalogEntries = Array.isArray(raw.apps) ? raw.apps : [];
      } catch {
        catalogEntries = [];
      }
      setCatalog(catalogEntries);
      const checks = await Promise.all(
        catalogEntries.map(async (entry) => {
          try {
            await sys.fs.stat(`/apps/${entry.id}`);
            return null;
          } catch {
            return entry.id;
          }
        }),
      );
      setMissing(checks.filter((id): id is string => id !== null));
    } catch (err) {
      setNotice(String(err));
    }
  };

  useEffect(() => {
    void (async () => {
      try {
        const parsed = JSON.parse(await sys.fs.readText('/system/disabled.json')) as unknown;
        setDisabledApps(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
      } catch {
        setDisabledApps([]);
      }
    })();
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

  const removeApp = async (app: Manifest): Promise<void> => {
    if (['files', 'settings', 'appstore', 'terminal'].includes(app.id)) {
      setNotice(t('store.protected'));
      return;
    }
    const name = language === 'en' && app.nameEn ? app.nameEn : app.name;
    const choice = await sys.dialog.message({
      title: t('store.uninstallConfirm').replace('{name}', name),
      message: t('store.uninstallHint'),
      buttons: [t('fm.cancel'), t('store.uninstall')],
      kind: 'warning',
    });
    if (choice !== 1) return;
    try {
      const removeTree = async (target: string): Promise<void> => {
        const stat = await sys.fs.stat(target);
        if (stat.type === 'dir') {
          for (const entry of await sys.fs.readdir(target)) await removeTree(`${target}/${entry.name}`);
          await sys.fs.rmdir(target);
          return;
        }
        await sys.fs.unlink(target);
      };
      await removeTree(`/apps/${app.id}`);
      let disabled: string[] = [];
      try {
        disabled = JSON.parse(await sys.fs.readText('/system/disabled.json')) as string[];
        if (!Array.isArray(disabled)) disabled = [];
      } catch {
        disabled = [];
      }
      if (!disabled.includes(app.id)) {
        disabled.push(app.id);
        await sys.fs.writeText('/system/disabled.json', JSON.stringify(disabled, null, 2));
      }
      if (dock.includes(app.id)) {
        const next = dock.filter((item) => item !== app.id);
        await sys.settings.set({ dock: next });
        setDock(next);
      }
      setNotice(`${t('store.uninstalled')}: ${name}`);
      await refresh();
    } catch (err) {
      setNotice(String(err));
    }
  };

  const confirmPermissions = async (dir: string, label: string): Promise<boolean> => {
    let manifest: { permissions?: { fs?: string[]; spawn?: boolean; net?: string[]; settings?: boolean } } = {};
    try {
      manifest = JSON.parse(await sys.fs.readText(`${dir}/manifest.json`)) as typeof manifest;
    } catch {
      return true;
    }
    const permissions = manifest.permissions ?? {};
    const lines: string[] = [];
    if ((permissions.fs ?? []).length > 0) lines.push(`${t('set.permFs')}: ${(permissions.fs ?? []).join(', ')}`);
    if (permissions.spawn === true) lines.push(t('set.permSpawn'));
    if ((permissions.net ?? []).length > 0) lines.push(`${t('set.permNet')}: ${(permissions.net ?? []).join(', ')}`);
    if (permissions.settings === true) lines.push(t('set.permSettings'));
    if ((permissions as { system?: boolean }).system === true) lines.push(t('set.permSystem'));
    if (lines.length === 0) return true;
    const choice = await sys.dialog.message({
      title: t('store.permissionsTitle').replace('{name}', label),
      message: lines.join('\n'),
      buttons: [t('fm.cancel'), t('store.allowInstall')],
      kind: 'warning',
    });
    return choice === 1;
  };

  const installCatalog = async (entry: CatalogEntry): Promise<void> => {
    try {
      const label = language === 'en' ? entry.nameEn : entry.name;
      if (!(await confirmPermissions(`/system/store/${entry.id}`, label))) {
        setNotice(`${t('store.cancelled')}: ${label}`);
        return;
      }
      const manifest = await sys.images.install(`/system/store/${entry.id}`);
      try {
        const list = JSON.parse(await sys.fs.readText('/system/disabled.json')) as string[];
        if (Array.isArray(list) && list.includes(manifest.id)) {
          await sys.fs.writeText('/system/disabled.json', JSON.stringify(list.filter((id) => id !== manifest.id), null, 2));
        }
      } catch {
        // Nothing disabled.
      }
      setNotice(`${t('store.installed')}: ${language === 'en' && manifest.nameEn ? manifest.nameEn : manifest.name}`);
      await refresh();
    } catch (err) {
      setNotice(`${t('store.installFailed')}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const pendingUpdates = useMemo(() => {
    const entries = [...remote, ...catalog];
    const seen = new Set<string>();
    const updates: CatalogEntry[] = [];
    for (const entry of entries) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      const installed = apps.find((app) => app.id === entry.id);
      if (installed && compareVersions(entry.version, installed.version) > 0) updates.push(entry);
    }
    return updates;
  }, [remote, catalog, apps]);

  const updateAll = async (): Promise<void> => {
    if (pendingUpdates.length === 0) return;
    const choice = await sys.dialog.message({
      title: t('store.updateAll'),
      message: t('store.updateConfirm').replace('{n}', String(pendingUpdates.length)),
      kind: 'warning',
      buttons: [t('fm.cancel'), t('store.update')],
    });
    if (choice !== 1) return;
    let done = 0;
    for (const entry of pendingUpdates) {
      try {
        await sys.images.install(`/system/store/${entry.id}`);
        done += 1;
      } catch (err) {
        setNotice(`${t('store.installFailed')}: ${entry.id} · ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    setNotice(t('store.updated').replace('{n}', String(done)));
    await refresh();
  };

  const install = async (): Promise<void> => {
    try {
      if (!(await confirmPermissions(installPath.trim(), installPath.trim()))) {
        setNotice(`${t('store.cancelled')}: ${installPath.trim()}`);
        return;
      }
      const manifest = await sys.images.install(installPath.trim());
      try {
        const list = JSON.parse(await sys.fs.readText('/system/disabled.json')) as string[];
        if (Array.isArray(list) && list.includes(manifest.id)) {
          await sys.fs.writeText('/system/disabled.json', JSON.stringify(list.filter((id) => id !== manifest.id), null, 2));
        }
      } catch {
        // Nothing disabled.
      }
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
        {pendingUpdates.length > 0 ? (
          <div className="store-updates">
            <span className="store-updates-count">{t('store.updates').replace('{n}', String(pendingUpdates.length))}</span>
            <button type="button" className="store-button store-update-all" onClick={() => void updateAll()}>
              {t('store.updateAll')}
            </button>
          </div>
        ) : null}
        <input
          className="store-url"
          value={remoteUrl}
          spellCheck={false}
          onChange={(event) => setRemoteUrl(event.target.value)}
          placeholder={t('store.catalogUrl')}
        />
        <button
          type="button"
          className="store-button"
          disabled={remoteBusy || remoteUrl.trim() === ''}
          onClick={() => {
            void (async () => {
              setRemoteBusy(true);
              try {
                const base = remoteUrl.trim().replace(/\/+$/, '');
                const response = await sys.net.fetch({ url: `${base}/index.json`, timeoutMs: 8000 });
                if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
                const parsed = JSON.parse(response.body) as { apps?: CatalogEntry[]; publicKey?: JsonWebKey };
                const trusted = parsed.publicKey?.x === pinnedKey.x && parsed.publicKey?.kty === pinnedKey.kty;
                if (!trusted) {
                  setRemote([]);
                  setRemotePublicKey(null);
                  setNotice(t('store.untrustedKey'));
                  return;
                }
                setRemote(Array.isArray(parsed.apps) ? parsed.apps : []);
                setRemotePublicKey(pinnedKey as JsonWebKey);
                setNotice(`${t('store.synced')}: ${parsed.apps?.length ?? 0}`);
              } catch (err) {
                setNotice(`${t('store.syncFailed')}: ${err instanceof Error ? err.message : String(err)}`);
              } finally {
                setRemoteBusy(false);
              }
            })();
          }}
        >
          {t('store.sync')}
        </button>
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

      {catalog.some(
        (entry) => missing.includes(entry.id) && !remote.some((item) => item.id === entry.id),
      ) ? (
        <div className="store-recommended">
          <div className="store-section">{t('store.recommended')}</div>
          <div className="store-recommended-row">
            {catalog
              .filter((entry) => missing.includes(entry.id) && !remote.some((item) => item.id === entry.id))
              .map((entry) => (
                <div key={entry.id} className="store-card store-card-rec">
                  <div className="store-name">{language === 'en' ? entry.nameEn : entry.name}</div>
                  <div className="store-meta">{language === 'en' ? entry.descriptionEn : entry.description}</div>
                  <div className="store-actions">
                    <button type="button" className="store-button" onClick={() => void installCatalog(entry)}>
                      {t('store.install')}
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      ) : null}
      {remote.length > 0 ? (
        <div className="store-recommended">
          <div className="store-section">{t('store.online')}</div>
          <div className="store-recommended-row">
            {remote
              .filter((entry) => {
                const installedApp = apps.find((app) => app.id === entry.id);
                const installed = installedApp !== undefined && !missing.includes(entry.id);
                // Installed and up to date: it already shows in the grid below.
                return !installed || (installedApp !== undefined && compareVersions(entry.version, installedApp.version) > 0);
              })
              .map((entry) => {
              const installedApp = apps.find((app) => app.id === entry.id);
              const installed = installedApp !== undefined && !missing.includes(entry.id);
              const update = installed && installedApp !== undefined && compareVersions(entry.version, installedApp.version) > 0;
              return (
                <div key={`remote-${entry.id}`} className="store-card store-card-rec">
                  <div className="store-name">{language === 'en' ? entry.nameEn : entry.name}</div>
                  <div className="store-meta">
                    {language === 'en' ? entry.descriptionEn : entry.description}
                    {update ? ` · ${installedApp?.version} → ${entry.version}` : ''}
                  </div>
                  <div className="store-actions">
                    <button
                      type="button"
                      className="store-button"
                      disabled={installed && !update}
                      onClick={() => {
                        void (async () => {
                          setRemoteBusy(true);
                          try {
                            const base = remoteUrl.trim().replace(/\/+$/, '');
                            const dir = `/system/store/${entry.id}`;
                            try {
                              await sys.fs.mkdir('/system/store');
                            } catch {
                              // Already there.
                            }
                            try {
                              await sys.fs.mkdir(dir);
                            } catch {
                              // Already there.
                            }
                            for (const file of ['manifest.json', 'main.js', 'style.css', 'icon.svg']) {
                              const response = await sys.net.fetch({ url: `${base}/${entry.id}/${file}`, timeoutMs: 15000 });
                              if (response.status !== 200) continue;
                              await sys.fs.writeText(`${dir}/${file}`, response.body);
                            }
                            try {
                              const manifest = JSON.parse(await sys.fs.readText(`${dir}/manifest.json`)) as { version?: string };
                              if (typeof manifest.version === 'string' && manifest.version !== entry.version) {
                                setNotice(`${t('store.versionMismatch')}: ${entry.id} (${manifest.version} ≠ ${entry.version})`);
                                return;
                              }
                            } catch {
                              setNotice(`${t('store.versionMismatch')}: ${entry.id}`);
                              return;
                            }
                            if (entry.signature && remotePublicKey) {
                              try {
                                const key = await crypto.subtle.importKey(
                                  'jwk',
                                  { ...remotePublicKey, ext: true, key_ops: ['verify'] },
                                  { name: 'Ed25519' },
                                  false,
                                  ['verify'],
                                );
                                const ok = await crypto.subtle.verify(
                                  { name: 'Ed25519' },
                                  key,
                                  fromBase64(entry.signature) as unknown as BufferSource,
                                  new TextEncoder().encode(`${entry.id}:${entry.mainHash ?? ''}`),
                                );
                                if (!ok) {
                                  setNotice(`${t('store.badSignature')}: ${entry.id}`);
                                  return;
                                }
                              } catch {
                                setNotice(`${t('store.badSignature')}: ${entry.id}`);
                                return;
                              }
                            }
                            if (entry.mainHash) {
                              const bytes = await sys.fs.readFile(`${dir}/main.js`);
                              const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
                              const hex = Array.from(new Uint8Array(digest))
                                .map((byte) => byte.toString(16).padStart(2, '0'))
                                .join('');
                              if (hex !== entry.mainHash) {
                                setNotice(`${t('store.hashMismatch')}: ${entry.id}`);
                                return;
                              }
                            }
                            if (!(await confirmPermissions(dir, language === 'en' ? entry.nameEn : entry.name))) {
                              setNotice(`${t('store.cancelled')}: ${entry.id}`);
                              return;
                            }
                            await sys.images.install(dir);
                            try {
                              const list = JSON.parse(await sys.fs.readText('/system/disabled.json')) as string[];
                              if (Array.isArray(list) && list.includes(entry.id)) {
                                await sys.fs.writeText('/system/disabled.json', JSON.stringify(list.filter((id) => id !== entry.id), null, 2));
                              }
                            } catch {
                              // Nothing disabled.
                            }
                            setNotice(`${t('store.installed')}: ${entry.id}`);
                            await refresh();
                          } catch (err) {
                            setNotice(`${t('store.installFailed')}: ${err instanceof Error ? err.message : String(err)}`);
                          } finally {
                            setRemoteBusy(false);
                          }
                        })();
                      }}
                    >
                      {installed ? (update ? t('store.update') : t('store.installedBadge')) : t('store.install')}
                    </button>
                  </div>
                </div>
              );
              })}
              {remote.every((entry) => {
                const installedApp = apps.find((app) => app.id === entry.id);
                return installedApp !== undefined && !missing.includes(entry.id) && compareVersions(entry.version, installedApp.version) <= 0;
              }) ? (
                <div className="store-meta">{t('store.allUpToDate')}</div>
              ) : null}
          </div>
        </div>
      ) : null}
      <div className="store-query-row">
        <input
          className="store-query"
          value={query}
          placeholder={t('store.searchPlaceholder')}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {disabledApps.length > 0 ? (
        <>
          <div className="store-section store-cat">{t('store.disabled')}</div>
          <div className="store-grid">
            {disabledApps.map((id) => (
              <div key={`disabled-${id}`} className="store-card">
                <div className="store-name">{id}</div>
                <div className="store-meta">{t('store.disabledHint')}</div>
                <div className="store-actions">
                  <button
                    type="button"
                    className="store-button"
                    onClick={() => {
                      void (async () => {
                        try {
                          const manifest = await sys.images.restore(id);
                          setNotice(`${t('store.restored')}: ${manifest.name}`);
                          setDisabledApps((previous) => previous.filter((item) => item !== id));
                          await refresh();
                        } catch (err) {
                          setNotice(`${t('store.restoreFailed')}: ${err instanceof Error ? err.message : String(err)}`);
                        }
                      })();
                    }}
                  >
                    {t('store.restore')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}
      {CATEGORY_ORDER.flatMap((category) => {
        const needle = query.trim().toLowerCase();
        const group = apps.filter(
          (app) =>
            !DEMO_APPS.has(app.id) &&
            (CATEGORY_OF[app.id] ?? 'system') === category &&
            (needle === '' ||
              app.id.toLowerCase().includes(needle) ||
              (language === 'en' ? (app.nameEn ?? app.name) : app.name).toLowerCase().includes(needle)),
        );
        if (group.length === 0) return [];
        return [
          <div key={`cat-${category}`} className="store-section store-cat">
            {t(CATEGORY_LABEL[category])}
          </div>,
          <div key={`grid-${category}`} className="store-grid">
            {group.map((app) => {
              const inDock = dock.includes(app.id);
              const name = language === 'en' && app.nameEn ? app.nameEn : app.name;
              return (
                <div key={app.id} className="store-card">
                  <div className="store-name">{name}</div>
                  <div className="store-meta">
                    {app.id} · {app.version} · {formatSize(sizes[app.id] ?? 0)}
                  </div>
                  <div className="store-actions">
                    {(() => {
                      const catalogEntry = catalog.find((entry) => entry.id === app.id);
                      if (!catalogEntry || compareVersions(catalogEntry.version, app.version) <= 0) return null;
                      return (
                        <button type="button" className="store-button is-update" onClick={() => void installCatalog(catalogEntry)}>
                          {t('store.update')}
                        </button>
                      );
                    })()}
                    <button type="button" className="store-button" onClick={() => void open(app.id)}>
                      {t('store.open')}
                    </button>
                    <button type="button" className="store-button" onClick={() => void toggleDock(app.id)}>
                      {inDock ? t('store.removeFromDock') : t('store.addToDock')}
                    </button>
                    <button type="button" className="store-button" onClick={() => void removeApp(app)}>
                      {t('store.uninstall')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>,
        ];
      })}

      <footer className="store-foot">{notice || t('store.hint')}</footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
