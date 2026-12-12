import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Kernel } from './kernel';
import type { WindowHost } from './window-host';
import type { ImageSource } from './images';
import type { Image, Manifest, ToContainer } from '../shared/protocol';
import { SysError } from '../shared/errors';

const HELLO: Manifest = {
  id: 'hello',
  name: 'Hello',
  version: '0.1.0',
  window: { width: 480, height: 360, minWidth: 240, minHeight: 160 },
  opens: [],
  permissions: { fs: ['/home', '/tmp'], spawn: false },
};

class FakeImages implements ImageSource {
  async load(appId: string): Promise<Image> {
    if (appId !== 'hello') throw new SysError('ENOENT', `no such app ${appId}`);
    return { manifest: HELLO, js: 'export {}', css: '' };
  }

  async list(): Promise<Manifest[]> {
    return [HELLO];
  }

  async icon(): Promise<string> {
    return '<svg/>';
  }
}

class FakeHost implements WindowHost {
  created: number[] = [];
  destroyed: number[] = [];
  titles = new Map<number, string>();
  focused: number[] = [];
  crashes: { name: string; message: string }[] = [];
  inspectorToggles = 0;
  fullscreenToggles = 0;
  private dialogs: ((value: number | string | null) => void)[] = [];

  createConsole(): void {}

  createWindow(pid: number): void {
    this.created.push(pid);
  }

  destroyWindow(pid: number): void {
    this.destroyed.push(pid);
  }

  setTitle(pid: number, title: string): void {
    this.titles.set(pid, title);
  }

  focusWindow(pid: number): void {
    this.focused.push(pid);
  }

  contentOrigin(): { x: number; y: number } {
    return { x: 100, y: 50 };
  }

  showDialog(): Promise<number | string | null> {
    return new Promise((resolve) => {
      this.dialogs.push(resolve);
    });
  }

  answerDialog(value: number | string | null): void {
    const resolve = this.dialogs.shift();
    resolve?.(value);
  }

  get openDialogs(): number {
    return this.dialogs.length;
  }

  showCrash(appName: string, message: string): void {
    this.crashes.push({ name: appName, message });
  }

  toggleInspector(): void {
    this.inspectorToggles += 1;
  }

  openSpotlight(): void {}

  tileActive(): void {}

  switchDesktop(): void {}

  moveActiveToDesktop(): void {}
  closeActive(): void {}
  minimizeActive(): void {}
  windowCount(): number {
    return 0;
  }

  toggleFullscreen(): void {
    this.fullscreenToggles += 1;
  }
}

type Mailbox = () => Promise<ToContainer>;

