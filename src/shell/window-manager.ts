import type { Bus } from '../shared/bus';
import type { DialogRequest, Manifest, Rect } from '../shared/protocol';

export type WinState = 'normal' | 'minimized' | 'maximized';
export type RestoreState = 'normal' | 'maximized';
export type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export type SnapZone = 'left' | 'right' | 'max' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface Win {
  pid: number;
  appId: string;
  title: string;
  /** Position and size in the normal state, titlebar included. */
  rect: Rect;
  state: WinState;
  restoreState: RestoreState;
  z: number;
  focusSeq: number;
  minWidth: number;
  minHeight: number;
  /** Virtual desktop the window lives on. */
  desktop: number;
  dialog: DialogRequest | null;
}

export interface WindowManagerState {
  /** Sorted by pid; the order never changes so React never moves the iframes. */
  windows: readonly Win[];
  activePid: number | null;
  dragging: boolean;
  /** Virtual desktop (1..DESKTOPS) currently shown. */
  activeDesktop: number;
}

export interface ScreenSize {
  width: number;
  height: number;
}

export interface SavedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowManagerHooks {
  /** The shell forwards this to `kernel.notifyFocus`. */
  notifyFocus(pid: number | null, previous: number | null): void;
  /** Persist the last rect of a window so the next one opens in place. */
  saveRect(appId: string, rect: SavedRect): void;
}

export const MENUBAR_HEIGHT = 28;
export const DOCK_HEIGHT = 72;
export const CASCADE_STEP = 24;
export const MIN_VISIBLE = 80;

/** Spec-ui 5.5: keep at least 80px of the window reachable. */
export function clampPosition(rect: Rect, screen: ScreenSize): Rect {
  const x = Math.min(Math.max(rect.x, MIN_VISIBLE - rect.width), screen.width - MIN_VISIBLE);
  const y = Math.min(Math.max(rect.y, MENUBAR_HEIGHT), screen.height - MENUBAR_HEIGHT);
  return { ...rect, x, y };
}

/** Spec-ui 5.6: resize from one edge while the opposite edge stays put. */
export function resizeRect(
  start: Rect,
  edge: ResizeEdge,
  dx: number,
  dy: number,
  minWidth: number,
  minHeight: number,
): Rect {
  let { x, y, width, height } = start;

  if (edge.includes('n')) {
    const bottom = start.y + start.height;
    height = Math.max(minHeight, start.height - dy);
    y = bottom - height;
    if (y < MENUBAR_HEIGHT) {
      y = MENUBAR_HEIGHT;
      height = bottom - y;
    }
  }
  if (edge.includes('s')) {
    height = Math.max(minHeight, start.height + dy);
  }
  if (edge.includes('w')) {
    const right = start.x + start.width;
    width = Math.max(minWidth, start.width - dx);
    x = right - width;
  }
  if (edge.includes('e')) {
    width = Math.max(minWidth, start.width + dx);
  }

  return { x, y, width, height };
}

export interface WindowManagerOptions {
  bus: Bus;
  screen: ScreenSize;
  hooks: WindowManagerHooks;
}

export class WindowManager {
  private readonly wins = new Map<number, Win>();
  private readonly listeners = new Set<() => void>();
  private screen: ScreenSize;
  private active: number | null = null;
  private zCounter = 100;
  private focusCounter = 0;
  private dragging = false;
  private current: WindowManagerState = { windows: [], activePid: null, dragging: false, activeDesktop: 1 };
  private desktop = 1;
  static readonly DESKTOPS = 3;

  constructor(private readonly options: WindowManagerOptions) {
    this.screen = options.screen;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): WindowManagerState {
    return this.current;
  }

  get(pid: number): Win | undefined {
    return this.wins.get(pid);
  }

  get activePid(): number | null {
    return this.active;
  }

  get size(): ScreenSize {
    return this.screen;
  }

