import type { Bus } from '../shared/bus';
import { SysError } from '../shared/errors';
import type { DialogRequest, DialogResult, Manifest, MessageOptions } from '../shared/protocol';
import type { Kernel } from '../kernel/kernel';
import type { WindowHost } from '../kernel/window-host';
import { accentColor } from '../shared/accent';
import { tr, type Language } from '../shared/i18n';
import { imageMime } from '../shared/image-utils';
import { focusFrame } from './frame-registry';
import { LOADER_HTML } from '../kernel/loader';
import { WindowManager, type SavedRect, type ScreenSize } from './window-manager';
import { runDueAutomations } from './automations';
import { fireDueTimers } from './timers';
import { fireDueReminders } from './reminder-scheduler';
import { fireDueAlarms } from './alarms';
import { cleanTrash } from './trash-cleaner';
import { fireSnoozed } from './snooze';

export type BootPhase = 'booting' | 'ready' | 'error';

type KeyboardLock = { lock?: () => Promise<void>; unlock?: () => void };
const keyboardLock = (): KeyboardLock | undefined =>
  (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;

export interface PromptRequest {
  options: MessageOptions;
  resolve: (index: number) => void;
}

export interface ShellState {
  phase: BootPhase;
  users: { name: string; pin: string | null }[];
  dnd: boolean;
  dndScheduled: boolean;
  step: string;
  error: string;
  apps: readonly Manifest[];
  icons: Readonly<Record<string, string>>;
  inspectorVisible: boolean;
  fullscreen: boolean;
  locked: boolean;
  spotlightOpen: boolean;
  launchpadOpen: boolean;
  language: Language;
  pin: string | null;
  wallpaper: string | null;
  prompt: PromptRequest | null;
}

const STEP_LABELS_EN: Record<string, string> = {
  devices: 'Initialising devices',
  'disk.open': 'Opening the disk',
  'fs.format': 'Formatting the disk',
  'fs.mount': 'Mounting the file system',
  'images.install': 'Installing apps',
  'settings.load': 'Reading settings',
  'shell.start': 'Starting the desktop',
};

const STEP_LABELS: Record<string, string> = {
  devices: '正在初始化设备',
  'disk.open': '正在打开磁盘',
  'fs.format': '正在格式化磁盘',
  'fs.mount': '正在挂载文件系统',
  'images.install': '正在安装应用',
  'settings.load': '正在读取设置',
  'shell.start': '正在启动桌面',
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The trusted shell: it owns the window manager, the boot screen state, the
 * dialogs and the inspector toggle, and it is the WindowHost the kernel talks to.
 */
export class Shell implements WindowHost {
  readonly wm: WindowManager;
  readonly bus: Bus;

  private readonly listeners = new Set<() => void>();
  private readonly saved = new Map<string, SavedRect>();
  private readonly dialogResolvers = new Map<number, (result: DialogResult) => void>();
  private readonly consoleFrames = new Map<number, HTMLIFrameElement>();
  private readonly prompts: PromptRequest[] = [];
  private screenEl: HTMLElement | null = null;
  private inspectorBeforeFullscreen = true;
  private state: ShellState = {
    phase: 'booting',
    step: '',
    error: '',
    apps: [],
    icons: {},
    inspectorVisible: true,
    fullscreen: false,
    locked: true,
    spotlightOpen: false,
    launchpadOpen: false,
    users: [],
    dnd: false,
    dndScheduled: false,
    language: 'zh',
    pin: null,
    wallpaper: null,
    prompt: null,
  };

  private wallpaperUrl: string | null = null;

  constructor(private readonly kernel: Kernel) {
    this.bus = kernel.bus;
    this.wm = new WindowManager({
      bus: kernel.bus,
      screen: { width: 1280, height: 800 },
      hooks: {
        notifyFocus: (pid, previous) => kernel.notifyFocus(pid, previous),
        saveRect: (appId, rect) => {
          this.saved.set(appId, rect);
          kernel.updateSettings({ windows: Object.fromEntries(this.saved) });
        },
      },
    });
    kernel.bus.subscribe((event) => {
      if (event.type === 'boot.step') {
        const step = (event.data as { step?: string } | undefined)?.step ?? '';
        this.patch({ step });
      } else if (event.type === 'settings.change') {
        // Re-render so the Dock and other settings-driven UI follow an app's change.
        this.applyTheme();
        this.applyAccent();
        this.patch({ pin: this.kernel.settings.pin, language: this.kernel.settings.language });
        this.refreshDnd();
        this.applyLanguage();
        void this.applyWallpaper();
        this.patch({});
      } else if (event.type === 'system.lock') {
        this.patch({ locked: true });
      } else if (event.type === 'system.reload') {
        window.location.reload();
      } else if (event.type === 'images.change') {
        const id = (event.data as { id?: string } | undefined)?.id;
        if (id && !this.kernel.settings.dock.includes(id) && this.kernel.settings.dock.length < 24) {
          this.kernel.updateSettings({ dock: [...this.kernel.settings.dock, id] });
          void this.kernel.flushSettings();
        }
        void this.refreshApps();
      }
    });
    try {
      const query = window.matchMedia('(prefers-color-scheme: dark)');
      query.addEventListener('change', () => {
        if (this.kernel?.settings.theme !== 'system') return;
        this.applyTheme();
        this.kernel.broadcastTheme();
      });
    } catch {
      // matchMedia is optional.
    }
    document.addEventListener('fullscreenchange', () => {
      const fullscreen = document.fullscreenElement !== null;
      if (fullscreen) {
        // The overlay starts hidden and can be reopened from the menubar
        // (spec-ui 6); the non-fullscreen preference is restored on exit.
        this.inspectorBeforeFullscreen = this.state.inspectorVisible;
        this.patch({ fullscreen, inspectorVisible: false });
      } else {
        this.patch({ fullscreen, inspectorVisible: this.inspectorBeforeFullscreen });
      }
    });
  }

  /** Paint the shell with the saved theme (the CSS lives under html[data-theme]). */
  applyTheme = (): void => {
    document.documentElement.dataset['theme'] = this.kernel.effectiveTheme();
  };

  setTheme(theme: 'light' | 'dark' | 'system'): void {
    this.kernel.updateSettings({ theme });
    this.applyTheme();
    void this.kernel.flushSettings();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): ShellState => this.state;

  private patch(partial: Partial<ShellState>): void {
    this.state = { ...this.state, ...partial };
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (err) {
        console.error('shell listener failed', err);
      }
    }
  }

  /** Attach the element that goes fullscreen and is the origin of all coordinates. */
  /** Last user activity, used by the idle auto-lock. */
  private lastActivity = Date.now();

  attachScreen(el: HTMLElement | null): void {
    this.screenEl = el;
    if (el === null) return;
    const touch = (): void => {
      this.lastActivity = Date.now();
    };
    window.addEventListener('pointerdown', touch, true);
    window.addEventListener('keydown', touch, true);
    window.addEventListener('wheel', touch, { capture: true, passive: true });
  }

  setScreen(screen: ScreenSize): void {
    this.wm.setScreen(screen);
    this.kernel.setScreenSize(screen.width, screen.height);
  }

  windowCount(): number {
    return this.wm.getState().windows.length;
  }

  /** Re-read installed images and their icons (called after an app is installed). */
  /** Drop dock pins for apps that are no longer installed. */
  private async pruneDock(apps: { id: string }[]): Promise<void> {
    const ids = new Set(apps.map((app) => app.id));
    const dock = this.kernel.settings.dock;
    const next = dock.filter((id) => ids.has(id));
    if (next.length === dock.length) return;
    this.kernel.updateSettings({ dock: next });
    await this.kernel.flushSettings().catch(() => undefined);
  }

  private async refreshApps(): Promise<void> {
    try {
      const apps = await this.kernel.images.list();
      const icons: Record<string, string> = {};
      for (const app of apps) {
        try {
          icons[app.id] = await this.kernel.images.icon(app.id);
        } catch {
          // A missing icon must not block the Dock.
        }
      }
      this.patch({ apps, icons });
      await this.pruneDock(apps);
    } catch (err) {
      console.error('failed to refresh apps', err);
    }
  }

  async boot(): Promise<void> {
    const started = performance.now();
    try {
      await this.kernel.boot(this);
      const apps = await this.kernel.images.list();
      const icons: Record<string, string> = {};
      for (const app of apps) {
        try {
          icons[app.id] = await this.kernel.images.icon(app.id);
        } catch {
          // A missing icon must not block the desktop.
        }
      }
      this.patch({ apps, icons });
      await this.pruneDock(apps);

      const settings = this.kernel.settings;
      for (const [appId, rect] of Object.entries(settings.windows)) this.saved.set(appId, rect);
      this.patch({ inspectorVisible: settings.inspectorVisible, pin: settings.pin, language: settings.language });
      this.applyTheme();
      this.applyAccent();
      this.applyLanguage();
      void this.applyWallpaper();

      const remaining = 600 - (performance.now() - started);
      if (remaining > 0) await sleep(remaining);
      await this.loadUserProfiles();
      await this.restoreSession();
      this.trackSession();
      this.refreshDnd();
      void cleanTrash(this.kernel, this.kernel.settings.trashRetentionDays).catch(() => undefined);
      window.setInterval(() => this.refreshDnd(), 30_000);
      window.setInterval(() => {
        void runDueAutomations(this.kernel).catch(() => undefined);
      }, 30_000);
      window.setInterval(() => {
        void fireDueTimers(this.kernel).catch(() => undefined);
      }, 1000);
      window.setInterval(() => {
        void fireDueReminders(this.kernel).catch(() => undefined);
      }, 5000);
      window.setInterval(() => {
        void fireDueAlarms(this.kernel).catch(() => undefined);
      }, 20_000);
      window.setInterval(() => {
        void fireSnoozed(this.kernel).catch(() => undefined);
      }, 5_000);
      window.setInterval(() => {
        void cleanTrash(this.kernel, this.kernel.settings.trashRetentionDays).catch(() => undefined);
      }, 6 * 60 * 60 * 1000);
      window.setInterval(() => {
        const minutes = this.kernel.settings.lockAfterMinutes;
        if (minutes <= 0 || this.state.locked) return;
        if (Date.now() - this.lastActivity >= minutes * 60_000) this.patch({ locked: true });
      }, 10_000);
      this.patch({ phase: 'ready' });
      for (const appId of this.kernel.settings.startup) {
        if (this.state.apps.some((app) => app.id === appId)) {
          void this.kernel.spawn(appId, [], 0).catch(() => undefined);
        }
      }
    } catch (err) {
      console.error('boot failed', err);
      this.patch({ phase: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** Show the login screen and drop window focus. */
  lock(): void {
    this.wm.clearFocus();
    this.patch({ locked: true });
  }

  unlock(): void {
    this.patch({ locked: false });
  }

  /** Reflect the UI language on <html> so CSS and apps can follow it. */
  applyLanguage(): void {
    const language = this.kernel.settings.language;
    document.documentElement.lang = language;
    document.documentElement.dataset['lang'] = language;
  }

  /** Reflect the accent colour in a CSS variable every style can read. */
  applyAccent(): void {
    document.documentElement.style.setProperty('--accent', accentColor(this.kernel.settings.accent));
  }

  /** Load the wallpaper named in the settings (a VFS path) into #wallpaper. */
  private async applyWallpaper(): Promise<void> {
    const element = document.getElementById('wallpaper');
    if (!element) return;
    const target = this.kernel.settings.wallpaper;
    if (!target) {
      if (this.wallpaperUrl) {
        URL.revokeObjectURL(this.wallpaperUrl);
        this.wallpaperUrl = null;
      }
      element.style.backgroundImage = '';
      element.style.backgroundSize = '';
      element.style.backgroundPosition = '';
      this.patch({ wallpaper: null });
      return;
    }
    try {
      const bytes = await this.kernel.vfs.readFile(this.kernel.homePath(target));
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const url = URL.createObjectURL(new Blob([buffer], { type: imageMime(target) }));
      if (this.wallpaperUrl) URL.revokeObjectURL(this.wallpaperUrl);
      this.wallpaperUrl = url;
      element.style.backgroundImage = `url("${url}")`;
      element.style.backgroundSize = 'cover';
      element.style.backgroundPosition = 'center';
      this.patch({ wallpaper: url });
    } catch {
      element.style.backgroundImage = '';
      element.style.backgroundSize = '';
      element.style.backgroundPosition = '';
      this.patch({ wallpaper: null });
    }
  }

  launch(appId: string): void {
    // Dock clicks bring an existing window forward (and restore it) like a real desktop.
    const existing = this.wm
      .getState()
      .windows.filter((win) => win.appId === appId)
      .sort((a, b) => b.z - a.z)[0];
    if (existing) {
      this.wm.focus(existing.pid);
      return;
    }
    void this.kernel.spawn(appId, [], 0).catch((err) => {
      console.error('spawn failed', err);
      const language = this.kernel.settings.language;
      if (err instanceof SysError && err.code === 'ENOMEM') {
        this.kernel.notify(0, tr(language, 'shell.memFull'), tr(language, 'shell.memFullBody').replace('{app}', appId));
      } else if (err instanceof SysError) {
        this.kernel.notify(0, tr(language, 'shell.spawnFailed'), `${appId}: ${err.code}`);
      }
    });
  }

  // ---- WindowHost -------------------------------------------------------

  createConsole(pid: number): void {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.style.cssText = 'position:fixed;left:-9999px;top:0;width:0;height:0;border:0';
    frame.srcdoc = LOADER_HTML;
    frame.addEventListener('load', () => {
      if (frame.contentWindow) this.kernel.containerLoaded(pid, frame.contentWindow);
    });
    document.body.appendChild(frame);
    this.consoleFrames.set(pid, frame);
  }

  createWindow(pid: number, manifest: Manifest): void {
    this.wm.createWindow(pid, manifest, this.saved.get(manifest.id) ?? null);
  }

  destroyWindow(pid: number): void {
    this.dialogResolvers.delete(pid);
    const frame = this.consoleFrames.get(pid);
    if (frame) {
      frame.remove();
      this.consoleFrames.delete(pid);
    }
    this.wm.destroyWindow(pid);
  }

  setTitle(pid: number, title: string): void {
    this.wm.setTitle(pid, title);
  }

  focusWindow(pid: number): void {
    this.wm.focus(pid);
    const win = this.wm.get(pid);
    // A dialog owns the keyboard while it is open; otherwise the app gets it.
    if (win && win.dialog === null) focusFrame(pid);
  }

  contentOrigin(pid: number): { x: number; y: number } {
    return this.wm.contentOrigin(pid);
  }

  showDialog(pid: number, request: DialogRequest): Promise<DialogResult> {
    const win = this.wm.get(pid);
    if (!win) return Promise.reject(new SysError('EIO', 'window is gone'));
    return new Promise<DialogResult>((resolve) => {
      this.dialogResolvers.set(pid, resolve);
      this.wm.setDialog(pid, request);
    });
  }

  finishDialog(pid: number, result: DialogResult): void {
    const resolve = this.dialogResolvers.get(pid);
    if (!resolve) return;
    this.dialogResolvers.delete(pid);
    this.wm.setDialog(pid, null);
    resolve(result);
  }

  showCrash(appName: string, message: string): void {
    void this.prompt({
      title: `“${appName}”意外退出`,
      message,
      buttons: ['好'],
      kind: 'error',
    });
  }

  tileWindows(): void {
    this.wm.tile();
  }

  cascadeWindows(): void {
    this.wm.cascade();
  }

  toggleDesktopIcons(): void {
    this.kernel.bus.emit('desktop.toggleIcons', 0, {});
  }

  toggleInspector(): void {
    const inspectorVisible = !this.state.inspectorVisible;
    this.patch({ inspectorVisible });
    this.kernel.updateSettings({ inspectorVisible });
  }

  closeActive(): void {
    const pid = this.wm.getState().activePid;
    if (pid !== null) this.kernel.requestClose(pid);
  }

  minimizeActive(): void {
    const pid = this.wm.getState().activePid;
    if (pid !== null) this.wm.minimize(pid);
  }

  moveActiveToDesktop(delta: number): void {
    const pid = this.wm.getState().activePid;
    if (pid === null) return;
    this.wm.moveToDesktop(pid, this.wm.getState().activeDesktop + delta);
  }

  switchDesktop(delta: number): void {
    this.wm.switchDesktop(this.wm.getState().activeDesktop + delta);
  }

  tileActive(zone: 'left' | 'right' | 'max'): void {
    const pid = this.wm.getState().activePid;
    if (pid !== null) this.wm.snap(pid, zone);
  }

  /** Lock-screen user switching: save this profile and boot another one. */
  /** Reopen the apps that were running when the page last went away. */
  private async restoreSession(): Promise<void> {
    for (const appId of this.kernel.settings.sessionApps) {
      try {
        const apps = await this.kernel.images.list();
        if (!apps.some((app) => app.id === appId)) continue;
        if (this.kernel.procs.list().some((proc) => proc.appId === appId)) continue;
        await this.kernel.spawn(appId, [], 0);
      } catch {
        // Ignore apps that fail to start.
      }
    }
  }

  /** Persist the set of open apps so the next boot can restore them. */
  private trackSession(): void {
    let last = '';
    const update = (): void => {
      const ids = [...new Set(this.wm.getState().windows.map((win) => win.appId))].slice(0, 8);
      const key = ids.join(',');
      if (key === last) return;
      last = key;
      this.kernel.updateSettings({ sessionApps: ids });
      void this.kernel.flushSettings().catch(() => undefined);
    };
    this.wm.subscribe(update);
    update();
  }

  /** Combine the manual toggle with the optional quiet-hours window. */
  refreshDnd(): void {
    const settings = this.kernel.settings;
    let scheduled = false;
    if (settings.dndFrom !== null && settings.dndTo !== null) {
      const now = new Date();
      const minutes = now.getHours() * 60 + now.getMinutes();
      const [fromH = 0, fromM = 0] = settings.dndFrom.split(':').map(Number);
      const [toH = 0, toM = 0] = settings.dndTo.split(':').map(Number);
      const from = fromH * 60 + fromM;
      const to = toH * 60 + toM;
      scheduled = from <= to ? minutes >= from && minutes < to : minutes >= from || minutes < to;
    }
    this.patch({ dnd: settings.dnd || scheduled, dndScheduled: scheduled });
  }

  async switchUser(name: string): Promise<void> {
    try {
      await this.kernel.switchProfile(name);
    } catch (err) {
      console.error('switchUser failed', err);
    }
  }

  /** Read every saved profile so the lock screen can list users and their PINs. */
  async loadUserProfiles(): Promise<void> {
    const users: { name: string; pin: string | null }[] = [];
    const names = this.kernel.settings.users;
    for (const name of names) {
      if (name === this.kernel.settings.user) {
        users.push({ name, pin: this.kernel.settings.pin });
        continue;
      }
      try {
        const raw = await this.kernel.vfs.readFile(`/system/users/${name}.json`);
        const parsed = JSON.parse(new TextDecoder().decode(raw)) as { pin?: string | null };
        users.push({ name, pin: typeof parsed.pin === 'string' ? parsed.pin : null });
      } catch {
        users.push({ name, pin: null });
      }
    }
    this.patch({ users, pin: this.kernel.settings.pin });
  }

  openSpotlight(): void {
    this.patch({ spotlightOpen: !this.state.spotlightOpen });
  }

  openLaunchpad(): void {
    this.patch({ launchpadOpen: !this.state.launchpadOpen });
  }

  async toggleFullscreen(): Promise<void> {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      keyboardLock()?.unlock?.();
      return;
    }
    const el = this.screenEl;
    if (!el) return;
    try {
      await el.requestFullscreen();
      await keyboardLock()?.lock?.();
    } catch (err) {
      console.warn('fullscreen failed', err);
    }
  }

  /** System prompts queue up and are shown one at a time (spec-ui 7.4). */
  prompt(options: MessageOptions): Promise<number> {
    return new Promise<number>((resolve) => {
      this.prompts.push({ options, resolve });
      this.showNextPrompt();
    });
  }

  answerPrompt(index: number): void {
    const current = this.state.prompt;
    if (!current) return;
    this.prompts.shift();
    this.patch({ prompt: this.prompts[0] ?? null });
    current.resolve(index);
  }

  private showNextPrompt(): void {
    if (this.state.prompt) return;
    const next = this.prompts[0];
    if (next) this.patch({ prompt: next });
  }

  /** Wipe the disk and reload; the boot screen offers this when boot fails. */
  async requestReinstall(): Promise<void> {
    const answer = await this.prompt({
      title: '重装系统',
      message: '这会清除虚拟磁盘上的所有文件，无法恢复。',
      buttons: ['取消', '重装系统'],
      kind: 'warning',
    });
    if (answer !== 1) return;
    try {
      await this.kernel.wipe();
    } finally {
      location.reload();
    }
  }

  showAbout(): void {
    const language = this.state.language;
    void this.prompt({
      title: 'JS Anything',
      message: `${tr(language, 'about.version')}\n${tr(language, 'about.message')}`,
      buttons: [tr(language, 'about.ok')],
    });
  }

  stepLabel(): string {
    const english = STEP_LABELS_EN[this.state.step];
    if (this.state.language === 'en') return english ?? tr('en', 'boot.starting');
    return STEP_LABELS[this.state.step] ?? tr('zh', 'boot.starting');
  }
}
