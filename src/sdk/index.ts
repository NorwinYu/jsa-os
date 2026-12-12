import { SysError } from '../shared/errors';
import type {
  AppEventName,
  DirEntry,
  MessageOptions,
  OpenFileOptions,
  OpenFlags,
  SaveFileOptions,
  Stat,
  Manifest,
  StatFs,
  ToContainer,
} from '../shared/protocol';
import * as pathTools from '../shared/path';
import type { AccentName } from '../shared/accent';
import type { Language } from '../shared/i18n';

/** The settings an app may read and write through `sys.settings`. */
export interface AppSettings {
  version: 1;
  dock: string[];
  inspectorVisible: boolean;
  defaultApps: Record<string, string>;
  theme: 'light' | 'dark' | 'system';
  wallpaper: string | null;
  accent: AccentName;
  pin: string | null;
  language: Language;
  user: string;
  users: string[];
  startup: string[];
  dnd: boolean;
  dndFrom: string | null;
  dndTo: string | null;
  lockAfterMinutes: number;
  trashRetentionDays: number;
  sessionApps: string[];
  mutedApps: string[];
  disabledApps: string[];
  reduceMotion: boolean;
  highContrast: boolean;
}

interface ContainerState {
  pid: number;
  appId: string;
  args: string[];
  port: MessagePort;
}

const container = (globalThis as unknown as { __jsa?: ContainerState }).__jsa;
if (!container) {
  throw new Error('@js-anything/sdk must run inside a JS Anything container');
}

const state: ContainerState = container;

type Pending = {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
};

const pending = new Map<number, Pending>();
const handlers = new Map<AppEventName, Set<(data: unknown) => void>>();
let nextId = 1;

function call<T>(name: string, args: unknown[] = []): Promise<T> {
  const id = nextId;
  nextId += 1;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
    state.port.postMessage({ type: 'syscall', id, call: name, args });
  });
}

state.port.onmessage = (event: MessageEvent) => {
  const message = event.data as ToContainer;
  if (!message || typeof message !== 'object') return;

  if (message.type === 'result') {
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.ok) entry.resolve(message.value);
    else entry.reject(new SysError(message.code, message.message));
    return;
  }

  if (message.type === 'event') {
    const listeners = handlers.get(message.event);
    if (!listeners || listeners.size === 0) {
      // A window close with no handler means "just exit" (spec-kernel 10.2).
      if (message.event === 'win.closeRequest') void sys.proc.exit(0);
      return;
    }
    for (const listener of [...listeners]) {
      try {
        listener(message.data);
      } catch (err) {
        console.error('event handler failed', err);
      }
    }
  }
};

const CHUNK = 1024 * 1024;

