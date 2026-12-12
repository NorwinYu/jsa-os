import { SysError } from '../shared/errors';
import { normalize } from '../shared/path';
import type { OpenFileOptions, SaveFileOptions } from '../shared/protocol';
import type { Process } from './process';
import type { Kernel } from './kernel';

export type SyscallResult = unknown;
export type SyscallHandler = (proc: Process, args: unknown[]) => SyscallResult | Promise<SyscallResult>;

const MAX_ARGS = 16;
const MAX_TITLE = 200;

function argString(args: unknown[], index: number, name: string): string {
  const value = args[index];
  if (typeof value !== 'string') throw new SysError('EINVAL', `${name} must be a string`);
  return value;
}

function argInt(args: unknown[], index: number, name: string): number {
  const value = args[index];
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new SysError('EINVAL', `${name} must be an integer`);
  }
  return value;
}

/** Arrays from the container belong to another realm, so `instanceof` is not enough. */
function isBytes(value: unknown): value is Uint8Array {
  return (
    value instanceof Uint8Array ||
    (ArrayBuffer.isView(value) && Object.prototype.toString.call(value) === '[object Uint8Array]')
  );
}

function optionalNumber(args: unknown[], index: number, name: string): number | undefined {
  const value = args[index];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new SysError('EINVAL', `${name} must be a number`);
  }
  return value;
}

function stringArray(value: unknown, name: string, max: number): string[] {
  if (!Array.isArray(value)) throw new SysError('EINVAL', `${name} must be an array`);
  if (value.length > max) throw new SysError('EINVAL', `${name} has too many items`);
  if (value.some((item) => typeof item !== 'string')) {
    throw new SysError('EINVAL', `${name} must contain strings`);
  }
  return value as string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function messageOptions(raw: unknown): { title: string; message?: string; buttons?: string[]; kind?: 'info' | 'warning' | 'error' } {
  if (!isRecord(raw)) throw new SysError('EINVAL', 'dialog.message options must be an object');
  const title = raw['title'];
  if (typeof title !== 'string' || title.length === 0) throw new SysError('EINVAL', 'title is required');

  const message = raw['message'];
  if (message !== undefined && typeof message !== 'string') throw new SysError('EINVAL', 'message must be a string');

  const buttons = raw['buttons'];
  let buttonList: string[] | undefined;
  if (buttons !== undefined) {
    buttonList = stringArray(buttons, 'buttons', 3);
    if (buttonList.length === 0) throw new SysError('EINVAL', 'buttons must not be empty');
  }

  const kind = raw['kind'];
  if (kind !== undefined && kind !== 'info' && kind !== 'warning' && kind !== 'error') {
    throw new SysError('EINVAL', 'bad kind');
  }

  return { title, ...(message === undefined ? {} : { message }), ...(buttonList === undefined ? {} : { buttons: buttonList }), ...(kind === undefined ? {} : { kind }) };
}

function pathOption(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value.startsWith('/')) throw new SysError('EINVAL', `${key} must be an absolute path`);
  return value;
}

function extensionOption(raw: Record<string, unknown>): string[] | undefined {
  const value = raw['extensions'];
  if (value === undefined) return undefined;
  const list = stringArray(value, 'extensions', 32);
  if (list.some((item) => !item.startsWith('.'))) throw new SysError('EINVAL', 'extensions must start with a dot');
  return list.map((item) => item.toLowerCase());
}

function openFileOptions(raw: unknown): OpenFileOptions {
  if (raw === undefined) return {};
  if (!isRecord(raw)) throw new SysError('EINVAL', 'options must be an object');
  const title = raw['title'];
  if (title !== undefined && typeof title !== 'string') throw new SysError('EINVAL', 'title must be a string');
  const startDir = pathOption(raw, 'startDir');
  const extensions = extensionOption(raw);
  return {
    ...(title === undefined ? {} : { title }),
    ...(startDir === undefined ? {} : { startDir }),
    ...(extensions === undefined ? {} : { extensions }),
  };
}

function saveFileOptions(raw: unknown): SaveFileOptions {
  const base = openFileOptions(raw);
  if (raw === undefined) return base;
  const defaultName = (raw as Record<string, unknown>)['defaultName'];
  if (defaultName !== undefined && typeof defaultName !== 'string') {
    throw new SysError('EINVAL', 'defaultName must be a string');
  }
  return { ...base, ...(defaultName === undefined ? {} : { defaultName }) };
}

