import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import type { StatFs } from '@js-anything/sdk';
import './style.css';

interface AppInfo {
  id: string;
  name: string;
  version: string;
  bytes: number;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function App() {
  const [disk, setDisk] = useState<StatFs | null>(null);
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        setDisk(await sys.fs.statfs());
      } catch {
        setError('无法读取磁盘信息');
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
            };
            const files = await sys.fs.readdir(`/apps/${entry.name}`);
            list.push({
              id: entry.name,
              name: manifest.name ?? entry.name,
              version: manifest.version ?? '',
              bytes: files.reduce((total, file) => total + file.size, 0),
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
        <h2>快捷键</h2>
        <div className="row"><span>显示或隐藏监视面板</span><span>Ctrl + Alt + M</span></div>
        <div className="row"><span>进入或退出全屏</span><span>Ctrl + Alt + F</span></div>
        <div className="row"><span>保存文档</span><span>Ctrl + S</span></div>
        <div className="row"><span>打开文件</span><span>Ctrl + O</span></div>
        <div className="row"><span>撤销 / 重做</span><span>Ctrl + Z / Ctrl + Shift + Z</span></div>
      </section>

      {error ? <div className="error">{error}</div> : null}
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
