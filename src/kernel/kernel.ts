import { EventBus, type Bus } from '../shared/bus';

const summarize = (data: unknown): string => {
  if (data === undefined) return '';
  try {
    const text = JSON.stringify(data);
    return text.length > 120 ? `${text.slice(0, 117)}…` : text;
  } catch {
    return String(data);
  }
};
import { SysError } from '../shared/errors';
import { extname, normalize } from '../shared/path';
import { isAccentName } from '../shared/accent';
import { isLanguage } from '../shared/i18n';
import { isAllowedUrl, type NetRequest } from '../shared/net';
import type {
  AppEventName,
  BootMessage,
  Image,
  KeyReport,
  Manifest,
  PointerReport,
  ToContainer,
  ToKernel,
} from '../shared/protocol';
import { Clock } from '../devices/clock';
import { IndexedDbDisk, type BlockDevice } from '../devices/disk';
import { GLOBAL_SHORTCUTS, InputDevice } from '../devices/input';
import { AudioDevice } from '../devices/audio';
import { CachedDisk, type BlockCache } from '../fs/block-cache';
import { JsFs } from '../fs/jsfs';
import {
  restoreImage,
  DiskImageSource,
  StaticImageSource,
  installImages,
  installStoreCatalog,
  validateManifest,
  type ImageSource,
} from './images';
import { TtyTable } from './tty';
import { Scheduler } from './scheduler';
import { MemoryManager } from './memory';
import { DisplayCompositor } from './display-list';
import { LOADER_HTML } from './loader';
import { Processes, type Process } from './process';
import { computeGrants, requirePath } from './permissions';
import { createSyscalls, summarizeArgs, type SyscallHandler } from './syscalls';
import { DEFAULT_SETTINGS, parseSettings, serializeSettings, type Settings } from './settings';
import { VfsImpl, type Vfs } from './vfs';
import type { WindowHost } from './window-host';

export type { WindowHost };

const START_TIMEOUT_MS = 10_000;
const SETTINGS_DELAY_MS = 1000;

export interface KernelOptions {
  images?: ImageSource;
  bus?: Bus;
  /** A block device, or 'auto' to use IndexedDB when it exists, or null for none. */
  disk?: BlockDevice | 'auto' | null;
}

/**
 * The kernel owns the process table, the syscall dispatch, the devices and the
 * filesystem, and talks to the shell through WindowHost.
 */
export class Kernel {
  readonly bus: Bus;

  /** Ring buffer of recent bus events, exposed to the optional log viewer. */
  readonly logs: { at: number; type: string; pid: number; data: string }[] = [];
  private persistingLogs = false;
  private logTimer: ReturnType<typeof setTimeout> | null = null;
  readonly procs = new Processes();
  readonly ttys = new TtyTable();
  readonly scheduler = new Scheduler();
  readonly memory = new MemoryManager();
  readonly display = new DisplayCompositor();
  readonly ttyOwners = new Map<number, number>();
  /** Console program allowed to use a terminal's tty. */
  readonly ttyClients = new Map<number, number>();
  /** Syscalls that arrive during import (before `ready`) are replayed in order. */
  private readonly pendingCalls = new Map<number, Extract<ToKernel, { type: 'syscall' }>[]>();
  readonly input: InputDevice;
  readonly clock: Clock;

  slow = { enabled: false, delayMs: 300 };

  private hostImpl: WindowHost | null = null;
  private readonly syscalls: Map<string, SyscallHandler>;
  private readonly imagesByPid = new Map<number, Image>();
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly attached = new Set<number>();
  private nextPid = 1;

  private readonly diskOption: BlockDevice | 'auto' | null;
  private device: BlockDevice | null = null;
  private readonly explicitImages: boolean;
  private imageSource: ImageSource;
  private cacheImpl: BlockCache | null = null;
  private fsImpl: JsFs | null = null;
  private vfsImpl: Vfs | null = null;
  private netSeq = 0;
  private readonly netAborts = new Map<number, AbortController>();
  readonly audio = new AudioDevice();
  /** Observable device counters for the inspector. */
  readonly netStats = { requests: 0, blocked: 0, errors: 0, bytes: 0, lastStatus: 0, lastUrl: '' };
  readonly audioStats = { tones: 0, stops: 0, gain: 0.8, recent: [] as number[] };
  /** Security view: per-process denied operations (EACCES). */
  readonly denials = new Map<number, { count: number; lastCall: string; at: number }>();
  /** Desktop pixel size, reported by the shell on resize. */
  readonly screenSize = { width: 0, height: 0 };
  readonly bootedAt = Date.now();

  setScreenSize(width: number, height: number): void {
    this.screenSize.width = Math.round(width);
    this.screenSize.height = Math.round(height);
  }

  /** Recent net requests for the inspector (newest last). */
  readonly netLog: { at: number; appId: string; url: string; status: number; bytes: number; error: string }[] = [];

