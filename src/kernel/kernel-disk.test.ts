import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryDisk } from '../devices/disk';
import { Kernel } from './kernel';
import { DEFAULT_SETTINGS } from './settings';
import type { WindowHost } from './window-host';
import type { BootMessage, Manifest, ToContainer } from '../shared/protocol';

const HELLO: Manifest = {
  id: 'hello',
  name: 'Hello',
  version: '0.1.0',
  window: { width: 480, height: 360 },
  opens: ['.txt'],
  permissions: { fs: ['/home', '/tmp'], spawn: false },
};

const FILES: Record<string, string> = {
  '/images/index.json': JSON.stringify({ images: [{ id: 'hello', hash: 'h1' }] }),
  '/images/hello/manifest.json': JSON.stringify(HELLO),
  '/images/hello/main.js': 'export {}',
  '/images/hello/style.css': 'body{}',
  '/images/hello/icon.svg': '<svg/>',
};

class FakeHost implements WindowHost {
  createConsole(): void {}

  titles = new Map<number, string>();
  destroyWindow(): void {}
  createWindow(): void {}
  setTitle(pid: number, title: string): void {
    this.titles.set(pid, title);
  }
  focusWindow(): void {}
  contentOrigin(): { x: number; y: number } {
    return { x: 0, y: 0 };
  }
  dialogResult: string | number | null = 0;
  private deferred: ((value: string | number | null) => void)[] = [];

  showDialog(): Promise<string | number | null> {
    if (this.dialogResult === 'pending') {
      return new Promise((resolve) => this.deferred.push(resolve));
    }
    return Promise.resolve(this.dialogResult);
  }

  answerDialog(value: string | number | null): void {
    const next = this.deferred.shift();
    next?.(value);
  }

  get openDialogs(): number {
    return this.deferred.length;
  }
  showCrash(): void {}
  toggleInspector(): void {}
  toggleFullscreen(): void {}

  openSpotlight(): void {}

  tileActive(): void {}

  switchDesktop(): void {}

  moveActiveToDesktop(): void {}
  closeActive(): void {}
  minimizeActive(): void {}
  windowCount(): number {
    return 0;
  }
}

