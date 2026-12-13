import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { imageMime } from '../../shared/image-utils';
import { sys } from '@js-anything/sdk';
import type { AppSettings, StatFs } from '@js-anything/sdk';
import { ACCENTS, accentColor, type AccentName } from '../../shared/accent';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

interface AppInfo {
  id: string;
  name: string;
  nameEn?: string;
  version: string;
  bytes: number;
  opens: string[];
  permissions?: { fs?: string[]; spawn?: boolean; net?: string[]; settings?: boolean; system?: boolean };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const NAV: { title: string; items: { id: string; label: string }[] }[] = [
  {
    title: 'set.grpGeneral',
    items: [
      { id: 'about', label: 'set.about' },
      { id: 'appearance', label: 'set.appearance' },
      { id: 'dock', label: 'set.dock' },
      { id: 'defaultApps', label: 'set.defaultApps' },
      { id: 'startup', label: 'set.startup' },
      { id: 'shortcuts', label: 'set.shortcuts' },
      { id: 'accessibility', label: 'set.accessibility' },
    ],
  },
  {
    title: 'set.grpPrivacy',
    items: [
      { id: 'security', label: 'set.security' },
      { id: 'permissions', label: 'set.permissions' },
      { id: 'users', label: 'set.users' },
    ],
  },
  {
    title: 'set.grpSystem',
    items: [
      { id: 'machine', label: 'set.machine' },
      { id: 'disk', label: 'set.disk' },
      { id: 'autoLock', label: 'set.autoLock' },
      { id: 'trashSection', label: 'set.trashSection' },
      { id: 'quietHours', label: 'set.quietHours' },
      { id: 'notifications', label: 'set.notifications' },
    ],
  },
  {
    title: 'set.grpAgent',
    items: [{ id: 'agent', label: 'agent.title' }],
  },
  {
    title: 'set.grpDeveloper',
    items: [{ id: 'developer', label: 'set.developer' }],
  },
];

const OPENED_AT = Date.now();

function formatUptime(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function App() {
  const [activeSection, setActiveSection] = useState('about');
  const [navQuery, setNavQuery] = useState('');
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const [disk, setDisk] = useState<StatFs | null>(null);
  const [memory, setMemory] = useState<{ used: number; totalLimit: number; perProcessLimit: number } | null>(null);
  const [appCount, setAppCount] = useState(0);
  const [permQuery, setPermQuery] = useState('');
  const [permFilter, setPermFilter] = useState<'all' | 'net' | 'system'>('all');
  const [permOpen, setPermOpen] = useState<string[]>([]);
  const [wallpaperUrl, setWallpaperUrl] = useState<string | null>(null);
  const [sysInfo, setSysInfo] = useState<{ screen: { width: number; height: number }; windows: number; processes: number; uptimeMs: number } | null>(null);
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [pinDraft, setPinDraft] = useState('');
  const [agent, setAgent] = useState<{ provider: string; model: string; baseUrl: string; apiKey: string; searxUrl?: string }>({
    provider: 'deepseek',
    model: 'deepseek-flash',
    baseUrl: 'https://api.deepseek.com',
    apiKey: '',
  });
  const [agentNotice, setAgentNotice] = useState('');
  const language = settings?.language ?? documentLanguage();
  const appName = (app: AppInfo): string => (language === 'en' && app.nameEn ? app.nameEn : app.name);
  const t = (key: string): string => tr(language, key);
  const [notice, setNotice] = useState('');
  const [newUser, setNewUser] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const target = settings?.wallpaper ?? null;
    if (!target) {
      setWallpaperUrl(null);
      return;
    }
    let url: string | null = null;
    let cancelled = false;
    void (async () => {
      try {
        const bytes = await sys.fs.readFile(target);
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        url = URL.createObjectURL(new Blob([buffer], { type: imageMime(target) }));
        if (!cancelled) setWallpaperUrl(url);
      } catch {
        if (!cancelled) setWallpaperUrl(null);
      }
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [settings?.wallpaper]);

  useEffect(() => {
    void (async () => {
      try {
        const text = await sys.fs.readText('/home/.agent.json');
        const parsed = JSON.parse(text) as Record<string, string>;
        const next = Object.fromEntries(Object.entries(parsed).filter(([, value]) => typeof value === 'string'));
        if (next['provider'] !== undefined && next['provider'] !== 'mock') next['provider'] = 'deepseek';
        setAgent((previous) => ({ ...previous, ...next }));
      } catch {
        // No saved config yet.
      }
    })();
  }, []);

  useEffect(() => {
    const el = settingsRef.current;
    if (!el) return;
    const onScroll = (): void => {
      const sections = [...el.querySelectorAll<HTMLElement>('section[id]')];
      let current = sections[0]?.id.replace('sec-', '') ?? 'about';
      const top = el.getBoundingClientRect().top;
      for (const section of sections) {
        if (section.getBoundingClientRect().top - top <= 60) current = section.id.replace('sec-', '');
      }
      setActiveSection(current);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        setAppCount((await sys.images.list()).length);
      } catch {
        // The app list is informational only.
      }
      try {
        setMemory(await sys.memory.get());
      } catch {
        // Memory report is optional; the section simply stays empty.
      }
      try {
        setDisk(await sys.fs.statfs());
      } catch {
        setError(t('set.diskError'));
      }
      try {
        setSettings(await sys.settings.get());
        setSysInfo(await sys.system.info().catch(() => null));
      } catch {
        setError(t('set.settingsError'));
      }

      try {
        const entries = await sys.fs.readdir('/apps');
        const list: AppInfo[] = [];
        for (const entry of entries) {
          if (entry.type !== 'dir') continue;
          try {
            const manifest = JSON.parse(await sys.fs.readText(`/apps/${entry.name}/manifest.json`)) as {
              name?: string;
              nameEn?: string;
              version?: string;
              opens?: string[];
              permissions?: AppInfo['permissions'];
            };
            const files = await sys.fs.readdir(`/apps/${entry.name}`);
            list.push({
              id: entry.name,
              name: manifest.name ?? entry.name,
              nameEn: manifest.nameEn,
              version: manifest.version ?? '',
              bytes: files.reduce((total, file) => total + file.size, 0),
              opens: manifest.opens ?? [],
              permissions: manifest.permissions,
            });
          } catch {
            // A broken image must not break this page.
          }
        }
        list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
        setApps(list);
      } catch {
        setError(t('set.errReadApps'));
      }
    })();
  }, []);

  const extensions = [...new Set(apps.flatMap((app) => app.opens))].sort();

  const applySettings = async (patch: {
    dock?: string[];
    defaultApps?: Record<string, string>;
    theme?: 'light' | 'dark' | 'system';
    wallpaper?: string | null;
    accent?: AccentName;
    pin?: string | null;
    language?: 'zh' | 'en';
    startup?: string[];
    dndFrom?: string | null;
    dndTo?: string | null;
    lockAfterMinutes?: number;
    trashRetentionDays?: number;
    mutedApps?: string[];
    reduceMotion?: boolean;
    highContrast?: boolean;
  }): Promise<void> => {
    setNotice('');
    try {
      await sys.settings.set(patch);
      setSettings(await sys.settings.get());
      setNotice(t('set.saved'));
    } catch {
      setError(t('set.errSave'));
    }
  };

  const toggleDock = (id: string, visible: boolean): void => {
    if (!settings) return;
    const dock = visible
      ? settings.dock.includes(id)
        ? settings.dock
        : [...settings.dock, id]
      : settings.dock.filter((item) => item !== id);
    void applySettings({ dock });
  };

  const saveAgent = async (): Promise<void> => {
    try {
      await sys.fs.writeText('/home/.agent.json', JSON.stringify(agent, null, 2));
      setAgentNotice(t('set.agentSaved'));
    } catch {
      setAgentNotice(t('set.agentSaveFailed'));
    }
  };

  const clearAgent = async (): Promise<void> => {
    try {
      await sys.fs.unlink('/home/.agent.json');
    } catch {
      // Missing file is fine.
    }
    setAgent((previous) => ({ ...previous, apiKey: '' }));
    setAgentNotice(t('set.agentCleared'));
  };

  const testAgent = async (): Promise<void> => {
    setAgentNotice(t('set.agentTesting'));
    try {
      const response = await sys.net.fetch({
        url: `${agent.baseUrl.replace(/\/$/, '')}/models`,
        headers: { Authorization: `Bearer ${agent.apiKey}` },
        timeoutMs: 15000,
      });
      setAgentNotice(t('set.agentOk').replace('{status}', String(response.status)));
    } catch (err) {
      setAgentNotice(t('set.agentFail').replace('{msg}', err instanceof Error ? err.message : String(err)));
    }
  };

  const chooseWallpaper = async (): Promise<void> => {
    try {
      const chosen = await sys.dialog.openFile({
        extensions: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif'],
        startDir: '/home/图片',
      });
      if (chosen) await applySettings({ wallpaper: chosen });
    } catch {
      setError(t('set.errPickImage'));
    }
  };

  const changeDefault = (extension: string, appId: string): void => {
    if (!settings) return;
    const defaultApps = { ...settings.defaultApps };
    if (appId === '') delete defaultApps[extension];
    else defaultApps[extension] = appId;
    void applySettings({ defaultApps });
  };

  const userAgent = navigator.userAgent;
  const browser = userAgent.includes('Edg/')
    ? `Edge ${userAgent.match(/Edg\/([\d.]+)/)?.[1] ?? ''}`
    : userAgent.includes('Chrome/')
      ? `Chrome ${userAgent.match(/Chrome\/([\d.]+)/)?.[1] ?? ''}`
      : userAgent.includes('Firefox/')
        ? `Firefox ${userAgent.match(/Firefox\/([\d.]+)/)?.[1] ?? ''}`
        : userAgent.includes('Safari/')
          ? `Safari ${userAgent.match(/Version\/([\d.]+)/)?.[1] ?? ''}`
          : userAgent.slice(0, 48);
  const timeZone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return t('set.unknown');
    }
  })();

  const totalMb = disk ? (disk.totalBlocks * disk.blockSize) / (1024 * 1024) : 0;
  const freeMb = disk ? (disk.freeBlocks * disk.blockSize) / (1024 * 1024) : 0;
  const usedMb = Math.max(0, totalMb - freeMb);

  const ensureUsersDir = async (): Promise<void> => {
    try {
      await sys.fs.mkdir('/system/users');
    } catch {
      // Already there.
    }
  };

  const switchUser = async (name: string): Promise<void> => {
    const current = await sys.settings.get();
    if (name === current.user) return;
    await sys.system.switchProfile(name);
  };

  const createUser = async (): Promise<void> => {
    const name = newUser.trim().slice(0, 24);
    if (!name || !settings || settings.users.includes(name)) return;
    const current = await sys.settings.get();
    await ensureUsersDir();
    await sys.fs.writeText(`/system/users/${name}.json`, JSON.stringify({ ...current, user: name, windows: {} }, null, 2));
    await sys.settings.set({ users: [...settings.users, name] });
    setNewUser('');
    setNotice(`${t('set.createUser')}: ${name}`);
  };

  const deleteUser = async (name: string): Promise<void> => {
    if (!settings || name === settings.user || settings.users.length <= 1) return;
    try {
      await sys.fs.unlink(`/system/users/${name}.json`);
    } catch {
      // Already gone.
    }
    await sys.settings.set({ users: settings.users.filter((item) => item !== name) });
  };

  return (
    <div className="settings">
      <nav className="settings-nav">
        <input
          className="settings-nav-search"
          value={navQuery}
          placeholder={t('set.search')}
          spellCheck={false}
          onChange={(event) => setNavQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            const needle = navQuery.trim().toLowerCase();
            if (needle === '') return;
            const hit = NAV.flatMap((group) => group.items).find((item) =>
              `${t(item.label)} ${item.id}`.toLowerCase().includes(needle),
            );
            if (hit) {
              document.getElementById(`sec-${hit.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              setActiveSection(hit.id);
            }
          }}
        />
        {NAV.map((group) => {
          const needle = navQuery.trim().toLowerCase();
          const items = group.items.filter(
            (item) => needle === '' || `${t(item.label)} ${item.id}`.toLowerCase().includes(needle),
          );
          if (items.length === 0) return null;
          return (
          <div key={group.title} className="settings-nav-group">
            <div className="settings-nav-title">{t(group.title)}</div>
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`settings-nav-item${activeSection === item.id ? ' is-active' : ''}`}
                onClick={() => {
                  document.getElementById(`sec-${item.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  setActiveSection(item.id);
                }}
              >
                {t(item.label)}
              </button>
            ))}
          </div>
          );
        })}
      </nav>
      <div className="settings-body" ref={settingsRef}>
      <section id="sec-about">
        <h2>{t('set.about')}</h2>
        <div className="about-hero">
          <div className="about-mark">JS</div>
          <div className="about-hero-text">
            <div className="about-name">JS Anything</div>
            <div className="about-version">{t('about.version')} 0.1.0</div>
          </div>
        </div>
        <div className="about-grid">
          <div className="about-block">
            <div className="about-title">{t('about.groupSystem')}</div>
            <div className="about-row"><span>{t('about.kernel')}</span><span>js-kernel</span></div>
            <div className="about-row">
              <span>{t('about.display')}</span>
              <span>{sysInfo && sysInfo.screen.width > 0 ? `${sysInfo.screen.width} × ${sysInfo.screen.height}` : '—'}</span>
            </div>
            <div className="about-row"><span>{t('about.runtime')}</span><span>{t('about.runtimeValue')}</span></div>
            <div className="about-row"><span>{t('about.uptime')}</span><span>{formatUptime(Date.now() - OPENED_AT)}</span></div>
          </div>
          <div className="about-block">
            <div className="about-title">{t('about.groupHardware')}</div>
            <div className="about-row"><span>{t('about.cpu')}</span><span>{t('about.cpuValue')}</span></div>
            <div className="about-row">
              <span>{t('about.memory')}</span>
              <span>{memory ? `${formatBytes(memory.used)} / ${formatBytes(memory.totalLimit)}` : '…'}</span>
            </div>
            <div className="about-row">
              <span>{t('about.perProcess')}</span>
              <span>{memory ? formatBytes(memory.perProcessLimit) : '…'}</span>
            </div>
          </div>
          <div className="about-block">
            <div className="about-title">{t('about.groupStorage')}</div>
            <div className="about-row">
              <span>{t('about.disk')}</span>
              <span>
                {disk
                  ? `${formatBytes((disk.totalBlocks - disk.freeBlocks) * disk.blockSize)} / ${formatBytes(disk.totalBlocks * disk.blockSize)}`
                  : '…'}
              </span>
            </div>
            <div className="about-row"><span>{t('set.appCount')}</span><span>{appCount}</span></div>
            <div className="about-row"><span>{t('about.windows')}</span><span>{sysInfo?.windows ?? 0}</span></div>
            <div className="about-row"><span>{t('about.processes')}</span><span>{sysInfo?.processes ?? 0}</span></div>
          </div>
          <div className="about-block">
            <div className="about-title">{t('about.groupAccount')}</div>
            <div className="about-row"><span>{t('about.user')}</span><span>{settings?.user ?? '—'}</span></div>
            <div className="about-row"><span>{t('set.userCount')}</span><span>{settings?.users.length ?? 1}</span></div>
            <div className="about-row">
              <span>{t('set.language')}</span>
              <span>{settings?.language === 'en' ? 'English' : '中文'}</span>
            </div>
            <div className="about-row"><span>{t('set.app')}</span><span>{sys.appId} · pid {sys.pid}</span></div>
          </div>
        </div>
      </section>

      <section id="sec-developer">
        <h2>{t('set.developer')}</h2>
        <div className="row">
          <span>{t('set.memory')}</span>
          <span>{memory ? `${formatBytes(memory.used)} / ${formatBytes(memory.totalLimit)}` : '…'}</span>
        </div>
        <div className="row">
          <span>{t('set.memLimit')}</span>
          <span className="theme-group">
            <input
              type="range"
              min={2}
              max={64}
              step={2}
              value={memory ? Math.round(memory.perProcessLimit / 1024 / 1024) : 32}
              onChange={(event) => {
                const bytes = Number(event.target.value) * 1024 * 1024;
                void sys.memory
                  .setLimit(bytes)
                  .then(setMemory)
                  .catch(() => undefined);
              }}
            />
            <b>{memory ? Math.round(memory.perProcessLimit / 1024 / 1024) : 32} MB</b>
          </span>
        </div>
        <div className="row-hint">{t('set.memLimitHint')}</div>
      </section>

      <section id="sec-agent">
        <h2>{t('agent.title')}</h2>
        <div className="row">
          <span>{t('agent.modelSource')}</span>
          <span className="theme-group">
            <select
              className="pin-input agent-select"
              value={agent.provider}
              onChange={(event) => setAgent({ ...agent, provider: event.target.value })}
            >
              <option value="mock">{t('agent.providerMock')}</option>
              <option value="deepseek">{t('agent.providerDeepseek')}</option>
            </select>
          </span>
        </div>
        <div className="row">
          <span>{t('agent.endpoint')}</span>
          <span className="theme-group">
            <input
              className="pin-input agent-input"
              value={agent.baseUrl}
              onChange={(event) => setAgent({ ...agent, baseUrl: event.target.value })}
            />
          </span>
        </div>
        <div className="row">
          <span>{t('agent.model')}</span>
          <span className="theme-group">
            <input
              className="pin-input agent-input"
              value={agent.model}
              onChange={(event) => setAgent({ ...agent, model: event.target.value })}
            />
          </span>
        </div>
        <div className="row">
          <span>API Key</span>
          <span className="theme-group">
            <input
              className="pin-input agent-input"
              type="password"
              placeholder="sk-…"
              value={agent.apiKey}
              onChange={(event) => setAgent({ ...agent, apiKey: event.target.value })}
            />
            <button type="button" className="theme-button" onClick={() => void saveAgent()}>
              {t('agent.save')}
            </button>
            <button type="button" className="theme-button" onClick={() => void testAgent()}>
              {t('agent.test')}
            </button>
            <button type="button" className="theme-button" onClick={() => void clearAgent()}>
              {t('set.clear')}
            </button>
          </span>
        </div>
        <div className="row">
          <span>{t('set.searxLabel')}</span>
          <span className="theme-group">
            <input
              className="pin-input agent-input"
              value={agent.searxUrl ?? ''}
              placeholder={t('set.searxPlaceholder')}
              onChange={(event) => setAgent({ ...agent, searxUrl: event.target.value })}
              title={t('set.searxHint')}
            />
          </span>
        </div>
        <div className="row-hint">
          {agentNotice || t('set.agentHint')}
        </div>
      </section>

      <section id="sec-security">
        <h2>{t('set.security')}</h2>
        <div className="row">
          <span>{t('set.pin')}</span>
          <span className="theme-group">
            <span className="wallpaper-name">{settings?.pin ? t('set.pinSet') : t('set.pinUnset')}</span>
            <input
              className="pin-input"
              type="password"
              inputMode="numeric"
              maxLength={4}
              placeholder={t('set.pinPlaceholder')}
              value={pinDraft}
              onChange={(event) => setPinDraft(event.target.value.replace(/\D/g, '').slice(0, 4))}
            />
            <button
              type="button"
              className="theme-button"
              disabled={!/^\d{4}$/.test(pinDraft)}
              onClick={() => {
                void applySettings({ pin: pinDraft }).then(() => setPinDraft(''));
              }}
            >
              {settings?.pin ? t('set.change') : t('set.set')}
            </button>
            {settings?.pin ? (
              <button type="button" className="theme-button" onClick={() => void applySettings({ pin: null })}>
                {t('set.clear')}
              </button>
            ) : null}
          </span>
        </div>
        <div className="row-hint">{t('set.pinHint')}</div>
      </section>

      <section id="sec-machine">
        <h2>{t('set.machine')}</h2>
        <div className="row"><span>{t('set.browser')}</span><span>{browser.trim()}</span></div>
        <div className="row"><span>{t('set.platform')}</span><span>{navigator.platform || t('set.unknown')}</span></div>
        <div className="row">
          <span>{t('set.screen')}</span>
          <span>
            {window.screen.width} × {window.screen.height} · {window.devicePixelRatio}x
          </span>
        </div>
        <div className="row"><span>{t('set.cores')}</span><span>{navigator.hardwareConcurrency ?? t('set.unknown')}</span></div>
        <div className="row"><span>{t('set.timezone')}</span><span>{timeZone}</span></div>
        <div className="row">
          <span>{t('set.storage')}</span>
          <span>{disk ? `${usedMb.toFixed(1)} MB / ${totalMb.toFixed(1)} MB` : t('set.loading')}</span>
        </div>
      </section>

      <section id="sec-disk">
        <h2>{t('set.disk')}</h2>
        {disk ? (
          <>
            <div className="row"><span>{t('set.capacity')}</span><span>{totalMb.toFixed(1)} MB</span></div>
            <div className="row"><span>{t('set.used')}</span><span>{usedMb.toFixed(1)} MB</span></div>
            <div className="row"><span>{t('set.free')}</span><span>{freeMb.toFixed(1)} MB</span></div>
            <div className="row">
              <span>{t('set.inodes')}</span>
              <span>{disk.totalInodes - disk.freeInodes} / {disk.totalInodes}</span>
            </div>
            <div className="meter">
              <div className="meter-fill" style={{ width: `${totalMb === 0 ? 0 : (usedMb / totalMb) * 100}%` }} />
            </div>
          </>
        ) : (
          <div className="muted">{t('set.loading')}</div>
        )}
      </section>

      <section id="sec-apps">
        <h2>{t('set.apps')}</h2>
        {apps.length === 0 ? (
          <div className="muted">{t('set.noApps')}</div>
        ) : (
          apps.map((app) => (
            <div key={app.id} className="row app-row">
              <span>
                {appName(app)}
                <span className="muted"> · {app.id}</span>
              </span>
              <span className="muted">
                {app.version} · {formatBytes(app.bytes)}
              </span>
            </div>
          ))
        )}
      </section>

      <section id="sec-appearance">
        <h2>{t('set.appearance')}</h2>
        <div className="row">
          <span>{t('set.theme')}</span>
          <span className="theme-group">
            <button
              type="button"
              className={`theme-button${settings?.theme === 'light' ? ' is-active' : ''}`}
              onClick={() => void applySettings({ theme: 'light' })}
            >
              {t('set.light')}
            </button>
            <button
              type="button"
              className={`theme-button${settings?.theme === 'dark' ? ' is-active' : ''}`}
              onClick={() => void applySettings({ theme: 'dark' })}
            >
              {t('set.dark')}
            </button>
            <button
              type="button"
              className={`theme-button${settings?.theme === 'system' ? ' is-active' : ''}`}
              onClick={() => void applySettings({ theme: 'system' })}
            >
              {t('set.followSystem')}
            </button>
          </span>
        </div>
        <div className="row">
          <span>{t('set.language')} / Language</span>
          <span className="theme-group">
            <button
              type="button"
              className={`theme-button${settings?.language === 'zh' ? ' is-active' : ''}`}
              onClick={() => void applySettings({ language: 'zh' })}
            >
              中文
            </button>
            <button
              type="button"
              className={`theme-button${settings?.language === 'en' ? ' is-active' : ''}`}
              onClick={() => void applySettings({ language: 'en' })}
            >
              English
            </button>
          </span>
        </div>
        <div className="row">
          <span>{t('set.accent')}</span>
          <span className="accent-group">
            {(Object.keys(ACCENTS) as AccentName[]).map((name) => (
              <button
                key={name}
                type="button"
                className={`accent-dot${settings?.accent === name ? ' is-active' : ''}`}
                style={{ background: accentColor(name) }}
                aria-label={name}
                onClick={() => void applySettings({ accent: name })}
              />
            ))}
          </span>
        </div>
        <div className="row">
          <span>{t('set.wallpaper')}</span>
          <span className="theme-group">
            {wallpaperUrl ? (
              <img className="wallpaper-thumb" src={wallpaperUrl} alt="" />
            ) : (
              <span className="wallpaper-thumb is-empty" aria-hidden="true" />
            )}
            <span className="wallpaper-name">
              {settings?.wallpaper ? settings.wallpaper.split('/').pop() : t('set.defaultGradient')}
            </span>
            <button type="button" className="theme-button" onClick={() => void chooseWallpaper()}>
              {t('set.chooseImage')}
            </button>
            {settings?.wallpaper ? (
              <button type="button" className="theme-button" onClick={() => void applySettings({ wallpaper: null })}>
                {t('set.reset')}
              </button>
            ) : null}
          </span>
        </div>
      </section>

      <section id="sec-dock">
        <h2>{t('set.dock')}</h2>
        {settings ? (
          apps.map((app) => (
            <label key={app.id} className="row toggle-row">
              <span>{appName(app)}</span>
              <input
                type="checkbox"
                checked={settings.dock.includes(app.id)}
                onChange={(event) => toggleDock(app.id, event.target.checked)}
              />
            </label>
          ))
        ) : (
          <div className="muted">{t('set.loading')}</div>
        )}
      </section>

      <section id="sec-defaultApps">
        <h2>{t('set.defaultApps')}</h2>
        {settings && Object.keys(settings.defaultApps).length > 0 ? (
          <div className="row">
            <span className="muted">
              {t('set.defaultCount').replace('{n}', String(Object.keys(settings.defaultApps).length))}
            </span>
            <button
              type="button"
              className="theme-button"
              onClick={() => void sys.settings.set({ defaultApps: {} }).then(() => sys.settings.get()).then(setSettings).catch(() => undefined)}
            >
              {t('set.defaultReset')}
            </button>
          </div>
        ) : null}
        {extensions.length === 0 ? (
          <div className="muted">{t('set.noFileTypes')}</div>
        ) : (
          extensions.map((extension) => {
            const candidates = apps.filter((app) => app.opens.includes(extension));
            return (
              <div key={extension} className="row">
                <span>{extension}</span>
                <select
                  className="picker"
                  value={settings?.defaultApps[extension] ?? ''}
                  onChange={(event) => changeDefault(extension, event.target.value)}
                >
                  <option value="">{t('set.auto')}</option>
                  {candidates.map((app) => (
                    <option key={app.id} value={app.id}>
                      {appName(app)}
                    </option>
                  ))}
                </select>
              </div>
            );
          })
        )}
      </section>

      <section id="sec-trashSection">
        <h2>{t('set.trashSection')}</h2>
        {settings ? (
          <div className="row">
            <span>{t('set.trashRetention')}</span>
            <select
              className="picker"
              value={settings.trashRetentionDays ?? 30}
              onChange={(event) => void applySettings({ trashRetentionDays: Number(event.target.value) })}
            >
              <option value={0}>{t('set.keepForever')}</option>
              <option value={7}>{t('set.days').replace('{n}', '7')}</option>
              <option value={30}>{t('set.days').replace('{n}', '30')}</option>
              <option value={90}>{t('set.days').replace('{n}', '90')}</option>
            </select>
          </div>
        ) : null}
      </section>

      <section id="sec-autoLock">
        <h2>{t('set.autoLock')}</h2>
        {settings ? (
          <div className="row">
            <span>{t('set.autoLockAfter')}</span>
            <select
              className="picker"
              value={settings.lockAfterMinutes ?? 0}
              onChange={(event) => void applySettings({ lockAfterMinutes: Number(event.target.value) })}
            >
              <option value={0}>{t('set.autoLockNever')}</option>
              <option value={1}>1 {t('set.minutes')}</option>
              <option value={5}>5 {t('set.minutes')}</option>
              <option value={15}>15 {t('set.minutes')}</option>
              <option value={30}>30 {t('set.minutes')}</option>
            </select>
          </div>
        ) : (
          <div className="muted">{t('set.loading')}</div>
        )}
      </section>

      <section id="sec-quietHours">
        <h2>{t('set.quietHours')}</h2>
        {settings ? (
          <>
            <div className="row">
              <span>{t('set.quietFrom')}</span>
              <input
                className="picker"
                type="time"
                value={settings.dndFrom ?? ''}
                onChange={(event) => void applySettings({ dndFrom: event.target.value || null })}
              />
            </div>
            <div className="row">
              <span>{t('set.quietTo')}</span>
              <input
                className="picker"
                type="time"
                value={settings.dndTo ?? ''}
                onChange={(event) => void applySettings({ dndTo: event.target.value || null })}
              />
            </div>
            <div className="row">
              <span className="muted">{t('set.quietHint')}</span>
              <button
                type="button"
                className="theme-button"
                onClick={() => void applySettings({ dndFrom: null, dndTo: null })}
              >
                {t('set.quietClear')}
              </button>
            </div>
          </>
        ) : (
          <div className="muted">{t('set.loading')}</div>
        )}
      </section>

      <section id="sec-permissions">
        <h2>{t('set.permissions')}</h2>
        <div className="muted">{t('set.permHint')}</div>
        <div className="row">
          <input
            className="perm-search"
            value={permQuery}
            placeholder={t('set.permSearch')}
            onChange={(event) => setPermQuery(event.target.value)}
          />
          <span className="theme-group">
            {(['all', 'net', 'system'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className={`theme-button${permFilter === value ? ' is-active' : ''}`}
                onClick={() => setPermFilter(value)}
              >
                {t(value === 'all' ? 'set.permAll' : value === 'net' ? 'set.permNetOnly' : 'set.permSystemOnly')}
              </button>
            ))}
          </span>
        </div>
        <div className="muted perm-summary">
          {t('set.permSummary')
            .replace('{apps}', String(apps.length))
            .replace('{net}', String(apps.filter((app) => (app.permissions?.net ?? []).length > 0).length))
            .replace('{system}', String(apps.filter((app) => app.permissions?.system === true).length))}
        </div>
        {apps
          .filter((app) => {
            const needle = permQuery.trim().toLowerCase();
            if (needle !== '' && !`${app.id} ${app.name} ${app.nameEn ?? ''}`.toLowerCase().includes(needle)) return false;
            if (permFilter === 'net') return (app.permissions?.net ?? []).length > 0;
            if (permFilter === 'system') return app.permissions?.system === true;
            return true;
          })
          .map((app) => {
            const fsPaths = app.permissions?.fs ?? [];
            const net = app.permissions?.net ?? [];
            const risky = net.includes('*') || app.permissions?.system === true;
            const expanded = permOpen.includes(app.id);
            return (
              <div key={`perm-${app.id}`} className="perm-row">
                <button
                  type="button"
                  className="perm-app"
                  onClick={() =>
                    setPermOpen((previous) =>
                      previous.includes(app.id) ? previous.filter((id) => id !== app.id) : [...previous, app.id],
                    )
                  }
                  aria-expanded={expanded}
                >
                  <span className={`perm-caret${expanded ? ' is-open' : ''}`} aria-hidden="true">
                    ›
                  </span>
                  {appName(app)}
                  {risky ? <span className="perm-risk">!</span> : null}
                </button>
                <span className="perm-values">
                  {fsPaths.length > 0 ? (
                    <span className="perm-chip" title={fsPaths.join(', ')}>
                      {t('set.permFs')} {fsPaths.length}
                    </span>
                  ) : null}
                  {net.length > 0 ? (
                    <span className={`perm-chip${net.includes('*') ? ' is-strong' : ''}`} title={net.join(', ')}>
                      {t('set.permNet')} {net.includes('*') ? '*' : net.length}
                    </span>
                  ) : null}
                  {app.permissions?.spawn === true ? <span className="perm-chip">{t('set.permSpawn')}</span> : null}
                  {app.permissions?.settings === true ? <span className="perm-chip">{t('set.permSettings')}</span> : null}
                  {app.permissions?.system === true ? <span className="perm-chip is-strong">{t('set.permSystem')}</span> : null}
                  {fsPaths.length === 0 && net.length === 0 && app.permissions?.spawn !== true && app.permissions?.settings !== true && app.permissions?.system !== true ? (
                    <span className="perm-none">{t('set.permNone')}</span>
                  ) : null}
                </span>
                {expanded ? (
                  <div className="perm-detail">
                    {fsPaths.length > 0 ? (
                      <div className="perm-detail-row">
                        <span className="perm-detail-key">{t('set.permFs')}</span>
                        <span>{fsPaths.join(' · ')}</span>
                      </div>
                    ) : null}
                    {net.length > 0 ? (
                      <div className="perm-detail-row">
                        <span className="perm-detail-key">{t('set.permNet')}</span>
                        <span>{net.join(' · ')}</span>
                      </div>
                    ) : null}
                    <div className="perm-detail-row">
                      <span className="perm-detail-key">{t('set.permFlags')}</span>
                      <span>
                        {[
                          app.permissions?.spawn === true ? t('set.permSpawn') : null,
                          app.permissions?.settings === true ? t('set.permSettings') : null,
                          app.permissions?.system === true ? t('set.permSystem') : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || t('set.permNone')}
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
      </section>

      <section id="sec-accessibility">
        <h2>{t('set.accessibility')}</h2>
        <div className="muted">{t('set.a11yHint')}</div>
        {settings ? (
          <>
            <label className="row toggle-row">
              <span>
                {t('set.reduceMotion')}
                <span className="muted"> · {t('set.reduceMotionHint')}</span>
              </span>
              <input
                type="checkbox"
                checked={settings.reduceMotion}
                onChange={(event) => void applySettings({ reduceMotion: event.target.checked })}
              />
            </label>
            <label className="row toggle-row">
              <span>
                {t('set.highContrast')}
                <span className="muted"> · {t('set.highContrastHint')}</span>
              </span>
              <input
                type="checkbox"
                checked={settings.highContrast}
                onChange={(event) => void applySettings({ highContrast: event.target.checked })}
              />
            </label>
          </>
        ) : null}
      </section>

      <section id="sec-notifications">
        <h2>{t('set.notifications')}</h2>
        <div className="muted">{t('set.notifyHint')}</div>
        {settings ? (
          <>
            <div className="row">
              <span>
                {t('set.mutedCount').replace('{n}', String(settings.mutedApps.length))}
              </span>
              <button
                type="button"
                className="theme-button"
                disabled={settings.mutedApps.length === 0}
                onClick={() => void applySettings({ mutedApps: [] })}
              >
                {t('set.unmuteAll')}
              </button>
            </div>
            {apps.map((app) => (
              <label key={`mute-${app.id}`} className="row toggle-row">
                <span>{appName(app)}</span>
                <input
                  type="checkbox"
                  checked={settings.mutedApps.includes(app.id)}
                  onChange={(event) => {
                    const next = event.target.checked
                      ? [...settings.mutedApps, app.id]
                      : settings.mutedApps.filter((id) => id !== app.id);
                    void applySettings({ mutedApps: next });
                  }}
                />
              </label>
            ))}
          </>
        ) : null}
      </section>

      <section id="sec-startup">
        <h2>{t('set.startup')}</h2>
        {settings ? (
          <>
            {apps.map((app) => (
              <label key={app.id} className="row toggle-row">
                <span>{appName(app)}</span>
                <input
                  type="checkbox"
                  checked={settings.startup.includes(app.id)}
                  onChange={(event) => {
                    const next = event.target.checked
                      ? [...settings.startup, app.id]
                      : settings.startup.filter((id) => id !== app.id);
                    void applySettings({ startup: next });
                  }}
                />
              </label>
            ))}
            <div className="muted">{t('set.startupHint')}</div>
          </>
        ) : (
          <div className="muted">{t('set.loading')}</div>
        )}
      </section>

      <section id="sec-users">
        <h2>{t('set.users')}</h2>
        {settings ? (
          <>
            <div className="row">
              <span>{t('set.currentUser')}</span>
              <span>{settings.user}</span>
            </div>
            {settings.users.map((name) => (
              <div key={name} className="row">
                <span>{name}</span>
                <span style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="theme-button"
                    disabled={name === settings.user}
                    onClick={() => void switchUser(name)}
                  >
                    {t('set.switchUser')}
                  </button>
                  <button
                    type="button"
                    className="theme-button"
                    disabled={name === settings.user || settings.users.length <= 1}
                    onClick={() => void deleteUser(name)}
                  >
                    {t('set.deleteUser')}
                  </button>
                </span>
              </div>
            ))}
            <div className="row">
              <input
                className="picker"
                value={newUser}
                placeholder={t('set.newUser')}
                onChange={(event) => setNewUser(event.target.value)}
              />
              <button type="button" className="theme-button" onClick={() => void createUser()}>
                {t('set.createUser')}
              </button>
            </div>
            <div className="muted">{t('set.userHint')}</div>
          </>
        ) : (
          <div className="muted">{t('set.loading')}</div>
        )}
      </section>

      <section id="sec-shortcuts">
        <h2>{t('set.shortcuts')}</h2>
        <div className="muted">{t('set.shortcutHint')}</div>
        {[
          {
            group: t('set.shortcutGroupWindow'),
            rows: [
              [t('set.shortcutClose'), ['⌘/Ctrl', 'W']],
              [t('set.shortcutMinimize'), ['⌘/Ctrl', 'M']],
              [t('set.shortcutSwitcher'), ['Alt', 'Tab']],
              [t('set.shortcutTileLeft'), ['Alt', 'Shift', '←']],
              [t('set.shortcutTileRight'), ['Alt', 'Shift', '→']],
              [t('set.shortcutMaximize'), ['Alt', 'Shift', '↑']],
            ],
          },
          {
            group: t('set.shortcutGroupDesktop'),
            rows: [
              [t('set.shortcutDesktopPrev'), ['Alt', 'Shift', '[']],
              [t('set.shortcutDesktopNext'), ['Alt', 'Shift', ']']],
              [t('set.shortcutMoveDesktopPrev'), ['Ctrl', 'Alt', 'Shift', '←']],
              [t('set.shortcutMoveDesktopNext'), ['Ctrl', 'Alt', 'Shift', '→']],
            ],
          },
          {
            group: t('set.shortcutGroupGlobal'),
            rows: [
              [t('set.shortcutSpotlight'), ['Ctrl', 'Shift', 'Space']],
              [t('set.shortcutInspector'), ['Ctrl', 'Alt', 'M']],
              [t('set.shortcutFullscreen'), ['Ctrl', 'Alt', 'F']],
            ],
          },
          {
            group: t('set.shortcutGroupApp'),
            rows: [
              [t('set.shortcutSave'), ['⌘/Ctrl', 'S']],
              [t('set.shortcutOpen'), ['⌘/Ctrl', 'O']],
              [t('set.shortcutUndo'), ['⌘/Ctrl', 'Z']],
              [t('set.shortcutRedo'), ['⌘/Ctrl', 'Shift', 'Z']],
            ],
          },
        ].map((section) => (
          <div key={section.group} className="set-shortcut-group">
            <div className="set-shortcut-title">{section.group}</div>
            {section.rows.map(([label, keys]) => (
              <div key={String(label)} className="row set-shortcut-row">
                <span>{label}</span>
                <span className="set-keys">
                  {(keys as string[]).map((key) => (
                    <kbd key={key} className="set-kbd">
                      {key}
                    </kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
        ))}
      </section>

      {notice ? <div className="notice">{notice}</div> : null}
      {error ? <div className="error">{error}</div> : null}
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