  private logNet(entry: { appId: string; url: string; status: number; bytes: number; error: string }): void {
    this.netLog.push({ at: Date.now(), ...entry });
    if (this.netLog.length > 60) this.netLog.splice(0, this.netLog.length - 60);
  }
  private settingsValue: Settings = { ...DEFAULT_SETTINGS, windows: {} };
  private settingsTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: KernelOptions = {}) {
    this.bus = options.bus ?? new EventBus();
    this.bus.subscribe((event) => {
      if (this.persistingLogs) return;
      if (/^(cache|disk)\./.test(event.type)) return;
      this.logs.push({ at: Date.now(), type: event.type, pid: event.pid, data: summarize(event.data) });
      if (this.logs.length > 500) this.logs.splice(0, this.logs.length - 500);
      this.scheduleLogPersist();
    });
    this.explicitImages = options.images !== undefined;
    this.imageSource = options.images ?? new StaticImageSource();
    this.diskOption = options.disk === undefined ? 'auto' : options.disk;

    this.input = new InputDevice(this.bus, {
      contentOrigin: (pid) => this.host.contentOrigin(pid),
      focusWindow: (pid) => this.host.focusWindow(pid),
      toggleInspector: () => this.host.toggleInspector(),
      toggleFullscreen: () => this.host.toggleFullscreen(),
      openSpotlight: () => this.host.openSpotlight(),
      tileActive: (zone) => this.host.tileActive(zone),
      switchDesktop: (delta) => this.host.switchDesktop(delta),
      moveActiveToDesktop: (delta) => this.host.moveActiveToDesktop(delta),
      closeActive: () => this.host.closeActive(),
      minimizeActive: () => this.host.minimizeActive(),
    });

    this.clock = new Clock(this.bus, () => {
      void this.flush();
    });

    this.syscalls = createSyscalls(this);
  }

  get host(): WindowHost {
    if (!this.hostImpl) throw new Error('kernel.boot() has not run yet');
    return this.hostImpl;
  }

  get images(): ImageSource {
    return this.imageSource;
  }

  get cache(): BlockCache {
    if (!this.cacheImpl) throw new Error('the kernel has no disk');
    return this.cacheImpl;
  }

  get fs(): JsFs {
    if (!this.fsImpl) throw new Error('the kernel has no filesystem');
    return this.fsImpl;
  }

  get vfs(): Vfs {
    if (!this.vfsImpl) throw new Error('the kernel has no filesystem');
    return this.vfsImpl;
  }

  get settings(): Settings {
    return this.settingsValue;
  }

  /** The theme actually painted: `system` follows the OS preference. */
  effectiveTheme(): 'light' | 'dark' {
    const theme = this.settingsValue.theme;
    if (theme !== 'system') return theme;
    try {
      if (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    } catch {
      // Without matchMedia the light theme is the safe fallback.
    }
    return 'light';
  }

  /** Tell every running container which theme to paint. */
  broadcastTheme(): void {
    const theme = this.effectiveTheme();
    const accent = this.settingsValue.accent;
    const language = this.settingsValue.language;
    for (const proc of this.procs.list()) {
      if (proc.state === 'running') this.sendEvent(proc, 'theme.change', { theme, accent, language });
    }
  }

  /** The subset of settings an app may read (spec extension: sys.settings). */
  getAppSettings(): Settings {
    return {
      version: 1,
      dock: [...this.settingsValue.dock],
      windows: {},
      inspectorVisible: this.settingsValue.inspectorVisible,
      defaultApps: { ...this.settingsValue.defaultApps },
      theme: this.settingsValue.theme,
      wallpaper: this.settingsValue.wallpaper,
      accent: this.settingsValue.accent,
      pin: this.settingsValue.pin,
      language: this.settingsValue.language,
      user: this.settingsValue.user,
      users: [...this.settingsValue.users],
      startup: [...this.settingsValue.startup],
      dnd: this.settingsValue.dnd,
      dndFrom: this.settingsValue.dndFrom,
      dndTo: this.settingsValue.dndTo,
      lockAfterMinutes: this.settingsValue.lockAfterMinutes,
      trashRetentionDays: this.settingsValue.trashRetentionDays,
      sessionApps: this.settingsValue.sessionApps,
      mutedApps: this.settingsValue.mutedApps,
      disabledApps: [...this.settingsValue.disabledApps],
      reduceMotion: this.settingsValue.reduceMotion,
      highContrast: this.settingsValue.highContrast,
    };
  }

  /** Validate and apply a settings patch requested by an app. */
  async updateAppSettings(pid: number, patch: unknown): Promise<void> {
    const proc = this.procs.get(pid);
    if (!proc) throw new SysError('ENOENT', 'no such process');
    if (proc.manifest.permissions?.settings !== true) {
      throw new SysError('EACCES', 'this app may not change settings');
    }
    if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
      throw new SysError('EINVAL', 'settings patch must be an object');
    }

    const record = patch as Record<string, unknown>;
    const next: Partial<Settings> = {};
    const manifests = await this.imageSource.list();
    const ids = new Set(manifests.map((manifest) => manifest.id));

    if ('dock' in record) {
      const dock = record['dock'];
      if (!Array.isArray(dock) || dock.length > 24 || dock.some((id) => typeof id !== 'string')) {
        throw new SysError('EINVAL', 'bad dock');
      }
      for (const id of dock as string[]) {
        if (!ids.has(id)) throw new SysError('EINVAL', `unknown app ${id}`);
      }
      next.dock = [...new Set(dock as string[])];
    }

    if ('theme' in record) {
      const theme = record['theme'];
      if (theme !== 'light' && theme !== 'dark' && theme !== 'system') throw new SysError('EINVAL', 'bad theme');
      next.theme = theme;
    }

    if ('defaultApps' in record) {
      const map = record['defaultApps'];
      if (typeof map !== 'object' || map === null || Array.isArray(map)) {
        throw new SysError('EINVAL', 'bad defaultApps');
      }
      const cleaned: Record<string, string> = {};
      for (const [extension, appId] of Object.entries(map as Record<string, unknown>)) {
        if (!extension.startsWith('.') || typeof appId !== 'string') {
          throw new SysError('EINVAL', 'bad defaultApps entry');
        }
        const manifest = manifests.find((item) => item.id === appId);
        if (!manifest || !(manifest.opens ?? []).includes(extension)) {
          throw new SysError('EINVAL', `${appId} does not open ${extension}`);
        }
        cleaned[extension] = appId;
      }
      next.defaultApps = cleaned;
    }

    if ('disabledApps' in record) {
      const list = record['disabledApps'];
      if (!Array.isArray(list) || list.length > 64 || list.some((id) => typeof id !== 'string')) {
        throw new SysError('EINVAL', 'bad disabledApps');
      }
      next.disabledApps = [...new Set(list as string[])];
    }

    if ('user' in record) {
      const user = record['user'];
      if (typeof user !== 'string' || user.trim() === '' || user.length > 24) throw new SysError('EINVAL', 'bad user');
      next.user = user;
    }

    if ('users' in record) {
      const users = record['users'];
      if (!Array.isArray(users) || users.length > 8 || users.some((name) => typeof name !== 'string' || name === '')) {
        throw new SysError('EINVAL', 'bad users');
      }
      next.users = [...new Set(users as string[])];
    }

    if ('dnd' in record) {
      if (typeof record['dnd'] !== 'boolean') throw new SysError('EINVAL', 'bad dnd');
      next.dnd = record['dnd'];
    }

    if ('reduceMotion' in record) {
      if (typeof record['reduceMotion'] !== 'boolean') throw new SysError('EINVAL', 'bad reduceMotion');
      next.reduceMotion = record['reduceMotion'];
    }

    if ('highContrast' in record) {
      if (typeof record['highContrast'] !== 'boolean') throw new SysError('EINVAL', 'bad highContrast');
      next.highContrast = record['highContrast'];
    }

    const clockPattern = /^([01]\d|2[0-3]):[0-5]\d$/;
    if ('mutedApps' in record) {
      const value = record['mutedApps'];
      if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
        throw new SysError('EINVAL', 'bad mutedApps');
      }
      next.mutedApps = value.slice(0, 50);
    }

    if ('sessionApps' in record) {
      const value = record['sessionApps'];
      if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
        throw new SysError('EINVAL', 'bad sessionApps');
      }
      next.sessionApps = value.slice(0, 8);
    }

    if ('trashRetentionDays' in record) {
      const value = record['trashRetentionDays'];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 365) {
        throw new SysError('EINVAL', 'bad trashRetentionDays');
      }
      next.trashRetentionDays = Math.floor(value);
    }

    if ('lockAfterMinutes' in record) {
      const value = record['lockAfterMinutes'];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 240) {
        throw new SysError('EINVAL', 'bad lockAfterMinutes');
      }
      next.lockAfterMinutes = Math.floor(value);
    }

    if ('dndFrom' in record) {
      const value = record['dndFrom'];
      if (value === null) next.dndFrom = null;
      else if (typeof value === 'string' && clockPattern.test(value)) next.dndFrom = value;
      else throw new SysError('EINVAL', 'bad dndFrom');
    }
    if ('dndTo' in record) {
      const value = record['dndTo'];
      if (value === null) next.dndTo = null;
      else if (typeof value === 'string' && clockPattern.test(value)) next.dndTo = value;
      else throw new SysError('EINVAL', 'bad dndTo');
    }

    if ('startup' in record) {
      const list = record['startup'];
      if (!Array.isArray(list) || list.length > 12 || list.some((id) => typeof id !== 'string')) {
        throw new SysError('EINVAL', 'bad startup');
      }
      next.startup = [...new Set(list as string[])];
    }

    if ('language' in record) {
      const language = record['language'];
      if (!isLanguage(language)) throw new SysError('EINVAL', 'bad language');
      next.language = language;
    }

    if ('pin' in record) {
      const pin = record['pin'];
      if (pin === null) next.pin = null;
      else if (typeof pin === 'string' && /^\d{4}$/.test(pin)) next.pin = pin;
      else throw new SysError('EINVAL', 'bad pin');
    }

    if ('accent' in record) {
      const accent = record['accent'];
      if (!isAccentName(accent)) throw new SysError('EINVAL', 'bad accent');
      next.accent = accent;
    }

    if ('wallpaper' in record) {
      const wallpaper = record['wallpaper'];
      if (wallpaper === null) next.wallpaper = null;
      else if (typeof wallpaper === 'string' && wallpaper.startsWith('/') && wallpaper.length < 512) {
        next.wallpaper = wallpaper;
      } else {
        throw new SysError('EINVAL', 'bad wallpaper');
      }
    }

    this.updateSettings(next);
    await this.flushSettings();
  }

  /** Write pending settings right away (app-initiated changes should not wait for the debounce). */
  /** Save the current profile and load another one, then restart the desktop. */
  async switchProfile(name: string): Promise<void> {
    if (!this.vfsImpl) throw new SysError('EIO', 'no disk');
    const trimmed = name.slice(0, 24);
    if (trimmed === '') throw new SysError('EINVAL', 'bad user');
    if (!(await this.vfsImpl.exists('/system/users'))) await this.vfsImpl.mkdir(null, '/system/users');

    const current = serializeSettings({ ...this.settingsValue, users: [...this.settingsValue.users] });
    await this.vfsImpl.writeFile(`/system/users/${this.settingsValue.user}.json`, current);

    let next = { ...this.settingsValue, user: trimmed, windows: {} };
    try {
      const raw = await this.vfsImpl.readFile(`/system/users/${trimmed}.json`);
      next = { ...parseSettings(new TextDecoder().decode(raw)), user: trimmed };
    } catch {
      // No saved profile yet: start this user from the current settings.
    }
    this.settingsValue = next;
    await this.flushSettings();
    this.bus.emit('settings.change', 0, { settings: this.getAppSettings() });
    this.bus.emit('system.reload', 0, {});
  }

  async flushSettings(): Promise<void> {
    if (this.settingsTimer !== null) {
      clearTimeout(this.settingsTimer);
      this.settingsTimer = null;
    }
    await this.saveSettings();
  }

  /** spec-kernel 9. Without a disk only the device and shell steps run. */
  async boot(host: WindowHost): Promise<void> {
    this.hostImpl = host;
    this.step('devices');

    let device: BlockDevice | null = null;
    if (this.diskOption === 'auto') {
      if (typeof indexedDB !== 'undefined') device = await IndexedDbDisk.open();
    } else {
      device = this.diskOption;
    }

    this.device = device;
    if (device) {
      this.step('disk.open');
      const cache = new CachedDisk(device, this.bus, () => this.slowDelay());
      this.cacheImpl = cache;

      this.step('fs.mount');
      let mounted = await JsFs.mount(cache);
      if (mounted === 'unformatted') {
        this.step('fs.format');
        mounted = await JsFs.format(cache);
      }
      this.fsImpl = mounted;
      this.vfsImpl = new VfsImpl(mounted, (dir) => this.notifyDir(dir));
      if (!this.explicitImages) this.imageSource = new DiskImageSource(this.vfsImpl);

      this.step('images.install');
      const assetBase = import.meta.env.BASE_URL.replace(/\/$/, '');
      try {
        await installImages(cache, this.vfsImpl, `${assetBase}/images`);
        await installStoreCatalog(cache, this.vfsImpl, `${assetBase}/store`);
      } catch (err) {
        console.error('image installation failed', err);
      }

      this.step('settings.load');
      await this.loadSettings();
      await this.ensureUserHomes();
      await this.restoreLogs();
    }

    this.step('shell.start');
    this.clock.start();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void this.flush();
      });
    }
  }

  /** Persist the event log to the disk at most once every couple of seconds. */
  private scheduleLogPersist(): void {
    if (this.logTimer !== null || !this.vfsImpl) return;
    this.logTimer = setTimeout(() => {
      this.logTimer = null;
      void this.persistLogs();
    }, 2000);
  }

  private async persistLogs(): Promise<void> {
    const vfs = this.vfsImpl;
    if (!vfs) return;
    this.persistingLogs = true;
    try {
      const payload = new TextEncoder().encode(JSON.stringify(this.logs.slice(-500)));
      await vfs.writeFile('/system/logs.json', payload);
    } catch {
      // Logs are best effort.
    } finally {
      this.persistingLogs = false;
    }
  }

  /** Restore the previous session's event log so System Log survives a reload. */
  private async restoreLogs(): Promise<void> {
    const vfs = this.vfsImpl;
    if (!vfs) return;
    try {
      const raw = JSON.parse(new TextDecoder().decode(await vfs.readFile('/system/logs.json'))) as unknown;
      if (!Array.isArray(raw)) return;
      const restored = raw.filter(
        (item): item is { at: number; type: string; pid: number; data: string } =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as { at?: unknown }).at === 'number' &&
          typeof (item as { type?: unknown }).type === 'string' &&
          typeof (item as { data?: unknown }).data === 'string',
      );
      this.logs.splice(0, this.logs.length, ...restored.slice(-500));
    } catch {
      // First boot or unreadable file.
    }
  }

  private step(name: string): void {
    this.bus.emit('boot.step', 0, { step: name });
  }

  /** spec-kernel 4.3. Resolves with the pid; the container loads asynchronously. */
  async spawn(appId: string, args: string[], parentPid: number, options?: { console?: boolean }): Promise<number> {
    const image = await this.imageSource.load(appId);
    const manifest = validateManifest(image.manifest);
    const parent = parentPid === 0 ? null : this.procs.get(parentPid) ?? null;

    const pid = this.nextPid;
    this.nextPid += 1;

    const proc: Process = {
      pid,
      appId,
      manifest,
      args,
      state: 'starting',
      port: null,
      fds: new Map(),
      home: this.currentHome(),
      grants: computeGrants(parent, args),
      watches: new Set(),
      dialogOpen: false,
      syscallCount: 0,
      startedAt: Date.now(),
    };

    this.imagesByPid.set(pid, image);
    this.procs.add(proc);
    this.scheduler.register(pid);
    try {
      // Kernel-owned memory: per-process base plus the window backing store.
      const pixels = manifest.window.width * manifest.window.height * 4;
      this.memory.charge(pid, 1024 * 1024 + pixels, 'window');
    } catch (err) {
      this.procs.remove(pid);
      this.imagesByPid.delete(pid);
      this.scheduler.unregister(pid);
      throw err;
    }
    this.bus.emit('proc.spawn', pid, { appId, args });
    if (options?.console === true || manifest.console === true) {
      const ttyId = Number(args[0] ?? '-1');
      if (Number.isInteger(ttyId) && this.ttyOwners.get(ttyId) === parentPid) this.ttyClients.set(ttyId, pid);
      this.host.createConsole(pid, manifest);
    }
    else this.host.createWindow(pid, manifest);

    const timer = setTimeout(() => {
      this.kill(pid, 'crashed', '应用启动超时');
    }, START_TIMEOUT_MS);
    this.timers.set(pid, timer);

    return pid;
  }

  /** System clipboard: the latest text written by any app. */
  private clipboardText = '';

  clipboardWrite(pid: number, text: string): void {
    const clipped = text.slice(0, 4000);
    if (clipped === this.clipboardText) return;
    this.clipboardText = clipped;
    this.bus.emit('clipboard.change', pid, { text: clipped, at: Date.now() });
  }

  clipboardRead(): string {
    return this.clipboardText;
  }

  /** `notify`: an app tells the desktop to show a notification. */
  /** `audio.tone`: applications schedule notes through the kernel's audio device. */
  audioTone(pid: number, raw: unknown): unknown {
    const proc = this.procs.get(pid);
    if (!proc) throw new SysError('ENOENT', 'no such process');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SysError('EINVAL', 'bad tone');
    const tone = raw as { frequency?: unknown; durationMs?: unknown; gain?: unknown; type?: unknown; atMs?: unknown };
    const frequency = Number(tone.frequency);
    const durationMs = Number(tone.durationMs);
    if (!Number.isFinite(frequency) || frequency < 20 || frequency > 20000) throw new SysError('EINVAL', 'bad frequency');
    if (!Number.isFinite(durationMs) || durationMs < 10 || durationMs > 60000) throw new SysError('EINVAL', 'bad duration');
    const gain = tone.gain === undefined ? 0.5 : Number(tone.gain);
    if (!Number.isFinite(gain) || gain < 0 || gain > 1) throw new SysError('EINVAL', 'bad gain');
    const atMs = tone.atMs === undefined ? 0 : Number(tone.atMs);
    if (!Number.isFinite(atMs) || atMs < 0 || atMs > 60000) throw new SysError('EINVAL', 'bad atMs');
    const type = typeof tone.type === 'string' ? tone.type : 'sine';
    if (!['sine', 'square', 'sawtooth', 'triangle'].includes(type)) throw new SysError('EINVAL', 'bad type');
    this.audioStats.tones += 1;
    this.audioStats.recent.push(Math.round(frequency));
    if (this.audioStats.recent.length > 48) this.audioStats.recent.splice(0, this.audioStats.recent.length - 48);
    const played = this.audio.play({
      frequency,
      durationMs,
      gain,
      atMs,
      type: type as 'sine' | 'square' | 'sawtooth' | 'triangle',
    });
    return { played };
  }

  /** System sounds (reminders, alerts) that are not tied to an app process. */
  playTone(tone: { frequency: number; durationMs: number; gain?: number; atMs?: number }): boolean {
    this.audioStats.tones += 1;
    this.audioStats.recent.push(Math.round(tone.frequency));
    if (this.audioStats.recent.length > 48) this.audioStats.recent.splice(0, this.audioStats.recent.length - 48);
    return this.audio.play({
      frequency: tone.frequency,
      durationMs: tone.durationMs,
      gain: tone.gain ?? 0.25,
      atMs: tone.atMs ?? 0,
      type: 'sine',
    });
  }

  audioGain(pid: number, raw: unknown): unknown {
    const proc = this.procs.get(pid);
    if (!proc) throw new SysError('ENOENT', 'no such process');
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new SysError('EINVAL', 'bad gain');
    const gain = this.audio.setGain(value);
    this.audioStats.gain = gain;
    return { gain };
  }

  /** Developer knob: clamp the per-process quota while the system is running. */
  memoryReport(): { used: number; totalLimit: number; perProcessLimit: number } {
    return {
      used: this.memory.total,
      totalLimit: this.memory.totalLimit,
      perProcessLimit: this.memory.perProcessLimit,
    };
  }

  setMemoryLimit(raw: unknown): unknown {
    const bytes = Number(raw);
    if (!Number.isFinite(bytes) || bytes < 2 * 1024 * 1024 || bytes > 64 * 1024 * 1024) {
      throw new SysError('EINVAL', 'limit must be 2–64 MiB');
    }
    this.memory.perProcessLimit = Math.round(bytes);
    return this.memoryReport();
  }

  audioStop(pid: number): unknown {
    const proc = this.procs.get(pid);
    if (!proc) throw new SysError('ENOENT', 'no such process');
    this.audio.stop();
    this.audioStats.stops += 1;
    return { stopped: true };
  }

  /** Recent notifications per app, used to keep repetitive messages out. */
  private readonly notifyRecent = new Map<string, { at: number; key: string }[]>();

  notify(pid: number, title: string, body: string): void {
    const proc = this.procs.get(pid);
    const appId = proc?.appId ?? 'system';
    const now = Date.now();
    const recent = (this.notifyRecent.get(appId) ?? []).filter((entry) => now - entry.at < 60_000);
    const key = `${title}\u0000${body}`;
    // An identical message within a minute is almost always a duplicate.
    if (recent.some((entry) => entry.key === key)) return;
    // Cap noisy apps at four messages per minute; the rest stay silent.
    if (recent.length >= 4) return;
    recent.push({ at: now, key });
    this.notifyRecent.set(appId, recent);
    this.bus.emit('notify', pid, { appId, title, body, at: now });
  }

  /**
   * `net.fetch`: the kernel performs the request on the app's behalf, restricted to the
   * manifest's host allowlist. Streaming responses arrive as `net.data` / `net.end` events.
   */
  /**
   * `net.ping`: a simulated ICMP echo. The kernel performs a HEAD request per
   * packet, so latency and loss reflect the real route through `net.fetch`.
   */
  async netPing(pid: number, raw: unknown): Promise<unknown> {
    const proc = this.procs.get(pid);
    if (!proc) throw new SysError('ENOENT', 'no such process');
    const request = raw as { host?: unknown; count?: unknown };
    const host = typeof request.host === 'string' ? request.host.trim() : '';
    if (!/^[a-z0-9.-]{1,200}$/i.test(host)) throw new SysError('EINVAL', 'bad host');
    const count = Math.min(Math.max(Number(request.count ?? 4), 1), 8);
    const url = `https://${host}/`;
    const allowed = proc.manifest.permissions?.net ?? [];
    if (!isAllowedUrl(allowed, url)) {
      this.netStats.blocked += 1;
      throw new SysError('EACCES', `net access to ${url} is not permitted`);
    }
    const rtts: number[] = [];
    for (let packet = 0; packet < count; packet += 1) {
      const started = performance.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        await fetch(url, { method: 'HEAD', signal: controller.signal, cache: 'no-store' });
        rtts.push(Math.round(performance.now() - started));
      } catch {
        // A timeout or CORS rejection counts as a lost packet.
      } finally {
        clearTimeout(timer);
      }
    }
    this.netStats.requests += 1;
    this.logNet({ appId: proc.appId, url, status: rtts.length > 0 ? 200 : 0, bytes: 0, error: rtts.length > 0 ? '' : 'ping lost' });
    return { host, sent: count, received: rtts.length, rtts };
  }

  async netFetch(pid: number, raw: unknown): Promise<unknown> {
    const proc = this.procs.get(pid);
    if (!proc) throw new SysError('ENOENT', 'no such process');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SysError('EINVAL', 'bad net request');
    const request = raw as Partial<NetRequest>;
    if (typeof request.url !== 'string' || request.url.length > 2048) throw new SysError('EINVAL', 'bad url');
    const allowed = proc.manifest.permissions?.net ?? [];
    if (!isAllowedUrl(allowed, request.url)) {
      this.netStats.blocked += 1;
      const entry = this.denials.get(proc.pid) ?? { count: 0, lastCall: '', at: 0 };
      entry.count += 1;
      entry.lastCall = 'net.fetch';
      entry.at = Date.now();
      this.denials.set(proc.pid, entry);
      this.logNet({ appId: proc.appId, url: request.url, status: 0, bytes: 0, error: 'blocked' });
      throw new SysError('EACCES', `net access to ${request.url} is not permitted`);
    }
    this.netStats.requests += 1;
    this.netStats.lastUrl = request.url;
    const method = typeof request.method === 'string' ? request.method.toUpperCase() : 'GET';
    if (!/^[A-Z]{1,10}$/.test(method)) throw new SysError('EINVAL', 'bad method');
    const headers: Record<string, string> = {};
    if (request.headers && typeof request.headers === 'object' && !Array.isArray(request.headers)) {
      for (const [key, value] of Object.entries(request.headers)) {
        if (typeof value !== 'string' || key.length > 64 || value.length > 2048) throw new SysError('EINVAL', 'bad header');
        headers[key] = value;
      }
    }
    if (request.body !== undefined && typeof request.body !== 'string') throw new SysError('EINVAL', 'bad body');
    if (typeof request.body === 'string' && request.body.length > 1024 * 1024) throw new SysError('EINVAL', 'body too large');
    const timeout = Math.min(Math.max(Number(request.timeoutMs) || 30000, 1000), 120000);

    const id = ++this.netSeq;
    const controller = new AbortController();
    this.netAborts.set(id, controller);
    const timer = setTimeout(() => controller.abort(), timeout);
    const limit = 4 * 1024 * 1024;

    try {
      const response = await fetch(request.url, {
        method,
        headers,
        body: method === 'GET' || method === 'HEAD' ? undefined : (request.body ?? undefined),
        signal: controller.signal,
      });
      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });
      this.netStats.lastStatus = response.status;

      if (request.stream === true) {
        void this.pumpNet(pid, id, response, limit).finally(() => {
          this.netAborts.delete(id);
          clearTimeout(timer);
        });
        return { id, status: response.status, headers: responseHeaders };
      }

      const text = await response.text();
      this.netAborts.delete(id);
      clearTimeout(timer);
      if (text.length > limit) throw new SysError('EINVAL', 'response too large');
      this.netStats.bytes += text.length;
      this.logNet({ appId: proc.appId, url: request.url, status: response.status, bytes: text.length, error: '' });
      return { id, status: response.status, headers: responseHeaders, body: text };
    } catch (err) {
      this.netAborts.delete(id);
      clearTimeout(timer);
      if (err instanceof SysError) {
        if (err.code !== 'EACCES') this.netStats.errors += 1;
        throw err;
      }
      this.netStats.errors += 1;
      this.logNet({ appId: proc.appId, url: request.url, status: 0, bytes: 0, error: err instanceof Error ? err.message : String(err) });
      throw new SysError('EIO', `network request failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async pumpNet(pid: number, id: number, response: Response, limit: number): Promise<void> {
    const proc = this.procs.get(pid);
    if (!proc || !response.body) return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > limit) {
          this.sendEvent(proc, 'net.end', { id, status: response.status, ok: false, error: 'response too large' });
          await reader.cancel();
          return;
        }
        const text = decoder.decode(value, { stream: true });
        if (text) this.sendEvent(proc, 'net.data', { id, text });
      }
      const tail = decoder.decode();
      if (tail) this.sendEvent(proc, 'net.data', { id, text: tail });
      this.sendEvent(proc, 'net.end', { id, status: response.status, ok: true });
    } catch (err) {
      this.sendEvent(proc, 'net.end', {
        id,
        status: response.status,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Install an app image from a directory: it must contain a valid manifest and main.js.
   * The files are copied to /apps/<id> so the image survives a reload.
   */
  async installApp(pid: number, rawDir: unknown): Promise<Manifest> {
    const proc = this.procs.get(pid);
    if (!proc) throw new SysError('ENOENT', 'no such process');
    if (proc.manifest.permissions?.install !== true) throw new SysError('EACCES', 'installing apps is not permitted');
    if (typeof rawDir !== 'string' || !rawDir.startsWith('/')) throw new SysError('EINVAL', 'bad directory');
    const source = rawDir.replace(/\/+$/, '') || '/';
    const stat = await this.vfs.stat(proc, source);
    if (stat.type !== 'dir') throw new SysError('ENOTDIR', 'not a directory');

    const manifestText = new TextDecoder().decode(await this.vfs.readFile(`${source}/manifest.json`));
    const manifest = validateManifest(JSON.parse(manifestText) as unknown);
    const name = source.split('/').pop() ?? '';
    if (name !== manifest.id) throw new SysError('EINVAL', 'manifest.id must match the directory name');
    const target = `/apps/${manifest.id}`;
    await this.vfs.readFile(`${source}/main.js`);

    if (target !== source) {
      if (!(await this.vfs.exists(target))) await this.vfs.mkdir(null, target);
      for (const file of ['manifest.json', 'main.js', 'style.css', 'icon.svg']) {
        if (await this.vfs.exists(`${source}/${file}`)) {
          await this.vfs.writeFile(`${target}/${file}`, await this.vfs.readFile(`${source}/${file}`));
        }
      }
    }
    this.bus.emit('images.change', pid, { id: manifest.id });
    return manifest;
  }

  /** Put a built-in image back into /apps after it was uninstalled. */
  async restoreApp(pid: number, rawId: unknown): Promise<Manifest> {
    const proc = this.procs.get(pid);
    if (!proc) throw new SysError('ENOENT', 'no such process');
    if (proc.manifest.permissions?.install !== true) throw new SysError('EACCES', 'installing apps is not permitted');
    if (typeof rawId !== 'string' || rawId === '') throw new SysError('EINVAL', 'bad app id');
    await restoreImage({ flush: () => this.cache.flush() }, this.vfs, rawId);
    let disabled: string[] = [];
    try {
      const parsed = JSON.parse(new TextDecoder().decode(await this.vfs.readFile('/system/disabled.json'))) as unknown;
      if (Array.isArray(parsed)) disabled = parsed.filter((id): id is string => typeof id === 'string');
    } catch {
      disabled = [];
    }
    await this.vfs.writeFile(
      '/system/disabled.json',
      new TextEncoder().encode(JSON.stringify(disabled.filter((id) => id !== rawId), null, 2)),
    );
    const manifest = (await this.imageSource.load(rawId)).manifest;
    this.bus.emit('images.change', pid, { id: rawId });
    return manifest;
  }

  /** Create a home directory for every profile that does not use the shared /home. */
  private async ensureUserHomes(): Promise<void> {
    if (!this.vfsImpl) return;
    try {
      if (!(await this.vfsImpl.exists('/users'))) await this.vfsImpl.mkdir(null, '/users');
      if (!(await this.vfsImpl.exists('/home/桌面'))) await this.vfsImpl.mkdir(null, '/home/桌面');
    } catch {
      // Already there.
    }
    for (const user of this.settingsValue.users) {
      if (user === '我') continue;
      const root = `/users/${user.replace(/[\/\0]/g, '_')}`;
      for (const dir of [root, `${root}/桌面`, `${root}/文档`, `${root}/图片`]) {
        try {
          if (!(await this.vfsImpl.exists(dir))) await this.vfsImpl.mkdir(null, dir);
        } catch {
          // Already exists or not creatable; apps surface the error.
        }
      }
      const welcome = `${root}/文档/欢迎.txt`;
      try {
        if (!(await this.vfsImpl.exists(welcome))) {
          await this.vfsImpl.writeFile(
            welcome,
            new TextEncoder().encode(`这是 ${user} 的主目录。\n`),
          );
        }
      } catch {
        // Ignore seeding errors.
      }
    }
  }

  /** Real directory the current user sees as `/home`. */
  currentHome(): string {
    const user = this.settingsValue.user;
    if (user === '' || user === '我') return '/home';
    return `/users/${user.replace(/[\/\0]/g, '_')}`;
  }

  /** Translate a virtual `/home/...` path into the current user's real path. */
  homePath(path: string): string {
    const home = this.currentHome();
    if (home === '/home') return path;
    if (path === '/home') return home;
    if (path.startsWith('/home/')) return home + path.slice('/home'.length);
    return path;
  }

  /** The trusted shell opens a path without an app's permission checks (Spotlight). */
  async openPathAsShell(path: string, parentPid = 0): Promise<number> {
    const normalized = normalize(path);
    const stat = await this.vfs.stat(null, this.homePath(normalized));
    if (stat.type === 'dir') return this.spawn('files', [normalized], parentPid);

    const extension = extname(normalized);
    const manifests = await this.imageSource.list();
    const candidates = manifests
      .filter((manifest) => (manifest.opens ?? []).includes(extension))
      .sort((a, b) => a.id.localeCompare(b.id));
    const chosen = candidates[0];
    if (!chosen) throw new SysError('ENOAPP', `no app opens ${extension}`);
    return this.spawn(chosen.id, [normalized], parentPid);
  }

  /** `proc.open`: pick an installed app for the path and start it (spec-kernel 7.1). */
  async openPath(pid: number, path: string): Promise<number> {
    const proc = this.procs.get(pid);
    if (!proc) throw new SysError('ENOENT', 'no such process');
    const normalized = requirePath(proc, path);
    const stat = await this.vfs.stat(proc, normalized);

    if (stat.type === 'dir') return this.spawn('files', [normalized], pid);

    const extension = extname(normalized);
    const manifests = await this.imageSource.list();
    const candidates = manifests
      .filter((manifest) => (manifest.opens ?? []).includes(extension))
      .sort((a, b) => a.id.localeCompare(b.id));
    const preferred = this.settingsValue.defaultApps[extension];
    const chosen = candidates.find((manifest) => manifest.id === preferred) ?? candidates[0];
    if (!chosen) throw new SysError('ENOAPP', `no app opens ${extension}`);
    return this.spawn(chosen.id, [normalized], pid);
  }

  /** spec-kernel 4.3 step 5: the iframe is in the DOM and can receive the boot message. */
  /** Feed keystrokes from the terminal into a console program's tty. */
  ttyInput(pid: number, ttyId: number, text: string): void {
    if (this.ttyOwners.get(ttyId) !== pid) throw new SysError('EACCES', 'tty is not yours');
    this.ttys.get(ttyId).feedInput(text);
  }

  containerLoaded(pid: number, target: Window): void {
    const proc = this.procs.get(pid);
    const image = this.imagesByPid.get(pid);
    if (!proc || !image || proc.state !== 'starting') return;

    if (this.attached.has(pid)) {
      this.kill(pid, 'crashed', '应用离开了容器');
      return;
    }
    this.attached.add(pid);

    const channel = new MessageChannel();
    proc.port = channel.port1;
    proc.port.onmessage = (event: MessageEvent) => {
      this.onContainerMessage(proc, event.data);
    };

    const boot: BootMessage = {
      type: 'boot',
      pid,
      appId: proc.appId,
      args: proc.args,
      js: image.js,
      css: image.css,
      shortcuts: GLOBAL_SHORTCUTS.map((s) => ({ ...s })),
      theme: this.effectiveTheme(),
      accent: this.settingsValue.accent,
      language: this.settingsValue.language,
    };
    // The container origin is null, so the target origin can only be '*'.
    target.postMessage(boot, '*', [channel.port2]);
  }

  private onContainerMessage(proc: Process, data: unknown): void {
    if (proc.state === 'exited') return;
    if (typeof data !== 'object' || data === null) return;

    const message = data as ToKernel;
    switch (message.type) {
      case 'ready':
        if (proc.state !== 'starting') return;
        proc.state = 'running';
        this.clearTimer(proc.pid);
        this.procs.notify();
        this.bus.emit('proc.ready', proc.pid, {});
        for (const queued of this.pendingCalls.get(proc.pid) ?? []) void this.dispatch(proc, queued);
        this.pendingCalls.delete(proc.pid);
        return;
      case 'loadError': {
        const text = typeof message.message === 'string' ? message.message : '未知错误';
        this.kill(proc.pid, 'crashed', text);
        return;
      }
      case 'input':
        this.onInput(proc.pid, message.input);
        return;
      case 'syscall': {
        if (proc.state === 'starting') {
          const queue = this.pendingCalls.get(proc.pid) ?? [];
          queue.push(message);
          this.pendingCalls.set(proc.pid, queue);
          return;
        }
        void this.dispatch(proc, message);
        return;
      }
      default:
        return;
    }
  }

  private onInput(pid: number, input: unknown): void {
    if (typeof input !== 'object' || input === null) return;
    const report = input as KeyReport | PointerReport;
    if (report.kind === 'key') {
      if (typeof report.code !== 'string' || typeof report.down !== 'boolean') return;
      this.input.key(report, 'container', pid);
    } else if (report.kind === 'pointer') {
      if (typeof report.x !== 'number' || typeof report.y !== 'number') return;
      this.input.pointer(report, 'container', pid);
    }
  }

  /** spec-kernel 5.1. */
  private async dispatch(proc: Process, message: Extract<ToKernel, { type: 'syscall' }>): Promise<void> {
    if (proc.state !== 'running') return;
    const { id, call, args } = message;
    if (!Number.isInteger(id) || typeof call !== 'string' || !Array.isArray(args)) return;

    proc.syscallCount += 1;
    const started = performance.now();
    this.bus.emit('sys.enter', proc.pid, { id, call, args: summarizeArgs(args) });
    await this.slowDelay();
    if (proc.state !== 'running') return;

    let value: unknown;
    let failure: SysError | null = null;
    // Long or blocking calls give the CPU up instead of holding the scheduler token.
    const blocking =
      call.startsWith('net.') ||
      call.startsWith('audio.') ||
      call.startsWith('dialog.') ||
      call === 'proc.open' ||
      call === 'proc.spawn' ||
      call === 'proc.exit' ||
      call === 'tty.write' ||
      call === 'tty.read';
    const release = blocking ? null : await this.scheduler.acquire(proc.pid);
    try {
      const handler = this.syscalls.get(call);
      if (!handler) throw new SysError('ENOSYS', `no syscall named ${call}`);
      value = await handler(proc, args);
    } catch (err) {
      if (err instanceof SysError) {
        failure = err;
        if (err.code === 'EACCES') {
          const entry = this.denials.get(proc.pid) ?? { count: 0, lastCall: '', at: 0 };
          entry.count += 1;
          entry.lastCall = call;
          entry.at = Date.now();
          this.denials.set(proc.pid, entry);
        }
      } else {
        console.error('syscall failed', call, err);
        failure = new SysError('EIO', String(err));
      }
    } finally {
      release?.();
    }

    const ms = Math.round(performance.now() - started);
    this.bus.emit('sys.exit', proc.pid, {
      id,
      call,
      ok: failure === null,
      ...(failure ? { code: failure.code } : {}),
      ms,
    });

    // proc.exit closed the port; there is nobody left to answer.
    if (proc.state !== 'running') return;

    if (failure) {
      this.post(proc, { type: 'result', id, ok: false, code: failure.code, message: failure.message });
    } else if (value instanceof Uint8Array) {
      this.post(proc, { type: 'result', id, ok: true, value }, [value.buffer]);
    } else {
      this.post(proc, { type: 'result', id, ok: true, value });
    }
  }

  private post(proc: Process, message: ToContainer, transfer: Transferable[] = []): void {
    try {
      proc.port?.postMessage(message, transfer);
    } catch (err) {
      console.error('could not post to container', err);
    }
  }

  /** spec-kernel 4.5: the three ways a process ends share this cleanup. */
  private finish(pid: number, reason: 'exit' | 'killed' | 'crashed', code: number, message?: string): void {
    const proc = this.procs.get(pid);
    if (!proc || proc.state === 'exited') return;

    proc.state = 'exited';
    this.clearTimer(pid);
    this.scheduler.unregister(pid);
    this.memory.freeProcess(pid);
    this.imagesByPid.delete(pid);
    this.attached.delete(pid);
    proc.watches.clear();
    proc.dialogOpen = false;

    if (this.vfsImpl && proc.fds.size > 0) {
      void this.vfsImpl.closeAll(proc).catch((err: unknown) => console.error('closing files failed', err));
    } else {
      proc.fds.clear();
    }

    if (proc.port) {
      proc.port.onmessage = null;
      proc.port.close();
      proc.port = null;
    }

    try {
      this.host.destroyWindow(pid);
    } catch (err) {
      console.error('destroyWindow failed', err);
    }

    this.bus.emit('proc.exit', pid, { code, reason });
    if (reason === 'crashed') {
      this.bus.emit('notify', pid, {
        appId: proc.appId,
        title: `${proc.manifest.name} crashed`,
        body: message ?? '',
        at: Date.now(),
        crash: true,
      });
    }
    this.bus.emit('win.close', pid);
    this.procs.remove(pid);

    if (reason === 'crashed') {
      this.host.showCrash(proc.manifest.name, message ?? '应用意外退出');
    }
  }

  /** Normal exit, used by the `proc.exit` syscall. */
  exit(pid: number, code = 0): void {
    this.finish(pid, 'exit', code);
  }

  /** Forced exit and crashes (spec-kernel 4.5). */
  kill(pid: number, reason: 'killed' | 'crashed', message?: string): void {
    this.pendingCalls.delete(pid);
    this.finish(pid, reason, 1, message);
  }

  /** The shell asks; the app decides (spec-kernel 4.5). */
  requestClose(pid: number): void {
    const proc = this.procs.get(pid);
    if (!proc || proc.state !== 'running') return;
    this.sendEvent(proc, 'win.closeRequest', {});
  }

  /** Called by the shell when the focused window changes (spec-kernel 7.6). */
  notifyFocus(pid: number | null, previous: number | null): void {
    if (previous !== null && previous !== 0) {
      const prev = this.procs.get(previous);
      if (prev) this.sendEvent(prev, 'win.blur', {});
    }
    if (pid !== null && pid !== 0) {
      const next = this.procs.get(pid);
      if (next) this.sendEvent(next, 'win.focus', {});
    }
  }

  private sendEvent(proc: Process, event: AppEventName, data: unknown): void {
    this.post(proc, { type: 'event', event, data });
  }

  /** Monotonic counter bumped on every directory change (used to invalidate indexes). */
  private fsEpoch = 0;

  fsVersion(): number {
    return this.fsEpoch;
  }

  private notifyDir(dir: string): void {
    this.fsEpoch += 1;
    for (const proc of this.procs.list()) {
      if (proc.state !== 'running' || !proc.watches.has(dir)) continue;
      this.sendEvent(proc, 'fs.change', { dir });
    }
  }

  /**
   * Throw the whole disk away: close the IndexedDB connection first, otherwise
   * the delete request would stay blocked by our own open handle.
   */
  async wipe(): Promise<void> {
    this.cacheImpl = null;
    this.fsImpl = null;
    this.vfsImpl = null;
    const device = this.device;
    this.device = null;
    if (device instanceof IndexedDbDisk) device.close();
    await IndexedDbDisk.destroy();
  }

  /** Flush the block cache; failures are retried on the next tick (spec-storage 3.3). */
  async flush(): Promise<void> {
    await this.persistLogs();
    if (!this.cacheImpl) return;
    try {
      await this.cacheImpl.flush();
    } catch (err) {
      console.error('flush failed', err);
    }
  }

  private async loadSettings(): Promise<void> {
    if (!this.vfsImpl) return;
    try {
      if (await this.vfsImpl.exists('/system/settings.json')) {
        const text = new TextDecoder().decode(await this.vfsImpl.readFile('/system/settings.json'));
        this.settingsValue = parseSettings(text);
        // Apps added in a newer build join the Dock without dropping the user's order.
        const dock = [...this.settingsValue.dock];
        for (const id of DEFAULT_SETTINGS.dock) if (!dock.includes(id)) dock.push(id);
        this.settingsValue = { ...this.settingsValue, dock };
      }
    } catch (err) {
      console.error('settings load failed', err);
    }
  }

  /** Settings changes are merged and written after a short delay (spec-storage 10). */
  updateSettings(patch: Partial<Settings>): void {
    this.settingsValue = { ...this.settingsValue, ...patch };
    this.bus.emit('settings.change', 0, { keys: Object.keys(patch) });
    if (patch.theme || patch.accent) this.broadcastTheme();
    if (!this.vfsImpl) return;
    if (this.settingsTimer !== null) clearTimeout(this.settingsTimer);
    this.settingsTimer = setTimeout(() => {
      this.settingsTimer = null;
      void this.saveSettings();
    }, SETTINGS_DELAY_MS);
  }

  async saveSettings(): Promise<void> {
    if (!this.vfsImpl) return;
    try {
      await this.vfsImpl.writeFile('/system/settings.json', serializeSettings(this.settingsValue));
    } catch (err) {
      console.error('settings save failed', err);
    }
  }

  /** Resolves after the configured delay when slow mode is on (spec-kernel 2.4). */
  async slowDelay(): Promise<void> {
    if (!this.slow.enabled) return;
    const ms = Math.max(0, this.slow.delayMs);
    await new Promise<void>((resolve) => setTimeout(resolve, ms));
  }

  private clearTimer(pid: number): void {
    const timer = this.timers.get(pid);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(pid);
    }
  }
}
