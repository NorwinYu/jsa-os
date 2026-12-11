import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import type { AppSettings, StatFs } from '@js-anything/sdk';
import { ACCENTS, accentColor, type AccentName } from '../../shared/accent';
import './style.css';

interface AppInfo {
  id: string;
  name: string;
  version: string;
  bytes: number;
  opens: string[];
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function App() {
  const [disk, setDisk] = useState<StatFs | null>(null);
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [pinDraft, setPinDraft] = useState('');
  const [agent, setAgent] = useState<{ provider: string; model: string; baseUrl: string; apiKey: string }>({
    provider: 'pi-deepseek',
    model: 'deepseek-flash',
    baseUrl: 'https://api.deepseek.com',
    apiKey: '',
  });
  const [agentNotice, setAgentNotice] = useState('');
  const [storage, setStorage] = useState<{ usage: number; quota: number } | 'unavailable' | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        setDisk(await sys.fs.statfs());
      } catch {
        setError('无法读取磁盘信息');
      }
      try {
        setSettings(await sys.settings.get());
      } catch {
        setError('无法读取系统设置');
      }
      try {
        if (typeof navigator.storage?.estimate === 'function') {
          const estimate = await navigator.storage.estimate();
          setStorage({ usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 });
        } else {
          setStorage('unavailable');
        }
      } catch {
        setStorage('unavailable');
      }

