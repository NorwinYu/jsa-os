import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Kernel } from '../kernel/kernel';
import { Boot } from './Boot';
import { Dock } from './Dock';
import { Inspector } from './Inspector';
import { LockScreen } from './LockScreen';
import { Spotlight } from './Spotlight';
import { Launchpad } from './Launchpad';
import { tr } from '../shared/i18n';
import { Menubar } from './Menubar';
import { MessageBox } from './dialogs/MessageBox';
import type { Shell } from './shell';
import { WindowView } from './Window';
import { readSnoozed, writeSnoozed } from './snooze';

export interface DesktopProps {
  kernel: Kernel;
  shell: Shell;
}

/**
 * The desktop. Every window is keyed by pid and the window list is sorted by pid,
 * so React never moves an iframe in the DOM (that would reload the container).
 */
/** macOS-like desktop icons drawn as SVG: distinct by kind instead of emoji. */
function DesktopIconArt({ name, type }: { name: string; type: string }) {
  if (type === 'dir') {
    return (
      <svg className="desktop-icon-art" width="46" height="46" viewBox="0 0 48 48" aria-hidden="true">
        <defs>
          <linearGradient id="folder-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#7cc4ff" />
            <stop offset="1" stopColor="#2f83e8" />
          </linearGradient>
        </defs>
        <path
          d="M6 14a3 3 0 0 1 3-3h9l4 4h17a3 3 0 0 1 3 3v20a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V14Z"
          fill="url(#folder-fill)"
          stroke="rgba(255,255,255,0.55)"
        />
        <path d="M6 19h36" stroke="rgba(255,255,255,0.35)" />
      </svg>
    );
  }
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  const accent =
    ext === 'md' ? '#0a84ff' : ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext) ? '#bf5af2' : ext === 'html' || ext === 'htm' ? '#ff453a' : '#8e8e93';
  return (
    <svg className="desktop-icon-art" width="46" height="46" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M12 5h16l8 8v30a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" fill="#fbfbfd" stroke="rgba(0,0,0,0.16)" />
      <path d="M28 5v8h8" fill="#e5e5ea" stroke="rgba(0,0,0,0.12)" />
      <g stroke={accent} strokeWidth="2.4" strokeLinecap="round">
        <path d="M18 20h13M18 26h13M18 32h9" />
      </g>
    </svg>
  );
}