/** Build the syscall table. Handlers validate their own arguments (spec-kernel 5.1). */
export function createSyscalls(kernel: Kernel): Map<string, SyscallHandler> {
  const table = new Map<string, SyscallHandler>();

  table.set('time.now', () => Date.now());

  table.set('win.setTitle', (proc, args) => {
    const title = argString(args, 0, 'title');
    kernel.host.setTitle(proc.pid, title.slice(0, MAX_TITLE));
    return undefined;
  });

  table.set('dialog.message', async (proc, args) => {
    const options = messageOptions(args[0]);
    if (proc.dialogOpen) throw new SysError('EBUSY', 'a dialog is already open');
    proc.dialogOpen = true;
    try {
      return await kernel.host.showDialog(proc.pid, { kind: 'message', options });
    } finally {
      proc.dialogOpen = false;
    }
  });

  const ownedTty = (proc: Process, id: unknown): number => {
    const value = typeof id === 'number' ? id : -1;
    const allowed = kernel.ttyOwners.get(value) === proc.pid || kernel.ttyClients.get(value) === proc.pid;
    if (!allowed) throw new SysError('EACCES', 'tty is not yours');
    return value;
  };

  table.set('settings.switchProfile', async (proc, args) => {
    const name = argString(args, 0, 'user');
    if (proc.manifest.permissions?.settings !== true) throw new SysError('EACCES', 'this app may not change settings');
    await kernel.switchProfile(name);
    return undefined;
  });

  table.set('system.reload', (proc) => {
    kernel.bus.emit('system.reload', proc.pid, {});
    return undefined;
  });

  table.set('clipboard.write', (proc, args) => {
    kernel.clipboardWrite(proc.pid, argString(args, 0, 'text'));
    return undefined;
  });

  table.set('clipboard.read', () => kernel.clipboardRead());

  table.set('proc.list', () =>
    kernel.procs.list().map((proc) => ({
      pid: proc.pid,
      appId: proc.appId,
      state: proc.state,
      calls: proc.syscallCount,
      files: proc.fds.size,
      startedAt: proc.startedAt,
      cpuMs: kernel.scheduler.list().find((entry) => entry.pid === proc.pid)?.cpuMs ?? 0,
      memory: kernel.memory.usage(proc.pid),
    })),
  );

  table.set('notify', (proc, args) => {
    const title = argString(args, 0, 'title').slice(0, 120);
    const body = args[1] === undefined ? '' : argString(args, 1, 'body').slice(0, 400);
    kernel.notify(proc.pid, title, body);
    return undefined;
  });

  table.set('tty.alloc', async (proc) => {
    const tty = kernel.ttys.alloc();
    kernel.memory.charge(proc.pid, 16 * 1024 + tty.framebufferBytes, `tty:${tty.id}`);
    kernel.ttyOwners.set(tty.id, proc.pid);
    return tty.id;
  });

  table.set('tty.write', async (proc, args) => {
    const id = ownedTty(proc, args[0]);
    const text = argString(args, 1, 'text');
    kernel.ttys.get(id).write(text);
    return undefined;
  });

  table.set('tty.read', async (proc, args) => kernel.ttys.get(ownedTty(proc, args[0])).read());

  table.set('tty.readInput', async (proc, args) => kernel.ttys.get(ownedTty(proc, args[0])).readInput());

  table.set('tty.input', async (proc, args) => {
    const id = ownedTty(proc, args[0]);
    kernel.ttys.get(id).feedInput(argString(args, 1, 'text'));
    return undefined;
  });

  table.set('tty.size', async (proc, args) => kernel.ttys.get(ownedTty(proc, args[0])).size());

  table.set('tty.resize', async (proc, args) => {
    const id = ownedTty(proc, args[0]);
    const cols = typeof args[1] === 'number' ? args[1] : 0;
    const rows = typeof args[2] === 'number' ? args[2] : 0;
    const tty = kernel.ttys.get(id);
    const before = tty.framebufferBytes;
    tty.resize(cols, rows);
    const delta = tty.framebufferBytes - before;
    if (delta > 0) kernel.memory.charge(proc.pid, delta, `tty:${id}`);
    return undefined;
  });

  table.set('tty.snapshot', async (proc, args) => kernel.ttys.get(ownedTty(proc, args[0])).snapshot());

  table.set('tty.free', async (proc, args) => {
    const id = ownedTty(proc, args[0]);
    kernel.ttyOwners.delete(id);
    kernel.memory.release(proc.pid, `tty:${id}`);
    kernel.ttys.free(id);
    return undefined;
  });

  table.set('proc.spawn', async (proc, args) => {
    const appId = argString(args, 0, 'appId');
    const spawnArgs = args[1] === undefined ? [] : stringArray(args[1], 'args', MAX_ARGS);
    if (proc.manifest.permissions?.spawn !== true) throw new SysError('EACCES', 'spawn is not permitted');
    return kernel.spawn(appId, spawnArgs, proc.pid);
  });

  table.set('proc.kill', (proc, args) => {
    const system = proc.manifest.permissions?.system === true;
    if (!system && proc.manifest.permissions?.spawn !== true) throw new SysError('EACCES', 'spawn is not permitted');
    const pid = argInt(args, 0, 'pid');
    kernel.kill(pid, 'killed');
    return undefined;
  });

  table.set('proc.exit', (proc, args) => {
    const code = optionalNumber(args, 0, 'code') ?? 0;
    kernel.exit(proc.pid, code);
    return undefined;
  });

  table.set('proc.open', async (proc, args) => {
    const path = argString(args, 0, 'path');
    if (proc.manifest.permissions?.spawn !== true) throw new SysError('EACCES', 'spawn is not permitted');
    return kernel.openPath(proc.pid, path);
  });

  // ---- files -----------------------------------------------------------

  table.set('fs.open', async (proc, args) => {
    const path = argString(args, 0, 'path');
    const flags = args[1];
    if (flags !== 'r' && flags !== 'r+' && flags !== 'w' && flags !== 'a') {
      throw new SysError('EINVAL', 'flags must be r, r+, w or a');
    }
    const fd = await kernel.vfs.open(proc, path, flags);
    kernel.memory.charge(proc.pid, 16 * 1024, `fd:${fd}`);
    return fd;
  });

  table.set('fs.read', (proc, args) =>
    kernel.vfs.read(proc, argInt(args, 0, 'fd'), argInt(args, 1, 'length'), optionalNumber(args, 2, 'position')),
  );

  table.set('fs.write', (proc, args) => {
    const fd = argInt(args, 0, 'fd');
    const data = args[1];
    if (!isBytes(data)) throw new SysError('EINVAL', 'data must be a Uint8Array');
    return kernel.vfs.write(proc, fd, data, optionalNumber(args, 2, 'position'));
  });

  table.set('fs.close', (proc, args) => kernel.vfs.close(proc, argInt(args, 0, 'fd')));

  table.set('fs.stat', (proc, args) => kernel.vfs.stat(proc, argString(args, 0, 'path')));

  table.set('fs.readdir', (proc, args) => kernel.vfs.readdir(proc, argString(args, 0, 'path')));

  table.set('fs.mkdir', (proc, args) => kernel.vfs.mkdir(proc, argString(args, 0, 'path')));

  table.set('fs.unlink', (proc, args) => kernel.vfs.unlink(proc, argString(args, 0, 'path')));

  table.set('fs.rmdir', (proc, args) => kernel.vfs.rmdir(proc, argString(args, 0, 'path')));

  table.set('fs.rename', (proc, args) =>
    kernel.vfs.rename(proc, argString(args, 0, 'from'), argString(args, 1, 'to')),
  );

  table.set('fs.watch', (proc, args) => kernel.vfs.watch(proc, argString(args, 0, 'path')));

  table.set('fs.unwatch', (proc, args) => {
    kernel.vfs.unwatch(proc, argString(args, 0, 'path'));
    return undefined;
  });

  table.set('dialog.openFile', async (proc, args) => {
    const options = openFileOptions(args[0]);
    if (proc.dialogOpen) throw new SysError('EBUSY', 'a dialog is already open');
    proc.dialogOpen = true;
    const home = proc.home ?? '/home';
    const startDir = options.startDir?.startsWith('/home')
      ? home + options.startDir.slice('/home'.length)
      : options.startDir;
    try {
      const result = await kernel.host.showDialog(proc.pid, {
        kind: 'openFile',
        options: { ...options, ...(startDir === undefined ? {} : { startDir }) },
        home,
      });
      if (typeof result === 'string') {
        const virtual =
          home !== '/home' && result.startsWith(`${home}/`) ? `/home${result.slice(home.length)}` : result;
        proc.grants.add(normalize(virtual));
        return virtual;
      }
      return result;
    } finally {
      proc.dialogOpen = false;
    }
  });

  table.set('dialog.saveFile', async (proc, args) => {
    const options = saveFileOptions(args[0]);
    if (proc.dialogOpen) throw new SysError('EBUSY', 'a dialog is already open');
    proc.dialogOpen = true;
    try {
      const home = proc.home ?? '/home';
      const startDir = options.startDir?.startsWith('/home')
        ? home + options.startDir.slice('/home'.length)
        : options.startDir;
      const result = await kernel.host.showDialog(proc.pid, {
        kind: 'saveFile',
        options: { ...options, ...(startDir === undefined ? {} : { startDir }) },
        home,
      });
      if (typeof result === 'string') {
        const virtual =
          home !== '/home' && result.startsWith(`${home}/`) ? `/home${result.slice(home.length)}` : result;
        proc.grants.add(normalize(virtual));
        return virtual;
      }
      return result;
    } finally {
      proc.dialogOpen = false;
    }
  });

  table.set('settings.get', (proc) => {
    if (proc.manifest.permissions?.settings !== true) {
      throw new SysError('EACCES', 'this app may not read settings');
    }
    return kernel.getAppSettings();
  });

  table.set('system.info', () => ({
    screen: { width: kernel.screenSize.width, height: kernel.screenSize.height },
    windows: kernel.host.windowCount(),
    processes: kernel.procs.list().length,
    uptimeMs: Date.now() - kernel.bootedAt,
  }));

  table.set('memory.get', async () => kernel.memoryReport());
  table.set('memory.setLimit', async (proc, args) => {
    if (proc.manifest.permissions?.system !== true) throw new SysError('EACCES', 'system permission required');
    return kernel.setMemoryLimit(args[0]);
  });
  table.set('audio.tone', async (proc, args) => kernel.audioTone(proc.pid, args[0]));
  table.set('audio.gain', async (proc, args) => kernel.audioGain(proc.pid, args[0]));
  table.set('audio.stop', async (proc) => kernel.audioStop(proc.pid));
  table.set('net.ping', async (proc, args) => kernel.netPing(proc.pid, args[0]));
  table.set('net.fetch', async (proc, args) => kernel.netFetch(proc.pid, args[0]));

  table.set('images.install', async (proc, args) => kernel.installApp(proc.pid, args[0]));
  table.set('images.restore', async (proc, args) => kernel.restoreApp(proc.pid, args[0]));

  table.set('images.list', () => kernel.images.list());

  table.set('settings.set', async (proc, args) => {
    await kernel.updateAppSettings(proc.pid, args[0]);
    return null;
  });

  table.set('fs.statfs', () => kernel.vfs.statfs());

  table.set('log.list', () => kernel.logs.slice(-200));

  table.set('disk.cache', () => {
    const stats = kernel.cache?.stats();
    return stats ?? { cached: 0, dirty: 0, hits: 0, misses: 0, lastFlushCount: 0 };
  });

  table.set('fs.sync', () => kernel.vfs.sync());

  return table;
}

/** One-line argument summary for `sys.enter` (spec-kernel 2.3). */
export function summarizeArgs(args: readonly unknown[]): string {
  const parts = args.map((arg) => {
    if (typeof arg === 'string') {
      const text = arg.length > 40 ? arg.slice(0, 40) + '…' : arg;
      return `"${text}"`;
    }
    if (arg === null || arg === undefined) return String(arg);
    if (typeof arg === 'number' || typeof arg === 'boolean') return String(arg);
    if (arg instanceof Uint8Array) return `<${arg.length} bytes>`;
    if (Array.isArray(arg)) return `[${arg.length} items]`;
    if (typeof arg === 'object') return '{…}';
    return String(arg);
  });
  const summary = parts.join(', ');
  return summary.length > 120 ? summary.slice(0, 120) : summary;
}