  workspace(): Rect {
    return {
      x: 0,
      y: MENUBAR_HEIGHT,
      width: this.screen.width,
      height: this.screen.height - MENUBAR_HEIGHT - DOCK_HEIGHT,
    };
  }

  /** spec-ui 5.1: the rect the window actually occupies right now. */
  displayRect(pid: number): Rect | null {
    const win = this.wins.get(pid);
    if (!win || win.state === 'minimized') return null;
    if (win.state === 'maximized') return this.workspace();
    return win.rect;
  }

  /** spec-ui 5.1: top-left of the app's content area. */
  contentOrigin(pid: number): { x: number; y: number } {
    const rect = this.displayRect(pid);
    if (!rect) return { x: 0, y: 0 };
    return { x: rect.x, y: rect.y + MENUBAR_HEIGHT };
  }

  /** spec-ui 5.3. */
  createWindow(pid: number, manifest: Manifest, saved?: SavedRect | null): void {
    const minWidth = manifest.window.minWidth ?? 240;
    const minHeight = manifest.window.minHeight ?? 160;
    const workspace = this.workspace();

    const width = Math.min(Math.max(saved?.width ?? manifest.window.width, minWidth), workspace.width);
    const height = Math.min(Math.max(saved?.height ?? manifest.window.height, minHeight), workspace.height);
    let x = saved?.x ?? Math.round((this.screen.width - width) / 2);
    let y = saved?.y ?? Math.round(workspace.y + (workspace.height - height) / 2);

    for (let i = 0; i < 8; i += 1) {
      const collides = [...this.wins.values()].some(
        (win) => win.state !== 'minimized' && win.rect.x === x && win.rect.y === y,
      );
      if (!collides) break;
      x += CASCADE_STEP;
      y += CASCADE_STEP;
    }

    const rect = clampPosition({ x, y, width, height }, this.screen);
    const win: Win = {
      pid,
      appId: manifest.id,
      title: manifest.name,
      rect,
      state: 'normal',
      restoreState: 'normal',
      z: this.nextZ(),
      focusSeq: 0,
      minWidth,
      minHeight,
      desktop: this.desktop,
      dialog: null,
    };

    this.wins.set(pid, win);
    this.options.bus.emit('win.create', pid, { rect });
    this.focus(pid);
  }

  /** Switch virtual desktop, clearing focus because no window is visible. */
  switchDesktop(target: number): void {
    const next = ((target - 1 + WindowManager.DESKTOPS) % WindowManager.DESKTOPS) + 1;
    if (next === this.desktop) return;
    this.desktop = next;
    const previous = this.active;
    this.active = null;
    if (previous !== null) this.options.hooks.notifyFocus(null, previous);
    this.notify();
  }

  /** Move a window to another desktop and switch there. */
  moveToDesktop(pid: number, target: number): void {
    const win = this.wins.get(pid);
    if (!win) return;
    const next = ((target - 1 + WindowManager.DESKTOPS) % WindowManager.DESKTOPS) + 1;
    win.desktop = next;
    this.switchDesktop(next);
  }

  /** spec-ui 5.3: remember the rect, drop the window, hand focus to the next one. */
  destroyWindow(pid: number): void {
    const win = this.wins.get(pid);
    if (!win) return;
    this.wins.delete(pid);
    this.options.hooks.saveRect(win.appId, { ...win.rect });

    if (this.active === pid) {
      const next = this.topWindow(pid);
      if (next) {
        this.focus(next.pid);
      } else {
        this.active = null;
        this.options.hooks.notifyFocus(null, pid);
      }
    }
    this.notify();
  }

  setTitle(pid: number, title: string): void {
    const win = this.wins.get(pid);
    if (!win) return;
    win.title = title;
    this.notify();
  }

  /** spec-ui 5.4. */
  focus(pid: number): void {
    const win = this.wins.get(pid);
    if (!win) return;

    if (win.state === 'minimized') {
      win.state = win.restoreState;
      this.options.bus.emit('win.state', pid, { state: win.state });
    }

    win.z = this.nextZ();
    this.focusCounter += 1;
    win.focusSeq = this.focusCounter;

    const previous = this.active;
    if (previous !== pid) {
      this.active = pid;
      this.options.bus.emit('win.focus', pid, {});
      this.options.hooks.notifyFocus(pid, previous);
    }
    this.notify();
  }

