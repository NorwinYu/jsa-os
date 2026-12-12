import { useEffect, useMemo, useRef, useState } from 'react';
import type { Kernel } from '../kernel/kernel';
import type { Manifest } from '../shared/protocol';
import type { Shell } from './shell';
import { tr, type Language } from '../shared/i18n';

export interface DockProps {
  language: Language;
  kernel: Kernel;
  shell: Shell;
  apps: readonly Manifest[];
  icons: Readonly<Record<string, string>>;
  running: ReadonlySet<string>;
}

export function Dock({ kernel, shell, apps, icons, running, language }: DockProps) {
  // Belt and braces: settings can be edited by hand, so never render one app twice.
  const uniqueApps = useMemo(() => {
    const seen = new Set<string>();
    return apps.filter((app) => (seen.has(app.id) ? false : (seen.add(app.id), true)));
  }, [apps]);
  const [menu, setMenu] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const dockRef = useRef<HTMLDivElement>(null);

  // macOS-style magnification: scale each icon by its distance to the pointer.
  const magnify = (clientX: number | null): void => {
    const dock = dockRef.current;
    if (!dock) return;
    const icons = [...dock.querySelectorAll<HTMLElement>('.dock-item')];
    for (const icon of icons) {
      if (clientX === null) {
        icon.style.transform = '';
        continue;
      }
      const rect = icon.getBoundingClientRect();
      const center = rect.left + rect.width / 2;
      const distance = Math.abs(clientX - center);
      const scale = 1 + 0.42 * Math.exp(-((distance / 58) ** 2));
      icon.style.transform = `translateY(${-(scale - 1) * 14}px) scale(${scale})`;
    }
  };

  useEffect(() => {
    if (!menu) return;
    const close = (): void => setMenu(null);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menu]);

  const open = (app: Manifest): void => {
    setMenu(null);
    const windows = shell.wm.getState().windows.filter((win) => win.appId === app.id);
    if (windows.length === 0) {
      shell.launch(app.id);
      return;
    }
    const mostRecent = windows.reduce((best, win) => (win.focusSeq > best.focusSeq ? win : best));
    shell.focusWindow(mostRecent.pid);
  };

  const nameOf = (app: { name: string; nameEn?: string }): string =>
    language === 'en' && app.nameEn ? app.nameEn : app.name;

  const pidsOf = (appId: string): number[] =>
    kernel.procs.list().filter((proc) => proc.appId === appId).map((proc) => proc.pid);

  return (
    <div
      id="dock"
      className="dock"
      ref={dockRef}
      onPointerMove={(event) => magnify(event.clientX)}
      onPointerLeave={() => magnify(null)}
    >
      {uniqueApps.map((app) => {
        const icon = icons[app.id];
        const pids = pidsOf(app.id);
        return (
          <div
            key={app.id}
            className="dock-item-wrap"
            onPointerEnter={() => {
              if (pids.length === 0) return;
              if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
              hoverTimer.current = window.setTimeout(() => setHover(app.id), 300);
            }}
            onPointerLeave={() => {
              if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
              hoverTimer.current = null;
              setHover((value) => (value === app.id ? null : value));
            }}
          >
            {hover === app.id && pids.length > 0 ? (
              (() => {
                const windows = shell.wm.getState().windows.filter((win) => win.appId === app.id);
                const top = windows.reduce((best, win) => (win.focusSeq > best.focusSeq ? win : best), windows[0]!);
                return (
                  <div className="dock-preview" onPointerEnter={() => setHover(app.id)}>
                    <div className="dock-preview-head">
                      <span className="dock-preview-app">{nameOf(app)}</span>
                      <span className={`dock-preview-state${top.state === 'minimized' ? ' is-min' : ''}`}>
                        {top.state === 'minimized' ? tr(language, 'dock.minimized') : tr(language, 'dock.running')}
                      </span>
                    </div>
                    <div className="dock-preview-title">{top.title || nameOf(app)}</div>
                    <div className="dock-preview-meta">
                      {Math.round(top.rect.width)} × {Math.round(top.rect.height)}
                      {windows.length > 1 ? ` · ${windows.length} ${tr(language, 'dock.windows')}` : ''}
                    </div>
                  </div>
                );
              })()
            ) : null}
            <button
              type="button"
              className={`dock-item${dragging === app.id ? ' is-dragging' : ''}`}
              title={nameOf(app)}
              draggable
              onDragStart={(event) => {
                setDragging(app.id);
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', app.id);
              }}
              onDragEnd={() => setDragging(null)}
              onDragOver={(event) => {
                if (dragging && dragging !== app.id) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                const source = dragging ?? event.dataTransfer.getData('text/plain');
                setDragging(null);
                if (!source || source === app.id) return;
                const order = kernel.settings.dock.filter((id) => id !== source);
                const target = order.indexOf(app.id);
                order.splice(target < 0 ? order.length : target, 0, source);
                kernel.updateSettings({ dock: order });
                void kernel.flushSettings();
              }}
              onClick={() => open(app)}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setMenu(menu === app.id ? null : app.id);
              }}
            >
              {icon ? (
                <img
                  className="dock-icon"
                  alt={app.name}
                  draggable={false}
                  src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(icon)}`}
                />
              ) : (
                <span className="dock-icon-placeholder" />
              )}
              {pids.length > 0 ? <span className="dock-dot" /> : null}
            </button>

            {menu === app.id ? (
              <div className="dock-menu" onPointerDown={(event) => event.stopPropagation()}>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setMenu(null);
                    shell.launch(app.id);
                  }}
                >
                  {tr(language, 'dock.newWindow')}
                </button>
                {pids.length > 1 ? (
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => {
                      setMenu(null);
                      for (const pid of pids) shell.focusWindow(pid);
                    }}
                  >
                    {tr(language, 'dock.showAll')}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setMenu(null);
                    kernel.updateSettings({ dock: kernel.settings.dock.filter((id) => id !== app.id) });
                    void kernel.flushSettings();
                  }}
                >
                  {tr(language, 'dock.remove')}
                </button>
                {pids.length > 0 ? (
                  <>
                    <button
                      type="button"
                      className="menu-item"
                      onClick={() => {
                        setMenu(null);
                        for (const pid of pids) kernel.requestClose(pid);
                      }}
                    >
                      {tr(language, 'dock.quit')}
                    </button>
                    <button
                      type="button"
                      className="menu-item"
                      onClick={() => {
                        setMenu(null);
                        for (const pid of pids) kernel.kill(pid, 'killed');
                      }}
                    >
                      {tr(language, 'dock.forceQuit')}
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
      <button
        type="button"
        className="dock-item dock-launchpad"
        title={tr(language, 'lp.allApps')}
        onClick={() => shell.openLaunchpad()}
      >
        <span className="dock-glyph">▦</span>
      </button>
      <span className="dock-sep" />
    </div>
  );
}