export function Desktop({ kernel, shell }: DesktopProps) {
  const state = useSyncExternalStore(shell.subscribe, shell.getState);
  const wmState = useSyncExternalStore(
    (listener) => shell.wm.subscribe(listener),
    () => shell.wm.getState(),
  );
  const procs = useSyncExternalStore(
    (listener) => kernel.procs.subscribe(listener),
    () => kernel.procs.list(),
  );

  const [notes, setNotes] = useState<{ id: number; appId: string; title: string; body: string; at: number }[]>([]);
  const notesLoaded = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (let attempt = 0; attempt < 20 && !cancelled; attempt += 1) {
        try {
          const raw = await kernel.vfs.readFile('/home/.notifications.json');
          const parsed = JSON.parse(new TextDecoder().decode(raw)) as typeof notes;
          if (Array.isArray(parsed) && parsed.length > 0 && !cancelled) {
            setNotes(parsed.slice(0, 50));
            setUnread(parsed.length);
            break;
          }
        } catch {
          // Not booted yet, or nothing persisted.
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      notesLoaded.current = true;
    })();
    return () => {
      cancelled = true;
    };
  }, [kernel]);

  const [clearedNotes, setClearedNotes] = useState<{ list: typeof notes; until: number } | null>(null);

  const scheduleToastDismiss = (id: number): void => {
    const timer = window.setTimeout(() => {
      toastTimers.current.delete(id);
      setToasts((previous) => previous.filter((item) => item.id !== id));
    }, 4500);
    toastTimers.current.set(id, timer);
  };

  useEffect(() => {
    if (!clearedNotes) return;
    const timer = window.setInterval(() => {
      if (Date.now() > clearedNotes.until) setClearedNotes(null);
    }, 400);
    return () => window.clearInterval(timer);
  }, [clearedNotes]);

  const persistNotes = (list: typeof notes): void => {
    void kernel.vfs
      .writeFile('/home/.notifications.json', new TextEncoder().encode(JSON.stringify(list.slice(0, 50), null, 2)))
      .catch(() => undefined);
  };

  const stateRef = useRef(state);
  stateRef.current = state;

  const [unread, setUnread] = useState(0);
  const [readIds, setReadIds] = useState<number[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('jsa.notify.read') ?? '[]') as unknown;
      return Array.isArray(raw) ? raw.filter((item): item is number => typeof item === 'number').slice(-200) : [];
    } catch {
      return [];
    }
  });

  const markRead = (id: number): void => {
    setReadIds((previous) => {
      if (previous.includes(id)) return previous;
      const next = [...previous, id].slice(-200);
      try {
        localStorage.setItem('jsa.notify.read', JSON.stringify(next));
      } catch {
        // Badge only.
      }
      return next;
    });
  };

  const markAllRead = (): void => {
    const next = [...new Set([...readIds, ...notes.map((note) => note.id)])].slice(-200);
    setReadIds(next);
    try {
      localStorage.setItem('jsa.notify.read', JSON.stringify(next));
    } catch {
      // Badge only.
    }
  };
  const [centerOpen, setCenterOpen] = useState(false);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [clipHistory, setClipHistory] = useState<{ text: string; at: number }[]>([]);
  const [desktopItems, setDesktopItems] = useState<{ name: string; type: string }[]>([]);
  const [iconPositions, setIconPositions] = useState<Record<string, { x: number; y: number }>>({});
  const dragIcon = useRef<{ name: string; startX: number; startY: number; originX: number; originY: number } | null>(null);
  const [deskMenu, setDeskMenu] = useState<{ x: number; y: number } | null>(null);
  const [hideIcons, setHideIcons] = useState(() => {
    try {
      return localStorage.getItem('jsa.desktop.hideIcons') === '1';
    } catch {
      return false;
    }
  });
  const [iconMenu, setIconMenu] = useState<{ x: number; y: number; name: string } | null>(null);
  const [clipOpen, setClipOpen] = useState(false);
  interface Toast {
    id: number;
    appId: string;
    title: string;
    body: string;
    count: number;
  }

  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastTimers = useRef<Map<number, number>>(new Map());
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('jsa.notify.collapsed') ?? '{}') as Record<string, unknown>;
      const clean: Record<string, boolean> = {};
      for (const [key, value] of Object.entries(raw)) if (typeof value === 'boolean') clean[key] = value;
      return clean;
    } catch {
      return {};
    }
  });

  const persistCollapsed = (next: Record<string, boolean>): void => {
    try {
      localStorage.setItem('jsa.notify.collapsed', JSON.stringify(next));
    } catch {
      // Storage may be unavailable; the in-memory state still works.
    }
  };

  const [switcher, setSwitcher] = useState<{ open: boolean; index: number; pids: number[] }>({
    open: false,
    index: 0,
    pids: [],
  });


  useEffect(() => {
    void (async () => {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        try {
          const raw = await kernel.vfs.readFile('/home/.clipboard.json');
          const parsed = JSON.parse(new TextDecoder().decode(raw)) as { text: string; at: number }[];
          if (Array.isArray(parsed)) {
            setClipHistory(parsed.slice(0, 10));
            return;
          }
        } catch {
          // Not booted yet or nothing saved.
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    })();
  }, [kernel]);

  useEffect(() => {
    const off = kernel.bus.subscribe((event) => {
      if (event.type === 'desktop.toggleIcons') {
        setHideIcons((value) => {
          const next = !value;
          try {
            localStorage.setItem('jsa.desktop.hideIcons', next ? '1' : '0');
          } catch {
            // Preference only.
          }
          return next;
        });
        return;
      }
      if (event.type === 'clipboard.change') {
        const data = event.data as { text: string; at: number };
        setClipHistory((previous) => {
          const next = [data, ...previous.filter((item) => item.text !== data.text)].slice(0, 10);
          void kernel.vfs
            .writeFile('/home/.clipboard.json', new TextEncoder().encode(JSON.stringify(next, null, 2)))
            .catch(() => undefined);
          return next;
        });
        return;
      }
      if (event.type !== 'notify') return;
      const data = event.data as { appId: string; title: string; body: string; at: number; crash?: boolean };
      let title = data.title;
      if (data.crash) {
        const current = stateRef.current;
        const app = current.apps.find((item) => item.id === data.appId);
        const name = app ? (current.language === 'en' && app.nameEn ? app.nameEn : app.name) : data.appId;
        title = `${tr(current.language, 'notify.appCrashed')} · ${name}`;
      }
      const note = { id: event.seq, appId: data.appId, title, body: data.body ?? '', at: data.at };
      setNotes((previous) => {
        const next = [note, ...previous].slice(0, 50);
        persistNotes(next);
        return next;
      });
      if (!kernel.settings.mutedApps.includes(note.appId)) {
        setToasts((previous) => {
          const existing = previous.find((item) => item.appId === note.appId && item.title === note.title);
          if (existing) {
            const timer = toastTimers.current.get(existing.id);
            if (timer !== undefined) window.clearTimeout(timer);
            scheduleToastDismiss(existing.id);
            return previous.map((item) => (item.id === existing.id ? { ...item, count: item.count + 1, body: note.body || item.body } : item));
          }
          scheduleToastDismiss(note.id);
          return [{ id: note.id, appId: note.appId, title: note.title, body: note.body ?? '', count: 1 }, ...previous].slice(0, 2);
        });
      }
      setUnread((value) => value + 1);
    });
    return () => {
      off();
    };
  }, [kernel]);

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const dir = kernel.homePath('/home/桌面');
        const items = await kernel.vfs.readdir(null, dir);
        setDesktopItems(items.slice(0, 24).map((item) => ({ name: item.name, type: item.type })));
      } catch {
        setDesktopItems([]);
      }
    };
    void load();
    void (async () => {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        try {
          const raw = await kernel.vfs.readFile(kernel.homePath('/home/.desktop.json'));
          const parsed = JSON.parse(new TextDecoder().decode(raw)) as Record<string, { x: number; y: number }>;
          if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
            setIconPositions(parsed);
            return;
          }
        } catch {
          // Not booted yet, or no saved layout.
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    })();
    const timer = window.setInterval(() => void load(), 4000);
    return () => window.clearInterval(timer);
  }, [kernel]);

  const positionOf = (name: string, index: number): { x: number; y: number } =>
    iconPositions[name] ?? { x: 12, y: 12 + index * 96 };

  const savePositions = (next: Record<string, { x: number; y: number }>): void => {
    void kernel.vfs
      .writeFile(kernel.homePath('/home/.desktop.json'), new TextEncoder().encode(JSON.stringify(next, null, 2)))
      .catch(() => undefined);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOverviewOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const closeSwitcher = useCallback((): void => {
    setSwitcher((previous) => {
      const pid = previous.pids[previous.index];
      if (previous.open && pid !== undefined) shell.focusWindow(pid);
      return { open: false, index: 0, pids: [] };
    });
  }, [shell]);

  // Alt+Tab window switcher: Alt+Tab cycles, releasing Alt or Enter focuses.
  useEffect(() => {
    const order = (): number[] =>
      [...shell.wm.getState().windows].sort((a, b) => b.focusSeq - a.focusSeq).map((win) => win.pid);

    const onDown = (event: KeyboardEvent): void => {
      if (event.altKey && event.key === 'Tab') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        setSwitcher((previous) => {
          const pids = previous.open ? previous.pids : order();
          if (pids.length === 0) return previous;
          const step = event.shiftKey ? -1 : 1;
          const index = previous.open ? (previous.index + step + pids.length) % pids.length : step > 0 ? 1 % pids.length : 0;
          return { open: true, index, pids };
        });
        return;
      }
      if (!switcher.open) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setSwitcher({ open: false, index: 0, pids: [] });
      } else if (event.key === 'Enter') {
        event.preventDefault();
        closeSwitcher();
      }
    };
    const onUp = (event: KeyboardEvent): void => {
      if (event.key === 'Alt' && switcher.open) closeSwitcher();
    };
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
    };
  }, [shell, switcher, closeSwitcher]);

  const computerRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);

  // Keep the kernel's compositor display list in sync with the window manager.
  useEffect(() => {
    kernel.display.sync(
      wmState.windows.map((win) => ({
        pid: win.pid,
        appId: win.appId,
        x: win.rect.x,
        y: win.rect.y,
        width: win.rect.width,
        height: win.rect.height,
        state: win.state,
        z: win.focusSeq,
      })),
    );
  }, [kernel, wmState]);

  // Boot the kernel once the shell exists, so the boot screen can show the steps.
  useEffect(() => {
    void shell.boot();
  }, [shell]);

  // The desktop fills the whole viewport like a real display.
  useEffect(() => {
    shell.attachScreen(screenRef.current);
  }, [shell]);

  // In fullscreen the screen element fills the viewport, so the window manager
  // must follow its real size rather than the computed 16:10 box.
  useEffect(() => {
    const el = screenRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const width = el.clientWidth;
      const height = el.clientHeight;
      if (width > 0 && height > 0) shell.setScreen({ width, height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [shell]);

  // Keyboard events reach the shell only while focus is not inside a container (V8).
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      kernel.input.key(
        {
          kind: 'key',
          down: event.type === 'keydown',
          code: event.code,
          ctrl: event.ctrlKey,
          alt: event.altKey,
          shift: event.shiftKey,
          meta: event.metaKey,
          repeat: event.repeat,
          global: false,
        },
        'shell',
        0,
      );
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
    };
  }, [kernel]);

  const pointer = (phase: 'down' | 'up' | 'move') => (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = screenRef.current?.getBoundingClientRect();
    if (!rect) return;
    kernel.input.pointer(
      { kind: 'pointer', phase, x: event.clientX - rect.left, y: event.clientY - rect.top },
      'shell',
      0,
    );
  };

  const running = new Set(procs.map((proc) => proc.appId));
  const dockOrder = [...new Set(kernel.settings.dock)];
  const byId = new Map(state.apps.map((app) => [app.id, app]));
  // Pinned apps plus running apps that are not pinned; installed but idle apps
  // outside the pinned list (such as the `hello` debug image) stay off the Dock.
  const dockApps = [
    ...dockOrder.map((id) => byId.get(id)).filter((app): app is NonNullable<typeof app> => app !== undefined),
    ...state.apps.filter((app) => !dockOrder.includes(app.id) && running.has(app.id)),
  ];
  const activeProc = wmState.activePid === null ? null : procs.find((proc) => proc.pid === wmState.activePid) ?? null;
  const localizedName = (manifest: { name: string; nameEn?: string }): string =>
    state.language === 'en' && manifest.nameEn ? manifest.nameEn : manifest.name;
  const appName = activeProc ? localizedName(activeProc.manifest) : null;
  const manifests = new Map(state.apps.map((app) => [app.id, app]));
  const bucketOf = (at: number): 'today' | 'yesterday' | 'earlier' => {
    const date = new Date(at);
    const today = new Date();
    const startOf = (value: Date): number =>
      new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
    const offset = Math.round((startOf(today) - startOf(date)) / 86_400_000);
    return offset <= 0 ? 'today' : offset === 1 ? 'yesterday' : 'earlier';
  };

  return (
    <>
      <div id="computer" ref={computerRef}>
        <div
          id="screen"
          data-reduce-motion={kernel.settings.reduceMotion ? 'true' : 'false'}
          data-high-contrast={kernel.settings.highContrast ? 'true' : 'false'}
          ref={screenRef}
          tabIndex={-1}
            onPointerDown={pointer('down')}
            onPointerUp={pointer('up')}
            onPointerMove={pointer('move')}
            onContextMenu={(event) => event.preventDefault()}
          >
            <div
              id="wallpaper"
              onPointerDown={() => {
                shell.wm.clearFocus();
                setDeskMenu(null);
              }}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes('application/x-jsa-paths')) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'copy';
                }
              }}
              onDrop={(event) => {
                const raw = event.dataTransfer.getData('application/x-jsa-paths');
                if (!raw) return;
                event.preventDefault();
                let paths: string[] = [];
                try {
                  paths = JSON.parse(raw) as string[];
                } catch {
                  return;
                }
                void (async () => {
                  const dir = kernel.homePath('/home/桌面');
                  const copyTree = async (source: string, target: string): Promise<void> => {
                    const stat = await kernel.vfs.stat(null, source);
                    if (stat.type === 'dir') {
                      await kernel.vfs.mkdir(null, target).catch(() => undefined);
                      for (const entry of await kernel.vfs.readdir(null, source)) {
                        await copyTree(`${source}/${entry.name}`, `${target}/${entry.name}`);
                      }
                      return;
                    }
                    const data = await kernel.vfs.readFile(source);
                    await kernel.vfs.writeFile(target, data);
                  };
                  for (const source of paths) {
                    const base = source.slice(source.lastIndexOf('/') + 1);
                    let name = base;
                    for (let index = 2; ; index += 1) {
                      try {
                        await kernel.vfs.stat(null, `${dir}/${name}`);
                        name = `${base} ${index}`;
                      } catch {
                        break;
                      }
                    }
                    try {
                      await copyTree(source, `${dir}/${name}`);
                    } catch (err) {
                      console.error('desktop drop failed', err);
                    }
                  }
                })();
              }}
              onContextMenu={(event) => {
                const rect = screenRef.current?.getBoundingClientRect();
                event.preventDefault();
                setDeskMenu({
                  x: rect ? Math.min(event.clientX - rect.left, (rect.width ?? 0) - 180) : event.clientX,
                  y: rect ? Math.min(event.clientY - rect.top, (rect.height ?? 0) - 200) : event.clientY,
                });
              }}
            />

            {desktopItems.length > 0 && !hideIcons ? (
              <div className="desktop-icons">
                {desktopItems.map((item, index) => {
                  const pos = positionOf(item.name, index);
                  return (
                  <button
                    type="button"
                    key={item.name}
                    className="desktop-icon"
                    style={{ left: pos.x, top: pos.y }}
                    onPointerDown={(event) => {
                      if (event.button !== 0) return;
                      event.currentTarget.setPointerCapture(event.pointerId);
                      dragIcon.current = { name: item.name, startX: event.clientX, startY: event.clientY, originX: pos.x, originY: pos.y };
                    }}
                    onPointerMove={(event) => {
                      const drag = dragIcon.current;
                      if (!drag || drag.name !== item.name) return;
                      const dx = event.clientX - drag.startX;
                      const dy = event.clientY - drag.startY;
                      if (Math.abs(dx) + Math.abs(dy) < 3) return;
                      const next = { ...iconPositions, [item.name]: { x: Math.max(0, drag.originX + dx), y: Math.max(0, drag.originY + dy) } };
                      setIconPositions(next);
                    }}
                    onPointerUp={() => {
                      if (dragIcon.current) {
                        dragIcon.current = null;
                        savePositions(iconPositions);
                      }
                    }}
                    onDoubleClick={() => {
                      void kernel.openPathAsShell(`/home/桌面/${item.name}`).catch(() => undefined);
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      const rect = screenRef.current?.getBoundingClientRect();
                      setIconMenu({
                        x: rect ? Math.min(event.clientX - rect.left, (rect.width ?? 0) - 180) : event.clientX,
                        y: rect ? Math.min(event.clientY - rect.top, (rect.height ?? 0) - 140) : event.clientY,
                        name: item.name,
                      });
                    }}
                  >
                    <DesktopIconArt name={item.name} type={item.type} />
                    <span className="desktop-icon-name">{item.name}</span>
                  </button>
                  );
                })}
              </div>
            ) : null}

            <div id="windows">
              {wmState.windows.map((win) => (
                <WindowView
                  key={win.pid}
                  win={win}
                  title={
                    manifests.get(win.appId) && win.title === manifests.get(win.appId)?.name
                      ? localizedName(manifests.get(win.appId) as { name: string; nameEn?: string })
                      : win.title
                  }
                  language={state.language}
                  wm={shell.wm}
                  kernel={kernel}
                  active={wmState.activePid === win.pid}
                  onDialogResult={(pid, result) => shell.finishDialog(pid, result)}
                  offDesktop={win.desktop !== wmState.activeDesktop}
                />
              ))}
            </div>

            <div className="notify-layer">
              {(state.dnd ? [] : toasts).map((toast) => (
                <div key={toast.id} className="notify-toast">
                  <div className="notify-toast-head">
                    <span className="notify-title">{toast.title}</span>
                    {toast.count > 1 ? <span className="notify-toast-count">×{toast.count}</span> : null}
                  </div>
                  {toast.body ? <div className="notify-body">{toast.body}</div> : null}
                </div>
              ))}
            </div>
            {deskMenu ? (
              <div className="desk-menu" style={{ left: deskMenu.x, top: deskMenu.y }} onPointerDown={(event) => event.stopPropagation()}>
                <button
                  type="button"
                  className="desk-menu-item"
                  onClick={() => {
                    setDeskMenu(null);
                    void (async () => {
                      const dir = kernel.homePath('/home/桌面');
                      let name = tr(state.language, 'desk.newFolder');
                      for (let index = 2; ; index += 1) {
                        try {
                          await kernel.vfs.stat(null, `${dir}/${name}`);
                          name = `${tr(state.language, 'desk.newFolder')} ${index}`;
                        } catch {
                          break;
                        }
                      }
                      try {
                        await kernel.vfs.mkdir(null, `${dir}/${name}`);
                      } catch {
                        // Already exists.
                      }
                    })();
                  }}
                >
                  {tr(state.language, 'desk.newFolder')}
                </button>
                <button
                  type="button"
                  className="desk-menu-item"
                  onClick={() => {
                    setDeskMenu(null);
                    void (async () => {
                      const dir = kernel.homePath('/home/桌面');
                      let name = tr(state.language, 'desk.newFile');
                      for (let index = 2; ; index += 1) {
                        try {
                          await kernel.vfs.stat(null, `${dir}/${name}`);
                          name = `${tr(state.language, 'desk.newFile').replace('.txt', '')} ${index}.txt`;
                        } catch {
                          break;
                        }
                      }
                      await kernel.vfs.writeFile(`${dir}/${name}`, new TextEncoder().encode('')).catch(() => undefined);
                    })();
                  }}
                >
                  {tr(state.language, 'desk.newFile')}
                </button>
                <button
                  type="button"
                  className="desk-menu-item"
                  onClick={() => {
                    setDeskMenu(null);
                    setIconPositions({});
                    void kernel.vfs.writeFile(kernel.homePath('/home/.desktop.json'), new TextEncoder().encode('{}')).catch(() => undefined);
                  }}
                >
                  {tr(state.language, 'desk.arrange')}
                </button>
                <button
                  type="button"
                  className="desk-menu-item"
                  onClick={() => {
                    setDeskMenu(null);
                    shell.launch('settings');
                  }}
                >
                  {tr(state.language, 'desk.settings')}
                </button>
              </div>
            ) : null}
            {iconMenu ? (
              <div
                className="desk-menu"
                style={{ left: iconMenu.x, top: iconMenu.y }}
                onPointerDown={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  className="desk-menu-item"
                  onClick={() => {
                    const name = iconMenu.name;
                    setIconMenu(null);
                    void kernel.openPathAsShell(`/home/桌面/${name}`).catch(() => undefined);
                  }}
                >
                  {tr(state.language, 'desk.open')}
                </button>
                <button
                  type="button"
                  className="desk-menu-item"
                  onClick={() => {
                    const name = iconMenu.name;
                    setIconMenu(null);
                    void kernel.spawn('files', [kernel.homePath(`/home/桌面/${name}`)], 0).catch(() => undefined);
                  }}
                >
                  {tr(state.language, 'desk.reveal')}
                </button>
                <button
                  type="button"
                  className="desk-menu-item"
                  onClick={() => {
                    const name = iconMenu.name;
                    setIconMenu(null);
                    void (async () => {
                      const source = kernel.homePath(`/home/桌面/${name}`);
                      const trash = kernel.homePath('/home/.trash');
                      await kernel.vfs.mkdir(null, trash).catch(() => undefined);
                      const stored = `${Date.now()}-${name}`;
                      await kernel.vfs.rename(null, source, `${trash}/${stored}`);
                      let index: { stored: string; original: string; at: number }[] = [];
                      try {
                        index = JSON.parse(new TextDecoder().decode(await kernel.vfs.readFile(`${trash}/.index.json`)));
                        if (!Array.isArray(index)) index = [];
                      } catch {
                        index = [];
                      }
                      index.push({ stored, original: source, at: Date.now() });
                      await kernel.vfs.writeFile(`${trash}/.index.json`, new TextEncoder().encode(JSON.stringify(index)));
                    })().catch((err: unknown) => console.error('desktop trash failed', err));
                  }}
                >
                  {tr(state.language, 'desk.trash')}
                </button>
              </div>
            ) : null}

            {clipOpen ? (
              <div className="clipboard-panel">
                <div className="notify-center-head">
                  <span>{tr(state.language, 'clip.title')}</span>
                  <button
                    type="button"
                    className="notify-clear"
                    onClick={() => {
                      setClipHistory([]);
                      void kernel.vfs.writeFile('/home/.clipboard.json', new TextEncoder().encode('[]')).catch(() => undefined);
                    }}
                  >
                    {tr(state.language, 'notify.clear')}
                  </button>
                  <button type="button" className="notify-close" aria-label="close" onClick={() => setClipOpen(false)}>
                    ×
                  </button>
                </div>
                <div className="notify-list">
                  {clipHistory.length === 0 ? (
                    <div className="notify-empty">{tr(state.language, 'clip.empty')}</div>
                  ) : (
                    clipHistory.map((item) => (
                      <button
                        type="button"
                        key={`${item.at}-${item.text.slice(0, 8)}`}
                        className="notify-item"
                        onClick={() => {
                          void navigator.clipboard?.writeText(item.text).catch(() => undefined);
                        }}
                      >
                        <div className="clip-text">{item.text.replace(/\n/g, ' · ')}</div>
                        <div className="notify-time">
                          {new Date(item.at).toLocaleTimeString(state.language === 'en' ? 'en-US' : 'zh-CN', { hour12: false })}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            ) : null}
            {overviewOpen ? (
              <div className="overview-backdrop" onPointerDown={() => setOverviewOpen(false)}>
                <div className="overview" onPointerDown={(event) => event.stopPropagation()}>
                  {[1, 2, 3].map((desktop) => {
                    const wins = wmState.windows.filter((win) => win.desktop === desktop);
                    return (
                      <div key={desktop} className={`overview-column${desktop === wmState.activeDesktop ? ' is-active' : ''}`}>
                        <button
                          type="button"
                          className="overview-title"
                          onClick={() => {
                            shell.switchDesktop(desktop - wmState.activeDesktop);
                            setOverviewOpen(false);
                          }}
                        >
                          {tr(state.language, 'desktop.label').replace('{n}', String(desktop))}
                        </button>
                        <div className="overview-windows">
                          {wins.length === 0 ? <div className="overview-empty">{tr(state.language, 'overview.empty')}</div> : null}
                          {wins.map((win) => {
                            const manifest = manifests.get(win.appId);
                            return (
                              <button
                                type="button"
                                key={win.pid}
                                className="overview-window"
                                onClick={() => {
                                  shell.switchDesktop(desktop - wmState.activeDesktop);
                                  shell.wm.focus(win.pid);
                                  setOverviewOpen(false);
                                }}
                              >
                                {manifest ? localizedName({ name: manifest.name, nameEn: manifest.nameEn }) : win.title}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {state.launchpadOpen ? (
              <Launchpad
                apps={state.apps}
                icons={state.icons}
                language={state.language}
                onLaunch={(appId) => shell.launch(appId)}
                onClose={() => shell.openLaunchpad()}
              />
            ) : null}
            {state.spotlightOpen ? (
              <Spotlight
                kernel={kernel}
                shell={shell}
                apps={[...state.apps]}
                language={state.language}
                onClose={() => shell.openSpotlight()}
              />
            ) : null}
            {centerOpen ? (
              <div className="notify-center">
                <div className="notify-center-head">
                  <span>{tr(state.language, 'notify.center')}</span>
                  <button type="button" className="notify-clear" onClick={markAllRead} disabled={notes.length === 0}>
                    {tr(state.language, 'notify.readAll')}
                  </button>
                  <button
                    type="button"
                    className="notify-clear"
                    onClick={() => {
                      if (notes.length === 0) return;
                      setClearedNotes({ list: notes, until: Date.now() + 6000 });
                      setNotes([]);
                      persistNotes([]);
                    }}
                  >
                    {tr(state.language, 'notify.clear')}
                  </button>
                  <button type="button" className="notify-close" onClick={() => setCenterOpen(false)} aria-label="close">
                    ×
                  </button>
                </div>
                {clearedNotes && clearedNotes.list.length > 0 ? (
                  <div className="notify-undo">
                    <span>{tr(state.language, 'notify.cleared').replace('{n}', String(clearedNotes.list.length))}</span>
                    <button
                      type="button"
                      className="notify-undo-button"
                      onClick={() => {
                        setNotes(clearedNotes.list);
                        persistNotes(clearedNotes.list);
                        setClearedNotes(null);
                      }}
                    >
                      {tr(state.language, 'notify.undo')}
                    </button>
                  </div>
                ) : null}
                <div className="notify-list">
                  {notes.length === 0 ? (
                    <div className="notify-empty">{tr(state.language, 'notify.empty')}</div>
                  ) : (
                    [{ id: 'today', label: tr(state.language, 'notify.today') },
                      { id: 'yesterday', label: tr(state.language, 'notify.yesterday') },
                      { id: 'earlier', label: tr(state.language, 'notify.earlier') }].map((bucket) => {
                      const bucketNotes = notes.filter((note) => bucketOf(note.at) === bucket.id);
                      if (bucketNotes.length === 0) return null;
                      return (
                        <div key={bucket.id} className="notify-bucket">
                          <div className="notify-bucket-title">{bucket.label}</div>
                          {Array.from(new Set(bucketNotes.map((note) => note.appId))).map((appId) => {
                      const group = bucketNotes.filter((note) => note.appId === appId);
                      const app = state.apps.find((item) => item.id === appId);
                      const label = app
                        ? state.language === 'en' && app.nameEn
                          ? app.nameEn
                          : app.name
                        : appId === 'system'
                          ? tr(state.language, 'notify.system')
                          : appId;
                      const hue = [...appId].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360;
                      const collapsed = collapsedGroups[appId] === true && group.length > 1;
                      return (
                        <div key={appId} className="notify-group">
                          <div className="notify-group-row">
                            <button
                              type="button"
                              className="notify-group-head"
                              onClick={() =>
                                setCollapsedGroups((previous) => {
                                  const next = { ...previous, [appId]: !previous[appId] };
                                  persistCollapsed(next);
                                  return next;
                                })
                              }
                            >
                              <span className="notify-app-dot" style={{ background: `hsl(${hue} 62% 56%)` }} />
                              <span className="notify-group-name">{label}</span>
                              <span className="notify-group-count">{group.length}</span>
                              <span className="notify-group-caret">{collapsed ? '▸' : '▾'}</span>
                            </button>
                            <button
                              type="button"
                              className={`notify-group-mute${kernel.settings.mutedApps.includes(appId) ? ' is-muted' : ''}`}
                              title={
                                kernel.settings.mutedApps.includes(appId)
                                  ? tr(state.language, 'notify.unmute')
                                  : tr(state.language, 'notify.mute')
                              }
                              aria-pressed={kernel.settings.mutedApps.includes(appId)}
                              onClick={() => {
                                const muted = kernel.settings.mutedApps;
                                const next = muted.includes(appId)
                                  ? muted.filter((id) => id !== appId)
                                  : [...muted, appId];
                                kernel.updateSettings({ mutedApps: next });
                                void kernel.flushSettings();
                              }}
                            >
                              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                {kernel.settings.mutedApps.includes(appId) ? (
                                  <>
                                    <path d="M8 2.2a4 4 0 0 0-4 4v3.2L2.6 11.6h10.8L12 9.4V6.2a4 4 0 0 0-4-4Z" />
                                    <path d="M6.5 13.2a1.6 1.6 0 0 0 3 0" />
                                    <path d="m2.6 2.6 10.8 10.8" />
                                  </>
                                ) : (
                                  <>
                                    <path d="M8 2.2a4 4 0 0 0-4 4v3.2L2.6 11.6h10.8L12 9.4V6.2a4 4 0 0 0-4-4Z" />
                                    <path d="M6.5 13.2a1.6 1.6 0 0 0 3 0" />
                                  </>
                                )}
                              </svg>
                            </button>
                          </div>
                          {collapsed
                            ? null
                            : group.map((note) => (
                                <div key={note.id} className={`notify-row${readIds.includes(note.id) ? ' is-read' : ''}`}>
                                  <button
                                    type="button"
                                    className="notify-item"
                                    onClick={() => {
                                      markRead(note.id);
                                      if (app) shell.launch(app.id);
                                      setCenterOpen(false);
                                    }}
                                  >
                                    <div className="notify-item-title">{note.title}</div>
                                    {note.body ? <div className="notify-body">{note.body}</div> : null}
                                    <div className="notify-time">
                                      {(() => {
                                        const minutes = Math.round((Date.now() - note.at) / 60_000);
                                        if (minutes < 1) return tr(state.language, 'notify.justNow');
                                        if (minutes < 60) {
                                          return tr(state.language, 'notify.minutesAgo').replace('{n}', String(minutes));
                                        }
                                        return new Date(note.at).toLocaleTimeString(
                                          state.language === 'en' ? 'en-US' : 'zh-CN',
                                          { hour12: false },
                                        );
                                      })()}
                                    </div>
                                  </button>
                                  <button
                                    type="button"
                                    className="notify-snooze"
                                    aria-label="snooze"
                                    title={tr(state.language, 'notify.snooze')}
                                    onClick={() => {
                                      void (async () => {
                                        const list = await readSnoozed(kernel);
                                        await writeSnoozed(kernel, [
                                          ...list,
                                          { id: note.id, title: note.title, body: note.body, at: Date.now() + 5 * 60_000 },
                                        ]);
                                        setNotes((previous) => {
                                          const next = previous.filter((item) => item.id !== note.id);
                                          persistNotes(next);
                                          return next;
                                        });
                                        setToasts((previous) => previous.filter((item) => item.id !== note.id));
                                      })();
                                    }}
                                  >
                                    ⏰
                                  </button>
                                  <button
                                    type="button"
                                    className="notify-dismiss"
                                    aria-label="dismiss"
                                    onClick={() => {
                                      setNotes((previous) => {
                                        const next = previous.filter((item) => item.id !== note.id);
                                        persistNotes(next);
                                        return next;
                                      });
                                      setToasts((previous) => previous.filter((item) => item.id !== note.id));
                                    }}
                                  >
                                    ×
                                  </button>
                                </div>
                              ))}
                        </div>
                      );
                          })}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : null}
            {switcher.open ? (
          <div className="switcher">
            {switcher.pids.map((pid, index) => {
              const win = shell.wm.getState().windows.find((item) => item.pid === pid);
              if (!win) return null;
              const manifest = state.apps.find((app) => app.id === win.appId);
              const label =
                state.language === 'en' && manifest?.nameEn ? manifest.nameEn : (manifest?.name ?? win.appId);
              return (
                <div
                  key={pid}
                  className={`switcher-item${index === switcher.index ? ' is-active' : ''}`}
                  onMouseEnter={() => setSwitcher((previous) => (previous.open ? { ...previous, index } : previous))}
                  onClick={() => closeSwitcher()}
                >
                  <span className="switcher-icon">{label.slice(0, 1)}</span>
                  <span className="switcher-name">{label}</span>
                  <span className="switcher-title">{win.title}</span>
                </div>
              );
            })}
          </div>
        ) : null}
        <Dock kernel={kernel} shell={shell} apps={dockApps} icons={state.icons} running={running} language={state.language} />

            <Menubar
              kernel={kernel}
              bus={kernel.bus}
              shell={shell}
              language={state.language}
              appName={appName ?? tr(state.language, 'app.desktop')}
              unread={notes.filter((note) => !readIds.includes(note.id)).length}
              desktop={wmState.activeDesktop}
              onSwitchDesktop={() => shell.switchDesktop(1)}
              onOverview={() => setOverviewOpen((value) => !value)}
              clipboardCount={clipHistory.length}
              dnd={state.dnd}
              onToggleDnd={() => {
                kernel.updateSettings({ dnd: !kernel.settings.dnd });
                void kernel.flushSettings();
              }}
              onOpenClipboard={() => setClipOpen((value) => !value)}
              onSearch={() => shell.openSpotlight()}
              onOpenNotifications={() => {
                setUnread(0);
                setCenterOpen((value) => !value);
              }}
              inspectorVisible={state.inspectorVisible}
              fullscreen={state.fullscreen}
            />

            {wmState.dragging ? <div id="dragging-mask" /> : null}

            {state.prompt ? (
              <div id="overlays" className="overlay-backdrop">
                <MessageBox options={state.prompt.options} onResult={(index) => shell.answerPrompt(index)} />
              </div>
            ) : null}

            {state.locked && state.phase === 'ready' ? (
              <LockScreen
                shell={shell}
                wallpaper={state.wallpaper}
                pin={state.pin}
                language={state.language}
                users={state.users}
                currentUser={kernel.settings.user}
              />
            ) : null}

            {state.fullscreen && state.inspectorVisible ? (
              <aside id="inspector-overlay" className="inspector-panel">
                <Inspector kernel={kernel} wm={shell.wm} visible />
              </aside>
            ) : null}

            <Boot
              phase={state.phase}
              stepLabel={shell.stepLabel()}
              error={state.error}
              onRetry={() => location.reload()}
              onReinstall={() => void shell.requestReinstall()}
            />
          </div>
      </div>

      {!state.fullscreen && state.inspectorVisible ? (
        <aside id="inspector-side" className="inspector-panel">
          <Inspector kernel={kernel} wm={shell.wm} visible />
        </aside>
      ) : null}
    </>
  );
}