  /** spec-ui 5.7: minimize and give focus to the next visible window. */
  minimize(pid: number): void {
    const win = this.wins.get(pid);
    if (!win || win.state === 'minimized') return;

    win.restoreState = win.state === 'maximized' ? 'maximized' : 'normal';
    win.state = 'minimized';
    this.options.bus.emit('win.state', pid, { state: 'minimized' });

    if (this.active === pid) {
      const next = this.topWindow(pid);
      if (next) {
        this.focus(next.pid);
      } else {
        this.active = null;
        this.options.hooks.notifyFocus(null, pid);
      }
    }
    this.notify();
  }

  /** spec-ui 5.7: green button and double-clicking the titlebar. */
  toggleMaximize(pid: number): void {
    const win = this.wins.get(pid);
    if (!win) return;
    if (win.state === 'maximized') {
      win.state = 'normal';
      win.restoreState = 'normal';
    } else {
      win.state = 'maximized';
      win.restoreState = 'maximized';
    }
    this.options.bus.emit('win.state', pid, { state: win.state });
    this.focus(pid);
  }

  /** Arrange every visible window in a grid (Window menu → Tile). */
  tile(): void {
    const workspace = this.workspace();
    const gap = 8;
    const wins = [...this.wins.values()].filter((win) => win.desktop === this.desktop);
    if (wins.length === 0) return;
    const columns = Math.max(1, Math.ceil(Math.sqrt(wins.length)));
    const rows = Math.ceil(wins.length / columns);
    const width = Math.max(160, Math.floor((workspace.width - gap * (columns + 1)) / columns));
    const height = Math.max(120, Math.floor((workspace.height - gap * (rows + 1)) / rows));
    wins.forEach((win, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      win.state = 'normal';
      win.rect = {
        x: gap + column * (width + gap),
        y: workspace.y + gap + row * (height + gap),
        width: Math.max(win.minWidth, width),
        height: Math.max(win.minHeight, height),
      };
      this.options.bus.emit('win.state', win.pid, { state: 'normal' });
      this.commitGeometry(win);
    });
    this.notify();
  }

  /** Stack windows with a diagonal offset (Window menu → Cascade). */
  cascade(): void {
    const workspace = this.workspace();
    const wins = [...this.wins.values()].filter((win) => win.desktop === this.desktop);
    if (wins.length === 0) return;
    const width = Math.max(320, Math.floor(workspace.width * 0.68));
    const height = Math.max(240, Math.floor(workspace.height * 0.68));
    wins.forEach((win, index) => {
      const offset = index * 28;
      win.state = 'normal';
      win.rect = {
        x: Math.min(workspace.width - 80, 24 + offset),
        y: workspace.y + Math.min(workspace.height - 60, 24 + offset),
        width: Math.max(win.minWidth, width),
        height: Math.max(win.minHeight, height),
      };
      this.options.bus.emit('win.state', win.pid, { state: 'normal' });
      this.commitGeometry(win);
    });
    this.notify();
  }

  /** Move during a drag; `commit` on pointerup emits `win.move` and saves. */
  move(pid: number, x: number, y: number, commit: boolean): void {
    const win = this.wins.get(pid);
    if (!win) return;
    win.rect = clampPosition({ ...win.rect, x, y }, this.screen);
    this.notify();
    if (commit) this.commitGeometry(win);
  }

  /** Resize; the caller computes the candidate rect with `resizeRect`. */
  resize(pid: number, rect: Rect, commit: boolean): void {
    const win = this.wins.get(pid);
    if (!win) return;
    win.rect = {
      ...rect,
      width: Math.max(win.minWidth, rect.width),
      height: Math.max(win.minHeight, rect.height),
    };
    this.notify();
    if (commit) this.commitGeometry(win);
  }

