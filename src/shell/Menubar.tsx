import { useEffect, useState } from 'react';
import type { BusEvent } from '../shared/bus';
import type { Bus } from '../shared/bus';
import type { Shell } from './shell';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function formatClock(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAYS[date.getDay()]} ${hh}:${mm}`;
}

export interface MenubarProps {
  bus: Bus;
  shell: Shell;
  appName: string | null;
  inspectorVisible: boolean;
  fullscreen: boolean;
}

export function Menubar({ bus, shell, appName, inspectorVisible, fullscreen }: MenubarProps) {
  const [now, setNow] = useState(() => new Date());
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const off = bus.subscribe((event: BusEvent) => {
      if (event.type === 'irq.clock') setNow(new Date());
    });
    return () => {
      off();
    };
  }, [bus]);

  return (
    <div id="menubar" className="menubar">
      <div className="menubar-left">
        <button
          type="button"
          className="menubar-logo"
          aria-label="系统菜单"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <rect x="1" y="1" width="14" height="14" rx="4" fill="#0a84ff" />
            <path d="M5 11V5m0 3h6m0 3V5" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
        <span className="menubar-app">{appName ?? '桌面'}</span>
      </div>

      <div className="menubar-right">
        <button
          type="button"
          className={`menubar-button${inspectorVisible ? ' is-on' : ''}`}
          title="显示或隐藏监视面板"
          onClick={() => shell.toggleInspector()}
        >
          监视
        </button>
        <button
          type="button"
          className={`menubar-button${fullscreen ? ' is-on' : ''}`}
          title={fullscreen ? '退出全屏' : '进入全屏'}
          onClick={() => void shell.toggleFullscreen()}
        >
          {fullscreen ? '退出全屏' : '全屏'}
        </button>
        <span className="menubar-clock">{formatClock(now)}</span>
      </div>

      {menuOpen ? (
        <div className="menu" onPointerLeave={() => setMenuOpen(false)}>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              shell.showAbout();
            }}
          >
            关于 JS Anything
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              shell.setTheme('light');
            }}
          >
            浅色外观
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              shell.setTheme('dark');
            }}
          >
            深色外观
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              shell.setTheme('system');
            }}
          >
            跟随系统外观
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              shell.lock();
            }}
          >
            锁定屏幕
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              void shell.toggleFullscreen();
            }}
          >
            {fullscreen ? '退出全屏' : '进入全屏'}
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              location.reload();
            }}
          >
            重新启动
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              void shell.requestReinstall();
            }}
          >
            重装系统…
          </button>
        </div>
      ) : null}
    </div>
  );
}
