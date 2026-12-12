import { useEffect, useState } from 'react';
import type { BusEvent } from '../shared/bus';
import type { Bus } from '../shared/bus';
import type { Shell } from './shell';
import type { Kernel } from '../kernel/kernel';
import { tr, type Language } from '../shared/i18n';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function formatClock(date: Date, language: Language): string {
  if (language === 'en') {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
  }
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAYS[date.getDay()]} ${hh}:${mm}`;
}

export interface MenubarProps {
  kernel: Kernel;
  bus: Bus;
  shell: Shell;
  appName: string | null;
  inspectorVisible: boolean;
  fullscreen: boolean;
  language: Language;
  unread: number;
  desktop: number;
  onSearch: () => void;
  onSwitchDesktop: () => void;
  onOverview: () => void;
  clipboardCount: number;
  dnd: boolean;
  onToggleDnd: () => void;
  onOpenClipboard: () => void;
  onOpenNotifications: () => void;
}

export function Menubar({
  kernel,
  bus,
  shell,
  appName,
  inspectorVisible,
  fullscreen,
  language,
  unread,
  desktop,
  onSearch,
  onSwitchDesktop,
  onOverview,
  clipboardCount,
  dnd,
  onToggleDnd,
  onOpenClipboard,
  onOpenNotifications,
}: MenubarProps) {
  const [now, setNow] = useState(() => new Date());
  const [menuOpen, setMenuOpen] = useState(false);
  const [appMenu, setAppMenu] = useState<string | null>(null);

  const activePid = shell.wm.activePid;
  const run = (action: () => void): void => {
    setAppMenu(null);
    action();
  };

  const MENUS: { id: string; label: string; items: { label: string; action: () => void; disabled?: boolean }[] }[] = [
    {
      id: 'file',
      label: tr(language, 'menu.file'),
      items: [
        {
          label: tr(language, 'menu.closeWindow'),
          action: () => {
            if (activePid !== null) kernel.requestClose(activePid);
          },
          disabled: activePid === null,
        },
        {
          label: tr(language, 'menu.launchpad'),
          action: () => shell.openLaunchpad(),
        },
      ],
    },
    {
      id: 'view',
      label: tr(language, 'menu.view'),
      items: [
        { label: fullscreen ? tr(language, 'menubar.exitFullscreen') : tr(language, 'menubar.fullscreen'), action: () => void shell.toggleFullscreen() },
        { label: inspectorVisible ? tr(language, 'menu.hideInspector') : tr(language, 'menu.showInspector'), action: () => shell.toggleInspector() },
        { label: tr(language, 'menu.switchDesktop'), action: () => onSwitchDesktop() },
      ],
    },
    {
      id: 'window',
      label: tr(language, 'menu.window'),
      items: [
        {
          label: tr(language, 'menu.minimize'),
          action: () => {
            if (activePid !== null) shell.wm.minimize(activePid);
          },
          disabled: activePid === null,
        },
        { label: tr(language, 'menu.overview'), action: () => onOverview() },
      ],
    },
    {
      id: 'help',
      label: tr(language, 'menu.help'),
      items: [
        { label: tr(language, 'menubar.about'), action: () => shell.showAbout() },
        { label: tr(language, 'menu.shortcuts'), action: () => shell.launch('settings') },
      ],
    },
  ];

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
        <div className="menubar-menus">
          {MENUS.map((menu) => (
            <div key={menu.id} className="menubar-menu-wrap">
              <button
                type="button"
                className={`menubar-menu-item${appMenu === menu.id ? ' is-open' : ''}`}
                onClick={() => setAppMenu((current) => (current === menu.id ? null : menu.id))}
              >
                {menu.label}
              </button>
              {appMenu === menu.id ? (
                <div className="menu menubar-menu-popup" onPointerLeave={() => setAppMenu(null)}>
                  {menu.items.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      className="menu-item"
                      disabled={item.disabled}
                      onClick={() => run(item.action)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </div>

      <div className="menubar-right">
        <button
          type="button"
          className={`menubar-icon${inspectorVisible ? ' is-on' : ''}`}
          title={tr(language, 'menubar.inspectorTitle')}
          onClick={() => shell.toggleInspector()}
        >
          ▣
        </button>
        <button
          type="button"
          className={`menubar-icon${fullscreen ? ' is-on' : ''}`}
          title={fullscreen ? tr(language, 'menubar.exitFullscreen') : tr(language, 'menubar.fullscreen')}
          onClick={() => void shell.toggleFullscreen()}
        >
          ⛶
        </button>
        <button type="button" className="menubar-icon" onClick={onOverview} title={tr(language, 'overview.title')}>
          ▦
        </button>
        <button
          type="button"
          className={`menubar-icon${dnd ? ' is-on' : ''}`}
          onClick={onToggleDnd}
          title={tr(language, 'menubar.dnd')}
        >
          {dnd ? '☾' : '☀'}
        </button>
        <button type="button" className="menubar-icon" onClick={onOpenClipboard} title={tr(language, 'clip.title')}>
          ⎘{clipboardCount > 0 ? ` ${clipboardCount}` : ''}
        </button>
        <button
          type="button"
          className="menubar-desktop"
          onClick={onSwitchDesktop}
          title={tr(language, 'desktop.switch')}
        >
          {tr(language, 'desktop.label').replace('{n}', String(desktop))}
        </button>
        <button
          type="button"
          className="menubar-search"
          onClick={onSearch}
          title={`${tr(language, 'spot.search')} (Ctrl+Shift+Space)`}
          aria-label={tr(language, 'spot.search')}
        >
          ⌕
        </button>
        <button
          type="button"
          className={`menubar-bell${unread > 0 ? ' has-unread' : ''}`}
          onClick={onOpenNotifications}
          title={tr(language, 'notify.center')}
          aria-label={tr(language, 'notify.center')}
        >
          <span aria-hidden="true">◉</span>
          {unread > 0 ? <span className="menubar-badge">{unread > 9 ? '9+' : unread}</span> : null}
        </button>
        <span className="menubar-clock">{formatClock(now, language)}</span>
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
            {tr(language, 'menubar.about')}
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              shell.setTheme('light');
            }}
          >
            {tr(language, 'menubar.light')}
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              shell.setTheme('dark');
            }}
          >
            {tr(language, 'menubar.dark')}
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              shell.setTheme('system');
            }}
          >
            {tr(language, 'menubar.system')}
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              shell.lock();
            }}
          >
            {tr(language, 'menubar.lock')}
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              void shell.toggleFullscreen();
            }}
          >
            {fullscreen ? tr(language, 'menubar.exitFullscreen') : tr(language, 'menubar.fullscreen')}
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              location.reload();
            }}
          >
            {tr(language, 'menubar.reload')}
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setMenuOpen(false);
              void shell.requestReinstall();
            }}
          >
            {tr(language, 'menubar.reinstall')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