  /** Snap a window to the left/right half or to full screen (spec-ui: edge drag). */
  snap(pid: number, zone: SnapZone): void {
    const win = this.wins.get(pid);
    if (!win) return;
    const workspace = this.workspace();
    const gap = 8;
    if (zone === 'max') {
      win.state = 'maximized';
      win.restoreState = 'maximized';
    } else if (zone !== 'left' && zone !== 'right') {
      const halfWidth = Math.max(win.minWidth, Math.floor((workspace.width - gap * 3) / 2));
      const halfHeight = Math.max(win.minHeight, Math.floor((workspace.height - gap * 3) / 2));
      const right = zone === 'top-right' || zone === 'bottom-right';
      const bottom = zone === 'bottom-left' || zone === 'bottom-right';
      win.state = 'normal';
      win.restoreState = 'normal';
      win.rect = {
        x: right ? workspace.width - halfWidth - gap : gap,
        y: workspace.y + (bottom ? workspace.height - halfHeight - gap : gap),
        width: halfWidth,
        height: halfHeight,
      };
    } else {
      const half = Math.max(win.minWidth, Math.floor((workspace.width - gap * 3) / 2));
      const height = Math.max(win.minHeight, workspace.height - gap * 2);
      win.state = 'normal';
      win.restoreState = 'normal';
      win.rect = {
        x: zone === 'left' ? gap : workspace.width - half - gap,
        y: workspace.y + gap,
        width: half,
        height,
      };
    }
    this.options.bus.emit('win.state', pid, { state: win.state });
    this.commitGeometry(win);
    this.focus(pid);
  }

  setDragging(dragging: boolean): void {
    if (this.dragging === dragging) return;
    this.dragging = dragging;
    this.notify();
  }

  /** Renamed rects are saved on close, but a drag should survive a reload too. */
  private commitGeometry(win: Win): void {
    this.options.bus.emit('win.move', win.pid, { rect: { ...win.rect } });
    this.options.hooks.saveRect(win.appId, { ...win.rect });
  }

  setDialog(pid: number, dialog: DialogRequest | null): void {
    const win = this.wins.get(pid);
    if (!win) return;
    win.dialog = dialog;
    this.notify();
  }

  /** spec-ui 5.8: re-clamp every window after the screen changes. */
  setScreen(screen: ScreenSize): void {
    this.screen = screen;
    const workspace = this.workspace();
    for (const win of this.wins.values()) {
      win.rect = clampPosition(
        {
          ...win.rect,
          width: Math.min(Math.max(win.rect.width, win.minWidth), workspace.width),
          height: Math.min(Math.max(win.rect.height, win.minHeight), workspace.height),
        },
        screen,
      );
    }
    this.notify();
  }

  private topWindow(exclude: number | null): Win | null {
    let best: Win | null = null;
    for (const win of this.wins.values()) {
      if (win.pid === exclude || win.state === 'minimized') continue;
      if (!best || win.z > best.z) best = win;
    }
    return best;
  }

  private nextZ(): number {
    this.zCounter += 1;
    if (this.zCounter > 8000) {
      const sorted = [...this.wins.values()].sort((a, b) => a.z - b.z);
      sorted.forEach((win, index) => {
        win.z = 100 + index;
      });
      this.zCounter = 100 + sorted.length;
    }
    return this.zCounter;
  }

  /** Clicking the wallpaper clears the active window (spec-ui 5.4). */
  clearFocus(): void {
    const previous = this.active;
    if (previous === null) return;
    this.active = null;
    this.options.hooks.notifyFocus(null, previous);
    this.notify();
  }

  private notify(): void {
    this.current = {
      windows: [...this.wins.values()].sort((a, b) => a.pid - b.pid),
      activePid: this.active,
      dragging: this.dragging,
      activeDesktop: this.desktop,
    };
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (err) {
        console.error('window manager listener failed', err);
      }
    }
  }
}