async function readAll(handle: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const chunk = await call<Uint8Array>('fs.read', [handle, CHUNK]);
    if (chunk.length === 0) break;
    chunks.push(chunk);
    total += chunk.length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function writeAll(target: string, data: Uint8Array): Promise<void> {
  const handle = await call<number>('fs.open', [target, 'w']);
  try {
    for (let offset = 0; offset < data.length; offset += CHUNK) {
      const slice = data.subarray(offset, Math.min(offset + CHUNK, data.length));
      await call<number>('fs.write', [handle, slice]);
    }
  } finally {
    await call<void>('fs.close', [handle]);
  }
}

export const sys = {
  pid: state.pid,
  appId: state.appId,
  args: state.args as readonly string[],

  system: {
    switchProfile: (name: string): Promise<void> => call<void>('settings.switchProfile', [name]),
    /** Ask the shell to reload the whole desktop (used after switching profiles). */
    reload: (): Promise<void> => call<void>('system.reload'),
    info: (): Promise<{ screen: { width: number; height: number }; windows: number; processes: number; uptimeMs: number }> =>
      call('system.info', []),
  },

  clipboard: {
    write: (text: string): Promise<void> => call<void>('clipboard.write', [text.slice(0, 4000)]),
    read: (): Promise<string> => call<string>('clipboard.read'),
  },

  notify: (title: string, body?: string): Promise<void> =>
    call<void>('notify', body === undefined ? [title] : [title, body]),

  tty: {
    alloc: (): Promise<number> => call<number>('tty.alloc', []),
    write: (id: number, text: string): Promise<void> => call<void>('tty.write', [id, text]),
    read: (id: number): Promise<string> => call<string>('tty.read', [id]),
    readInput: (id: number): Promise<string> => call<string>('tty.readInput', [id]),
    input: (id: number, text: string): Promise<void> => call<void>('tty.input', [id, text]),
    snapshot: (id: number): Promise<{ cols: number; rows: number; cursor: { row: number; col: number }; cells: string[] }> =>
      call('tty.snapshot', [id]),
    size: (id: number): Promise<{ cols: number; rows: number }> => call('tty.size', [id]),
    resize: (id: number, cols: number, rows: number): Promise<void> => call<void>('tty.resize', [id, cols, rows]),
    free: (id: number): Promise<void> => call<void>('tty.free', [id]),
  },

  proc: {
    spawn: (appId: string, args?: string[]): Promise<number> =>
      call<number>('proc.spawn', args === undefined ? [appId] : [appId, args]),
    open: (target: string): Promise<number> => call<number>('proc.open', [target]),
    kill: (pid: number): Promise<void> => call<void>('proc.kill', [pid]),
    list: (): Promise<
      {
        pid: number;
        appId: string;
        state: string;
        calls: number;
        files: number;
        startedAt: number;
        cpuMs: number;
        memory: number;
      }[]
    > => call('proc.list', []),
    exit: (code?: number): Promise<never> =>
      call<never>('proc.exit', code === undefined ? [] : [code]),
  },

  log: {
    list: (): Promise<{ at: number; type: string; pid: number; data: string }[]> => call('log.list', []),
  },

  disk: {
    cache: (): Promise<{ cached: number; dirty: number; hits: number; misses: number; lastFlushCount: number }> =>
      call('disk.cache', []),
  },

  images: {
    install: (dir: string): Promise<Manifest> => call<Manifest>('images.install', [dir]),
    restore: (id: string): Promise<Manifest> => call<Manifest>('images.restore', [id]),
    list: (): Promise<Manifest[]> => call<Manifest[]>('images.list'),
  },

  memory: {
    get: (): Promise<{ used: number; totalLimit: number; perProcessLimit: number }> =>
      call('memory.get', []),
    setLimit: (bytes: number): Promise<{ used: number; totalLimit: number; perProcessLimit: number }> =>
      call('memory.setLimit', [bytes]),
  },

  audio: {
    tone: (tone: {
      frequency: number;
      durationMs: number;
      gain?: number;
      type?: 'sine' | 'square' | 'sawtooth' | 'triangle';
      atMs?: number;
    }): Promise<{ played: boolean }> => call('audio.tone', [tone]),
    stop: (): Promise<{ stopped: boolean }> => call('audio.stop', []),
    gain: (value: number): Promise<{ gain: number }> => call('audio.gain', [value]),
  },

  net: {
    ping: (
      host: string,
      count?: number,
    ): Promise<{ host: string; sent: number; received: number; rtts: number[] }> =>
      call<{ host: string; sent: number; received: number; rtts: number[] }>(
        'net.ping',
        count === undefined ? [{ host }] : [{ host, count }],
      ),
    fetch: (options: {
      url: string;
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      timeoutMs?: number;
    }): Promise<{ id: number; status: number; headers: Record<string, string>; body: string }> =>
      call('net.fetch', [options]),
    open: (options: {
      url: string;
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      timeoutMs?: number;
    }): Promise<{ id: number; status: number; headers: Record<string, string> }> =>
      call('net.fetch', [{ ...options, stream: true }]),
  },

  settings: {
    get: (): Promise<AppSettings> => call<AppSettings>('settings.get'),
    set: (patch: {
      dock?: string[];
      defaultApps?: Record<string, string>;
      theme?: 'light' | 'dark' | 'system';
      wallpaper?: string | null;
      accent?: AccentName;
      pin?: string | null;
      language?: Language;
      user?: string;
      users?: string[];
      startup?: string[];
      dnd?: boolean;
      dndFrom?: string | null;
      dndTo?: string | null;
      lockAfterMinutes?: number;
      trashRetentionDays?: number;
      sessionApps?: string[];
      mutedApps?: string[];
      disabledApps?: string[];
    }): Promise<void> =>
      call<void>('settings.set', [patch]),
  },

  fs: {
    open: (target: string, flags: OpenFlags): Promise<number> =>
      call<number>('fs.open', [target, flags]),
    read: (fd: number, length: number, position?: number): Promise<Uint8Array> =>
      call<Uint8Array>('fs.read', position === undefined ? [fd, length] : [fd, length, position]),
    write: (fd: number, data: Uint8Array, position?: number): Promise<number> =>
      call<number>('fs.write', position === undefined ? [fd, data] : [fd, data, position]),
    close: (fd: number): Promise<void> => call<void>('fs.close', [fd]),
    stat: (target: string): Promise<Stat> => call<Stat>('fs.stat', [target]),
    readdir: (target: string): Promise<DirEntry[]> => call<DirEntry[]>('fs.readdir', [target]),
    mkdir: (target: string): Promise<void> => call<void>('fs.mkdir', [target]),
    unlink: (target: string): Promise<void> => call<void>('fs.unlink', [target]),
    rmdir: (target: string): Promise<void> => call<void>('fs.rmdir', [target]),
    rename: (from: string, to: string): Promise<void> => call<void>('fs.rename', [from, to]),
    watch: (target: string): Promise<void> => call<void>('fs.watch', [target]),
    unwatch: (target: string): Promise<void> => call<void>('fs.unwatch', [target]),
    statfs: (): Promise<StatFs> => call<StatFs>('fs.statfs'),
    sync: (): Promise<void> => call<void>('fs.sync'),

    readFile: async (target: string): Promise<Uint8Array> => {
      const handle = await call<number>('fs.open', [target, 'r']);
      try {
        return await readAll(handle);
      } finally {
        await call<void>('fs.close', [handle]);
      }
    },

    writeFile: (target: string, data: Uint8Array): Promise<void> => writeAll(target, data),

    readText: async (target: string): Promise<string> => {
      const bytes = await sys.fs.readFile(target);
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    },

    writeText: (target: string, text: string): Promise<void> =>
      writeAll(target, new TextEncoder().encode(text)),

    exists: async (target: string): Promise<boolean> => {
      try {
        await call<Stat>('fs.stat', [target]);
        return true;
      } catch (err) {
        if (err instanceof SysError && err.code === 'ENOENT') return false;
        throw err;
      }
    },
  },

  win: {
    setTitle: (title: string): Promise<void> => call<void>('win.setTitle', [title]),
  },

  dialog: {
    openFile: (options?: OpenFileOptions): Promise<string | null> =>
      call<string | null>('dialog.openFile', options === undefined ? [] : [options]),
    saveFile: (options?: SaveFileOptions): Promise<string | null> =>
      call<string | null>('dialog.saveFile', options === undefined ? [] : [options]),
    message: (options: MessageOptions): Promise<number> => call<number>('dialog.message', [options]),
  },

  time: {
    now: (): Promise<number> => call<number>('time.now'),
  },

  on(event: AppEventName, handler: (data: unknown) => void): () => void {
    let set = handlers.get(event);
    if (!set) {
      set = new Set();
      handlers.set(event, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  },
};

export const path = pathTools;
export { SysError };
export type {
  DirEntry,
  MessageOptions,
  OpenFileOptions,
  SaveFileOptions,
  Stat,
  StatFs,
} from '../shared/protocol';