      try {
        const entries = await sys.fs.readdir('/apps');
        const list: AppInfo[] = [];
        for (const entry of entries) {
          if (entry.type !== 'dir') continue;
          try {
            const manifest = JSON.parse(await sys.fs.readText(`/apps/${entry.name}/manifest.json`)) as {
              name?: string;
              version?: string;
              opens?: string[];
            };
            const files = await sys.fs.readdir(`/apps/${entry.name}`);
            list.push({
              id: entry.name,
              name: manifest.name ?? entry.name,
              version: manifest.version ?? '',
              bytes: files.reduce((total, file) => total + file.size, 0),
              opens: manifest.opens ?? [],
            });
          } catch {
            // A broken image must not break this page.
          }
        }
        list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
        setApps(list);
      } catch {
        setError('无法读取应用列表');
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
  }): Promise<void> => {
    setNotice('');
    try {
      await sys.settings.set(patch);
      setSettings(await sys.settings.get());
      setNotice('已保存');
    } catch {
      setError('修改设置失败');
    }
  };

  const toggleDock = (id: string, visible: boolean): void => {
    if (!settings) return;
    const dock = visible ? [...settings.dock, id] : settings.dock.filter((item) => item !== id);
    void applySettings({ dock });
  };

  const saveAgent = async (): Promise<void> => {
    try {
      await sys.fs.writeText('/home/.agent.json', JSON.stringify(agent, null, 2));
      setAgentNotice('已保存到虚拟磁盘（明文，仅本机）');
    } catch {
      setAgentNotice('保存失败');
    }
  };

  const clearAgent = async (): Promise<void> => {
    try {
      await sys.fs.unlink('/home/.agent.json');
    } catch {
      // Missing file is fine.
    }
    setAgent((previous) => ({ ...previous, apiKey: '' }));
    setAgentNotice('已清除本机保存的 Key');
  };

  const testAgent = async (): Promise<void> => {
    setAgentNotice('正在测试连接…');
    try {
      const response = await sys.net.fetch({
        url: `${agent.baseUrl.replace(/\/$/, '')}/models`,
        headers: { Authorization: `Bearer ${agent.apiKey}` },
        timeoutMs: 15000,
      });
      setAgentNotice(`连接成功：HTTP ${response.status}`);
    } catch (err) {
      setAgentNotice(`连接失败：${err instanceof Error ? err.message : String(err)}`);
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
      setError('无法选择图片');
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
      return '未知';
    }
  })();

  const totalMb = disk ? (disk.totalBlocks * disk.blockSize) / (1024 * 1024) : 0;
  const freeMb = disk ? (disk.freeBlocks * disk.blockSize) / (1024 * 1024) : 0;
  const usedMb = Math.max(0, totalMb - freeMb);

  return (
    <div className="settings">
      <section>
        <h2>关于</h2>
        <div className="row"><span>系统</span><span>JS Anything 0.1.0</span></div>
        <div className="row"><span>应用</span><span>{sys.appId} · 进程 {sys.pid}</span></div>
        <div className="row"><span>窗口</span><span>{window.innerWidth} × {window.innerHeight}</span></div>
        <div className="row"><span>语言</span><span>{navigator.language}</span></div>
      </section>

      <section>
        <h2>智能体</h2>
        <div className="row">
          <span>模型来源</span>
          <span className="theme-group">
            <select
              className="pin-input agent-select"
              value={agent.provider}
              onChange={(event) => setAgent({ ...agent, provider: event.target.value })}
            >
              <option value="mock">本地演示模型</option>
              <option value="pi">Pi（pi-ai faux）</option>
              <option value="pi-deepseek">Pi（pi-ai DeepSeek）</option>
              <option value="pi-openai">Pi（pi-ai OpenAI）</option>
              <option value="openai">OpenAI 兼容（内置循环）</option>
            </select>
          </span>
        </div>
        <div className="row">
          <span>端点</span>
          <span className="theme-group">
            <input
              className="pin-input agent-input"
              value={agent.baseUrl}
              onChange={(event) => setAgent({ ...agent, baseUrl: event.target.value })}
            />
          </span>
        </div>
        <div className="row">
          <span>模型</span>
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
              保存
            </button>
            <button type="button" className="theme-button" onClick={() => void testAgent()}>
              测试
            </button>
            <button type="button" className="theme-button" onClick={() => void clearAgent()}>
              清除
            </button>
          </span>
        </div>
        <div className="row-hint">
          {agentNotice || '任何使用这个网页 OS 的人都可以填自己的 Key；它只写入当前浏览器的虚拟磁盘（IndexedDB），不会上传到服务器。'}
        </div>
      </section>

      <section>
        <h2>安全</h2>
        <div className="row">
          <span>锁屏 PIN</span>
          <span className="theme-group">
            <span className="wallpaper-name">{settings?.pin ? '已设置（4 位数字）' : '未设置'}</span>
            <input
              className="pin-input"
              type="password"
              inputMode="numeric"
              maxLength={4}
              placeholder="4 位数字"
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
              {settings?.pin ? '修改' : '设置'}
            </button>
            {settings?.pin ? (
              <button type="button" className="theme-button" onClick={() => void applySettings({ pin: null })}>
                清除
              </button>
            ) : null}
          </span>
        </div>
        <div className="row-hint">设置后锁屏需要输入这 4 位数字才能解锁（演示用，明文存在设置文件里）。</div>
      </section>

      <section>
        <h2>本机</h2>
        <div className="row"><span>浏览器</span><span>{browser.trim()}</span></div>
        <div className="row"><span>平台</span><span>{navigator.platform || '未知'}</span></div>
        <div className="row">
          <span>屏幕</span>
          <span>
            {window.screen.width} × {window.screen.height} · {window.devicePixelRatio}x
          </span>
        </div>
        <div className="row"><span>逻辑核心</span><span>{navigator.hardwareConcurrency ?? '未知'}</span></div>
        <div className="row"><span>时区</span><span>{timeZone}</span></div>
        <div className="row">
          <span>浏览器存储</span>
          <span>
            {storage === null
              ? '读取中…'
              : storage === 'unavailable'
                ? '不可用'
                : `${formatBytes(storage.usage)} / ${formatBytes(storage.quota)}`}
          </span>
        </div>
      </section>

      <section>
        <h2>磁盘</h2>
        {disk ? (
          <>
            <div className="row"><span>容量</span><span>{totalMb.toFixed(1)} MB</span></div>
            <div className="row"><span>已用</span><span>{usedMb.toFixed(1)} MB</span></div>
            <div className="row"><span>可用</span><span>{freeMb.toFixed(1)} MB</span></div>
            <div className="row">
              <span>索引节点</span>
              <span>{disk.totalInodes - disk.freeInodes} / {disk.totalInodes}</span>
            </div>
            <div className="meter">
              <div className="meter-fill" style={{ width: `${totalMb === 0 ? 0 : (usedMb / totalMb) * 100}%` }} />
            </div>
          </>
        ) : (
          <div className="muted">读取中…</div>
        )}
      </section>

      <section>
        <h2>已安装的应用</h2>
        {apps.length === 0 ? (
          <div className="muted">没有应用</div>
        ) : (
          apps.map((app) => (
            <div key={app.id} className="row app-row">
              <span>
                {app.name}
                <span className="muted"> · {app.id}</span>
              </span>
              <span className="muted">
                {app.version} · {formatBytes(app.bytes)}
              </span>
            </div>
          ))
        )}
      </section>

      <section>
        <h2>外观</h2>
        <div className="row">
          <span>主题</span>
          <span className="theme-group">
            <button
              type="button"
              className={`theme-button${settings?.theme === 'light' ? ' is-active' : ''}`}
              onClick={() => void applySettings({ theme: 'light' })}
            >
              浅色
            </button>
            <button
              type="button"
              className={`theme-button${settings?.theme === 'dark' ? ' is-active' : ''}`}
              onClick={() => void applySettings({ theme: 'dark' })}
            >
              深色
            </button>
            <button
              type="button"
              className={`theme-button${settings?.theme === 'system' ? ' is-active' : ''}`}
              onClick={() => void applySettings({ theme: 'system' })}
            >
              跟随系统
            </button>
          </span>
        </div>
        <div className="row">
          <span>语言 / Language</span>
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
          <span>强调色</span>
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
          <span>壁纸</span>
          <span className="theme-group">
            <span className="wallpaper-name">
              {settings?.wallpaper ? settings.wallpaper.split('/').pop() : '默认渐变'}
            </span>
            <button type="button" className="theme-button" onClick={() => void chooseWallpaper()}>
              选择图片…
            </button>
            {settings?.wallpaper ? (
              <button type="button" className="theme-button" onClick={() => void applySettings({ wallpaper: null })}>
                恢复默认
              </button>
            ) : null}
          </span>
        </div>
      </section>

      <section>
        <h2>Dock 显示</h2>
        {settings ? (
          apps.map((app) => (
            <label key={app.id} className="row toggle-row">
              <span>{app.name}</span>
              <input
                type="checkbox"
                checked={settings.dock.includes(app.id)}
                onChange={(event) => toggleDock(app.id, event.target.checked)}
              />
            </label>
          ))
        ) : (
          <div className="muted">读取中…</div>
        )}
      </section>

      <section>
        <h2>默认打开方式</h2>
        {extensions.length === 0 ? (
          <div className="muted">没有可配置的文件类型</div>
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
                  <option value="">自动（按 id 排序）</option>
                  {candidates.map((app) => (
                    <option key={app.id} value={app.id}>
                      {app.name}
                    </option>
                  ))}
                </select>
              </div>
            );
          })
        )}
      </section>

      <section>
        <h2>快捷键</h2>
        <div className="row"><span>显示或隐藏监视面板</span><span>Ctrl + Alt + M</span></div>
        <div className="row"><span>进入或退出全屏</span><span>Ctrl + Alt + F</span></div>
        <div className="row"><span>保存文档</span><span>Ctrl + S</span></div>
        <div className="row"><span>打开文件</span><span>Ctrl + O</span></div>
        <div className="row"><span>撤销 / 重做</span><span>Ctrl + Z / Ctrl + Shift + Z</span></div>
      </section>

      {notice ? <div className="notice">{notice}</div> : null}
      {error ? <div className="error">{error}</div> : null}
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