function attach(kernel: Kernel, pid: number): { port: MessagePort; next: () => Promise<ToContainer> } {
  let port: MessagePort | undefined;
  kernel.containerLoaded(pid, {
    postMessage: (_message: unknown, _origin: string, transfer: MessagePort[]) => {
      port = transfer[0];
    },
  } as unknown as Window);

  const queue: ToContainer[] = [];
  const waiters: ((value: ToContainer) => void)[] = [];
  (port as unknown as MessagePort | undefined)?.addEventListener('message', (event) => {
    const waiter = waiters.shift();
    if (waiter) waiter(event.data as ToContainer);
    else queue.push(event.data as ToContainer);
  });

  return {
    port: port as unknown as MessagePort,
    next: async () => {
      const queued = queue.shift();
      if (queued) return queued;
      return new Promise<ToContainer>((resolve) => waiters.push(resolve));
    },
  };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('Kernel with a disk', () => {
  let host: FakeHost;
  let kernel: Kernel;

  beforeEach(async () => {
    host = new FakeHost();
    vi.stubGlobal('fetch', async (url: string) => {
      const body = FILES[String(url).split('?')[0] as string];
      return body === undefined ? new Response('missing', { status: 404 }) : new Response(body, { status: 200 });
    });
    kernel = new Kernel({ disk: new MemoryDisk(512) });
    await kernel.boot(host);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('runs the full boot sequence and installs the images', async () => {
    const steps = kernel.bus
      .history()
      .filter((event) => event.type === 'boot.step')
      .map((event) => (event.data as { step: string }).step);

    expect(steps).toEqual(['devices', 'disk.open', 'fs.mount', 'fs.format', 'images.install', 'settings.load', 'shell.start']);

    const manifest = JSON.parse(await new TextDecoder().decode(await kernel.vfs.readFile('/apps/hello/manifest.json'))) as Manifest;
    expect(manifest.id).toBe('hello');
    expect(await kernel.vfs.exists('/system/images.json')).toBe(true);
    expect((await kernel.images.list()).map((image) => image.id)).toEqual(['hello']);
  });

  it('does not reformat a disk that is already formatted', async () => {
    const disk = new MemoryDisk(512);
    const first = new Kernel({ disk });
    await first.boot(host);
    await first.vfs.writeFile('/home/keep.txt', new TextEncoder().encode('keep'));
    await first.flush();

    const second = new Kernel({ disk });
    await second.boot(host);
    const steps = second.bus
      .history()
      .filter((event) => event.type === 'boot.step')
      .map((event) => (event.data as { step: string }).step);

    expect(steps).not.toContain('fs.format');
    expect(new TextDecoder().decode(await second.vfs.readFile('/home/keep.txt'))).toBe('keep');
  });

  it('serves fs syscalls from a container', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attach(kernel, pid);
    port.postMessage({ type: 'ready' });
    await sleep(20);

    port.postMessage({ type: 'syscall', id: 1, call: 'fs.open', args: ['/home/note.txt', 'w'] });
    const opened = await next();
    expect(opened).toMatchObject({ type: 'result', id: 1, ok: true });
    const fd = (opened as { value: number }).value;

    port.postMessage({ type: 'syscall', id: 2, call: 'fs.write', args: [fd, new Uint8Array([104, 105])] });
    expect(await next()).toMatchObject({ type: 'result', id: 2, ok: true, value: 2 });

    port.postMessage({ type: 'syscall', id: 3, call: 'fs.close', args: [fd] });
    expect(await next()).toMatchObject({ type: 'result', id: 3, ok: true });

    port.postMessage({ type: 'syscall', id: 4, call: 'fs.readdir', args: ['/home'] });
    const listed = await next();
    expect((listed as { value: { name: string }[] }).value.map((entry) => entry.name)).toContain('note.txt');

    expect(new TextDecoder().decode(await kernel.vfs.readFile('/home/note.txt'))).toBe('hi');
  });

  it('reports EACCES for paths outside the manifest', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attach(kernel, pid);
    port.postMessage({ type: 'ready' });
    await sleep(20);

    port.postMessage({ type: 'syscall', id: 1, call: 'fs.open', args: ['/system/images.json', 'r'] });
    expect(await next()).toMatchObject({ type: 'result', id: 1, ok: false, code: 'EACCES' });
  });

  it('sends fs.change to watchers', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attach(kernel, pid);
    port.postMessage({ type: 'ready' });
    await sleep(20);

    port.postMessage({ type: 'syscall', id: 1, call: 'fs.watch', args: ['/home'] });
    expect(await next()).toMatchObject({ type: 'result', id: 1, ok: true });

    await kernel.vfs.writeFile('/home/watched.txt', new Uint8Array(1));
    await sleep(30);
    const event = await next();
    expect(event).toMatchObject({ type: 'event', event: 'fs.change', data: { dir: '/home' } });
  });

  it('answers dialog.openFile with the chosen path and grants it', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attach(kernel, pid);
    port.postMessage({ type: 'ready' });
    await sleep(20);

    host.dialogResult = '/system/images.json';
    port.postMessage({ type: 'syscall', id: 1, call: 'dialog.openFile', args: [{ startDir: '/home' }] });
    const result = await next();
    expect(result).toMatchObject({ type: 'result', id: 1, ok: true, value: '/system/images.json' });

    const proc = kernel.procs.get(pid);
    expect(proc?.grants.has('/system/images.json')).toBe(true);

    port.postMessage({ type: 'syscall', id: 2, call: 'fs.open', args: ['/system/images.json', 'r'] });
    expect(await next()).toMatchObject({ type: 'result', id: 2, ok: true });
  });

  it('returns dialog paths in the caller virtual home for extra users', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attach(kernel, pid);
    port.postMessage({ type: 'ready' });
    await sleep(20);
    const proc = kernel.procs.get(pid);
    if (!proc) throw new Error('process missing');
    proc.home = '/users/anna';

    host.dialogResult = '/users/anna/文档/周报.txt';
    port.postMessage({ type: 'syscall', id: 1, call: 'dialog.openFile', args: [{ startDir: '/home' }] });
    expect(await next()).toMatchObject({ type: 'result', id: 1, ok: true, value: '/home/文档/周报.txt' });
    expect(proc.grants.has('/home/文档/周报.txt')).toBe(true);
  });

  it('reports EBUSY while another dialog is open and refuses bad options', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attach(kernel, pid);
    port.postMessage({ type: 'ready' });
    await sleep(20);

    host.dialogResult = 'pending';
    port.postMessage({ type: 'syscall', id: 1, call: 'dialog.openFile', args: [] });
    port.postMessage({ type: 'syscall', id: 2, call: 'dialog.saveFile', args: [] });
    const busy = await next();
    expect(busy).toMatchObject({ type: 'result', id: 2, ok: false, code: 'EBUSY' });
    host.answerDialog(null);
    expect(await next()).toMatchObject({ type: 'result', id: 1, ok: true, value: null });

    port.postMessage({ type: 'syscall', id: 3, call: 'dialog.openFile', args: [{ startDir: 'relative' }] });
    expect(await next()).toMatchObject({ type: 'result', id: 3, ok: false, code: 'EINVAL' });

    port.postMessage({ type: 'syscall', id: 4, call: 'dialog.saveFile', args: [{ extensions: ['txt'] }] });
    expect(await next()).toMatchObject({ type: 'result', id: 4, ok: false, code: 'EINVAL' });
  });

  it('validates fs syscall arguments', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attach(kernel, pid);
    port.postMessage({ type: 'ready' });
    await sleep(20);

    const call = async (id: number, name: string, args: unknown[]): Promise<unknown> => {
      port.postMessage({ type: 'syscall', id, call: name, args });
      return next();
    };

    expect(await call(1, 'fs.open', ['/home/x.txt', 'x'])).toMatchObject({ ok: false, code: 'EINVAL' });
    expect(await call(2, 'fs.read', [99, 10])).toMatchObject({ ok: false, code: 'EBADF' });
    expect(await call(3, 'fs.read', [3, 0])).toMatchObject({ ok: false, code: 'EBADF' });
    expect(await call(4, 'fs.write', [3, 'text'])).toMatchObject({ ok: false, code: 'EINVAL' });
    expect(await call(5, 'fs.rename', ['/home/a'])).toMatchObject({ ok: false, code: 'EINVAL' });
    expect(await call(6, 'fs.stat', [42])).toMatchObject({ ok: false, code: 'EINVAL' });
  });

  it('closes descriptors when the process exits so the file can be unlinked', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attach(kernel, pid);
    port.postMessage({ type: 'ready' });
    await sleep(20);

    port.postMessage({ type: 'syscall', id: 1, call: 'fs.open', args: ['/home/locked.txt', 'w'] });
    expect(await next()).toMatchObject({ type: 'result', id: 1, ok: true });

    kernel.exit(pid);
    await sleep(80);
    await expect(kernel.vfs.unlink(null, '/home/locked.txt')).resolves.toBeUndefined();
    expect(await kernel.vfs.exists('/home/locked.txt')).toBe(false);
  });

  it('guards app settings changes with the settings permission', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    attach(kernel, pid).port.postMessage({ type: 'ready' });
    await sleep(20);

    await expect(kernel.updateAppSettings(pid, { dock: ['hello'] })).rejects.toMatchObject({ code: 'EACCES' });

    const proc = kernel.procs.get(pid);
    if (!proc) throw new Error('process vanished');
    proc.manifest.permissions = { ...proc.manifest.permissions, settings: true };

    await expect(kernel.updateAppSettings(pid, { dock: ['nope'] })).rejects.toMatchObject({ code: 'EINVAL' });
    await expect(kernel.updateAppSettings(pid, { defaultApps: { '.png': 'hello' } })).rejects.toMatchObject({
      code: 'EINVAL',
    });
    await expect(kernel.updateAppSettings(pid, { dock: 'hello' })).rejects.toMatchObject({ code: 'EINVAL' });

    await expect(kernel.updateAppSettings(pid, { theme: 'blue' })).rejects.toMatchObject({ code: 'EINVAL' });
    await kernel.updateAppSettings(pid, { theme: 'system' });
    expect(kernel.settings.theme).toBe('system');
    expect(kernel.effectiveTheme()).toBe('light');

    await kernel.updateAppSettings(pid, {
      dock: ['hello', 'hello'],
      defaultApps: { '.txt': 'hello' },
      theme: 'dark',
    });
    expect(kernel.settings.dock).toEqual(['hello']);
    expect(kernel.settings.defaultApps).toEqual({ '.txt': 'hello' });
    expect(kernel.settings.theme).toBe('dark');

    // updateAppSettings flushes immediately, without waiting for the debounce.
    const text = new TextDecoder().decode(await kernel.vfs.readFile('/system/settings.json'));
    expect(text).toContain('"hello"');
    expect(text).toContain('.txt');
    expect(text).toContain('"theme": "dark"');
  });

  it('sends the current theme on boot and broadcasts changes', async () => {
    kernel.updateSettings({ theme: 'dark' });
    const pid = await kernel.spawn('hello', [], 0);

    let port: MessagePort | undefined;
    let boot: BootMessage | undefined;
    kernel.containerLoaded(pid, {
      postMessage: (message: unknown, _origin: string, transfer: MessagePort[]) => {
        boot = message as BootMessage;
        port = transfer[0];
      },
    } as unknown as Window);
    expect(boot?.theme).toBe('dark');

    const received: ToContainer[] = [];
    (port as unknown as MessagePort).addEventListener('message', (event) => {
      received.push((event as MessageEvent).data as ToContainer);
    });
    (port as unknown as MessagePort).postMessage({ type: 'ready' });
    await sleep(20);

    kernel.updateSettings({ theme: 'light' });
    await sleep(20);
    expect(received).toContainEqual(
      expect.objectContaining({
        type: 'event',
        event: 'theme.change',
        data: expect.objectContaining({ theme: 'light', accent: 'blue' }),
      }),
    );
  });

  it('persists settings through /system/settings.json', async () => {
    expect(kernel.settings.dock).toEqual(DEFAULT_SETTINGS.dock);
    kernel.updateSettings({ inspectorVisible: false });
    await kernel.saveSettings();

    const text = new TextDecoder().decode(await kernel.vfs.readFile('/system/settings.json'));
    expect(JSON.parse(text)).toMatchObject({ version: 1, inspectorVisible: false });
  });
});
