import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryDisk } from '../devices/disk';
import { Kernel } from './kernel';
import type { WindowHost } from './window-host';
import type { Manifest, ToContainer } from '../shared/protocol';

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
  showDialog(): Promise<number> {
    return Promise.resolve(0);
  }
  showCrash(): void {}
  toggleInspector(): void {}
  toggleFullscreen(): void {}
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
      const body = FILES[url];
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

  it('persists settings through /system/settings.json', async () => {
    expect(kernel.settings.dock).toEqual(['files', 'textedit', 'paint']);
    kernel.updateSettings({ inspectorVisible: false });
    await kernel.saveSettings();

    const text = new TextDecoder().decode(await kernel.vfs.readFile('/system/settings.json'));
    expect(JSON.parse(text)).toMatchObject({ version: 1, inspectorVisible: false });
  });
});