function attachContainer(kernel: Kernel, pid: number): { port: MessagePort; next: Mailbox; greeting: unknown } {
  let captured: { message: unknown; port: MessagePort } | null = null;
  const target = {
    postMessage: (message: unknown, _origin: string, transfer: MessagePort[]) => {
      captured = { message, port: transfer[0] as MessagePort };
    },
  };
  kernel.containerLoaded(pid, target as unknown as Window);
  if (!captured) throw new Error('the kernel did not send a boot message');
  const { message, port } = captured as { message: unknown; port: MessagePort };

  const queue: ToContainer[] = [];
  const waiters: ((value: ToContainer) => void)[] = [];
  port.onmessage = (event: MessageEvent) => {
    const waiter = waiters.shift();
    if (waiter) waiter(event.data as ToContainer);
    else queue.push(event.data as ToContainer);
  };

  const next: Mailbox = async () => {
    const queued = queue.shift();
    if (queued) return queued;
    return new Promise<ToContainer>((resolve) => waiters.push(resolve));
  };

  return { port, next, greeting: message };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function expectSilence(next: Mailbox, ms = 60): Promise<void> {
  const timeout = sleep(ms).then(() => 'silent' as const);
  const received = next().then(() => 'message' as const);
  const winner = await Promise.race([timeout, received]);
  expect(winner).toBe('silent');
}

describe('Kernel', () => {
  let host: FakeHost;
  let kernel: Kernel;

  beforeEach(async () => {
    host = new FakeHost();
    kernel = new Kernel({ images: new FakeImages() });
    await kernel.boot(host);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('emits the phase-1 boot steps', () => {
    const steps = kernel.bus
      .history()
      .filter((e) => e.type === 'boot.step')
      .map((e) => (e.data as { step: string }).step);
    expect(steps).toEqual(['devices', 'shell.start']);
  });

  it('validates audio tone requests and tolerates a headless device', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    expect(() => kernel.audioTone(pid, { frequency: 0, durationMs: 100 })).toThrowError(/frequency/);
    expect(() => kernel.audioTone(pid, { frequency: 440, durationMs: 1 })).toThrowError(/duration/);
    expect(() => kernel.audioTone(pid, { frequency: 440, durationMs: 100, type: 'noise' })).toThrowError(/type/);
    // No AudioContext under Vitest: the device reports that nothing played.
    expect(kernel.audioTone(pid, { frequency: 440, durationMs: 100 })).toEqual({ played: false });
    expect(() => kernel.audioGain(pid, 2)).toThrowError(/gain/);
    expect(kernel.audioGain(pid, 0.3)).toEqual({ gain: 0.3 });
  });

  it('keeps repetitive notifications out and caps noisy apps', () => {
    const seen: unknown[] = [];
    kernel.bus.subscribe((event) => {
      if (event.type === 'notify') seen.push(event.data);
    });
    for (let i = 0; i < 10; i += 1) kernel.notify(0, '重复', 'same');
    for (let i = 0; i < 8; i += 1) kernel.notify(0, `不同 ${i}`, 'body');
    // First identical message passes, one more distinct fits the four-per-minute cap.
    expect(seen).toHaveLength(4);
  });

  it('spawns a process, creates its window and reports ready', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    expect(pid).toBe(1);
    expect(host.created).toEqual([pid]);
    expect(kernel.procs.get(pid)?.state).toBe('starting');

    const { port, next, greeting } = attachContainer(kernel, pid);
    expect(greeting).toMatchObject({ type: 'boot', pid, appId: 'hello' });

    port.postMessage({ type: 'ready' });
    await sleep(10);
    expect(kernel.procs.get(pid)?.state).toBe('running');
    expect(kernel.bus.history().some((e) => e.type === 'proc.ready' && e.pid === pid)).toBe(true);

    await expectSilence(next);
  });

  it('charges scheduler and memory on spawn and frees them on kill', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    expect(kernel.scheduler.list().map((entry) => entry.pid)).toContain(pid);
    expect(kernel.memory.usage(pid)).toBeGreaterThan(0);
    kernel.kill(pid, 'killed');
    expect(kernel.scheduler.list().some((entry) => entry.pid === pid)).toBe(false);
    expect(kernel.memory.usage(pid)).toBe(0);
  });

  it('records denied operations for the security view', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    await expect(kernel.netFetch(pid, { url: 'https://example.com/' })).rejects.toMatchObject({ code: 'EACCES' });
    expect(kernel.denials.get(pid)?.count).toBe(1);
    expect(kernel.denials.get(pid)?.lastCall).toBe('net.fetch');
    kernel.kill(pid, 'killed');
  });

  it('rejects a missing application with ENOENT', async () => {
    await expect(kernel.spawn('missing', [], 0)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('answers time.now with a number', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attachContainer(kernel, pid);
    port.postMessage({ type: 'ready' });

    port.postMessage({ type: 'syscall', id: 1, call: 'time.now', args: [] });
    const result = await next();
    expect(result).toMatchObject({ type: 'result', id: 1, ok: true });
    expect(typeof (result as { value: unknown }).value).toBe('number');
    expect(kernel.bus.history().some((e) => e.type === 'sys.enter')).toBe(true);
  });

  it('sets the window title and truncates it to 200 characters', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attachContainer(kernel, pid);
    port.postMessage({ type: 'ready' });

    port.postMessage({ type: 'syscall', id: 1, call: 'win.setTitle', args: ['标题'] });
    expect(await next()).toMatchObject({ type: 'result', id: 1, ok: true });
    expect(host.titles.get(pid)).toBe('标题');

    port.postMessage({ type: 'syscall', id: 2, call: 'win.setTitle', args: ['x'.repeat(300)] });
    await next();
    expect(host.titles.get(pid)?.length).toBe(200);
  });

  it('reports ENOSYS for unknown calls and EINVAL for bad arguments', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attachContainer(kernel, pid);
    port.postMessage({ type: 'ready' });

    port.postMessage({ type: 'syscall', id: 1, call: 'nope', args: [] });
    expect(await next()).toMatchObject({ type: 'result', id: 1, ok: false, code: 'ENOSYS' });

    port.postMessage({ type: 'syscall', id: 2, call: 'win.setTitle', args: [123] });
    expect(await next()).toMatchObject({ type: 'result', id: 2, ok: false, code: 'EINVAL' });
  });

  it('ignores malformed syscall messages', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attachContainer(kernel, pid);
    port.postMessage({ type: 'ready' });
    await sleep(10);

    port.postMessage({ type: 'syscall', id: 'x', call: 'time.now', args: [] });
    port.postMessage({ type: 'syscall', id: 1, call: 42, args: [] });
    port.postMessage({ type: 'syscall', id: 2, call: 'time.now', args: 'nope' });
    port.postMessage({ type: 'syscall', id: 3, call: 'time.now' });

    await expectSilence(next);
  });

  it('serves one dialog at a time and returns EBUSY for the second', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attachContainer(kernel, pid);
    port.postMessage({ type: 'ready' });

    port.postMessage({ type: 'syscall', id: 1, call: 'dialog.message', args: [{ title: '保存？' }] });
    port.postMessage({ type: 'syscall', id: 2, call: 'dialog.message', args: [{ title: '再来一个' }] });

    const busy = await next();
    expect(busy).toMatchObject({ type: 'result', id: 2, ok: false, code: 'EBUSY' });
    expect(host.openDialogs).toBe(1);

    host.answerDialog(1);
    const answer = await next();
    expect(answer).toMatchObject({ type: 'result', id: 1, ok: true, value: 1 });
  });

  it('exits on proc.exit without replying and destroys the window', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attachContainer(kernel, pid);
    port.postMessage({ type: 'ready' });

    port.postMessage({ type: 'syscall', id: 1, call: 'proc.exit', args: [] });
    await sleep(20);

    expect(kernel.procs.get(pid)).toBeUndefined();
    expect(host.destroyed).toEqual([pid]);
    expect(kernel.bus.history().some((e) => e.type === 'proc.exit' && e.pid === pid)).toBe(true);
    await expectSilence(next);
  });

  it('kills a container that never becomes ready', async () => {
    vi.useFakeTimers();
    const pid = await kernel.spawn('hello', [], 0);
    attachContainer(kernel, pid);

    vi.advanceTimersByTime(10_000);
    expect(kernel.procs.get(pid)).toBeUndefined();
    expect(host.crashes).toHaveLength(1);
    expect(host.crashes[0]?.name).toBe('Hello');
  });

  it('kills a container that navigates away from the loader', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    attachContainer(kernel, pid);
    kernel.containerLoaded(pid, {} as unknown as Window);

    expect(kernel.procs.get(pid)).toBeUndefined();
    expect(host.crashes[0]?.message).toContain('容器');
  });

  it('routes close requests and focus changes to the app', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attachContainer(kernel, pid);
    port.postMessage({ type: 'ready' });
    await sleep(10);

    kernel.requestClose(pid);
    expect(await next()).toMatchObject({ type: 'event', event: 'win.closeRequest' });

    kernel.notifyFocus(pid, null);
    expect(await next()).toMatchObject({ type: 'event', event: 'win.focus' });

    kernel.notifyFocus(null, pid);
    expect(await next()).toMatchObject({ type: 'event', event: 'win.blur' });
  });

  it('forwards container input with the window offset', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port } = attachContainer(kernel, pid);
    port.postMessage({ type: 'ready' });
    await sleep(10);

    port.postMessage({
      type: 'input',
      input: { kind: 'pointer', phase: 'down', x: 10, y: 20 },
    });
    await sleep(20);

    const pointer = kernel.bus.history().find((e) => e.type === 'irq.pointer');
    expect(pointer?.data).toMatchObject({ x: 110, y: 70, source: 'container' });
    expect(host.focused).toEqual([pid]);
  });

  it('refuses proc.spawn without the spawn permission', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attachContainer(kernel, pid);
    port.postMessage({ type: 'ready' });

    port.postMessage({ type: 'syscall', id: 1, call: 'proc.spawn', args: ['hello'] });
    expect(await next()).toMatchObject({ type: 'result', id: 1, ok: false, code: 'EACCES' });
  });

  it('lets an app with permission spawn a child that inherits path grants', async () => {
    const parentManifest: Manifest = {
      ...HELLO,
      id: 'hello',
      permissions: { fs: ['/home'], spawn: true },
    };
    const images: ImageSource = {
      load: async (appId: string) => {
        if (appId !== 'hello') throw new SysError('ENOENT');
        return { manifest: parentManifest, js: '', css: '' };
      },
      list: async () => [parentManifest],
      icon: async () => '<svg/>',
    };
    const local = new Kernel({ images });
    await local.boot(host);

    const pid = await local.spawn('hello', [], 0);
    const { port, next } = attachContainer(local, pid);
    port.postMessage({ type: 'ready' });

    port.postMessage({ type: 'syscall', id: 1, call: 'proc.spawn', args: ['hello', ['/home/文档/a.txt', '/etc/passwd']] });
    const result = await next();
    expect(result).toMatchObject({ type: 'result', id: 1, ok: true });

    const created = (result as { value: number }).value;
    const child = local.procs.get(created);
    expect(child?.grants.has('/home/文档/a.txt')).toBe(true);
    expect(child?.grants.has('/etc/passwd')).toBe(false);
  });

  it('keeps the system clipboard and announces changes', async () => {
    const pid = await kernel.spawn('hello', [], 0);
    const { port, next } = attachContainer(kernel, pid);
    port.postMessage({ type: 'ready' });

    const events: string[] = [];
    kernel.bus.subscribe((event) => {
      if (event.type === 'clipboard.change') events.push((event.data as { text: string }).text);
    });

    port.postMessage({ type: 'syscall', id: 1, call: 'clipboard.write', args: ['hello clipboard'] });
    expect(await next()).toMatchObject({ type: 'result', id: 1, ok: true });
    expect(kernel.clipboardRead()).toBe('hello clipboard');

    port.postMessage({ type: 'syscall', id: 2, call: 'clipboard.read', args: [] });
    expect(await next()).toMatchObject({ type: 'result', id: 2, ok: true, value: 'hello clipboard' });

    // Writing the same text again must not announce a duplicate.
    port.postMessage({ type: 'syscall', id: 3, call: 'clipboard.write', args: ['hello clipboard'] });
    await next();
    expect(events).toEqual(['hello clipboard']);
  });
});
