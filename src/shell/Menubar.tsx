import { useEffect, useState } from 'react';
import type { BusEvent } from '../shared/bus';
import type { Bus } from '../shared/bus';
import type { Shell } from './shell';
import type { Kernel } from '../kernel/kernel';
import { tr, type Language } from '../shared/i18n';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** Crisp monochrome menu-bar glyphs drawn as SVG instead of font characters. */
function Icon({ name }: { name: 'monitor' | 'fullscreen' | 'grid' | 'focus' | 'clipboard' | 'search' | 'bell' }) {
  const common = {
    width: 15,
    height: 15,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.4,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (name === 'monitor') {
    return (
      <svg {...common}>
        <rect x="1.8" y="3" width="12.4" height="8.4" rx="1.2" />
        <path d="M6 14h4M8 11.4V14" />
      </svg>
    );
  }
  if (name === 'fullscreen') {
    return (
      <svg {...common}>
        <path d="M6 2.5H2.5V6M10 2.5h3.5V6M6 13.5H2.5V10M10 13.5h3.5V10" />
      </svg>
    );
  }
  if (name === 'grid') {
    return (
      <svg {...common}>
        <rect x="2.5" y="2.5" width="4.6" height="4.6" rx="1" />
        <rect x="8.9" y="2.5" width="4.6" height="4.6" rx="1" />
        <rect x="2.5" y="8.9" width="4.6" height="4.6" rx="1" />
        <rect x="8.9" y="8.9" width="4.6" height="4.6" rx="1" />
      </svg>
    );
  }
  if (name === 'focus') {
    return (
      <svg {...common}>
        <path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8Z" />
      </svg>
    );
  }
  if (name === 'clipboard') {
    return (
      <svg {...common}>
        <rect x="4" y="3" width="8" height="10.5" rx="1.4" />
        <path d="M6.4 3V2h3.2v1" />
      </svg>
    );
  }
  if (name === 'search') {
    return (
      <svg {...common}>
        <circle cx="7" cy="7" r="4.2" />
        <path d="m10.2 10.2 3 3" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M8 2.2a4 4 0 0 0-4 4v3.2L2.6 11.6h10.8L12 9.4V6.2a4 4 0 0 0-4-4Z" />
      <path d="M6.5 13.2a1.6 1.6 0 0 0 3 0" />
    </svg>
  );
}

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
        { label: tr(language, 'menu.toggleIcons'), action: () => shell.toggleDesktopIcons() },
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
        { label: tr(language, 'menu.tile'), action: () => shell.tileWindows() },
        { label: tr(language, 'menu.cascade'), action: () => shell.cascadeWindows() },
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
          <Icon name="monitor" />
        </button>
        <button
          type="button"
          className={`menubar-icon${fullscreen ? ' is-on' : ''}`}
          title={fullscreen ? tr(language, 'menubar.exitFullscreen') : tr(language, 'menubar.fullscreen')}
          onClick={() => void shell.toggleFullscreen()}
        >
          <Icon name="fullscreen" />
        </button>
        <button type="button" className="menubar-icon" onClick={onOverview} title={tr(language, 'overview.title')}>
          <Icon name="grid" />
        </button>
        <button
          type="button"
          className={`menubar-icon${dnd ? ' is-on' : ''}`}
          onClick={onToggleDnd}
          title={tr(language, 'menubar.dnd')}
        >
          <Icon name="focus" />
        </button>
        <button type="button" className="menubar-icon" onClick={onOpenClipboard} title={tr(language, 'clip.title')}>
          <Icon name="clipboard" />
          {clipboardCount > 0 ? <span className="menubar-count">{clipboardCount}</span> : null}
        </button>
        <div className="menubar-desktops">
          {Array.from({ length: 3 }, (_, index) => index + 1).map((number) => {
            const windows = shell.wm.getState().windows.filter((win) => win.desktop === number).length;
            return (
              <button
                key={number}
                type="button"
                className={`menubar-desktop-dot${number === desktop ? ' is-active' : ''}`}
                title={`${tr(language, 'desktop.label').replace('{n}', String(number))} · ${windows} 个窗口`}
                onClick={() => shell.wm.switchDesktop(number)}
              >
                {number}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="menubar-search"
          onClick={onSearch}
          title={`${tr(language, 'spot.search')} (Ctrl+Shift+Space)`}
          aria-label={tr(language, 'spot.search')}
        >
          <Icon name="search" />
        </button>
        <button
          type="button"
          className={`menubar-bell${unread > 0 ? ' has-unread' : ''}`}
          onClick={onOpenNotifications}
          title={tr(language, 'notify.center')}
          aria-label={tr(language, 'notify.center')}
        >
          <Icon name="bell" />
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
              shell.lock();
            }}
          >
            {tr(language, 'menubar.switchUser')}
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
