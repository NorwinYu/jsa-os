import { EventBus, type Bus } from '../shared/bus';
import { SysError } from '../shared/errors';
import type {
  BootMessage,
  Image,
  KeyReport,
  PointerReport,
  ToContainer,
  ToKernel,
} from '../shared/protocol';
import { Clock } from '../devices/clock';
import { GLOBAL_SHORTCUTS, InputDevice } from '../devices/input';
import { StaticImageSource, validateManifest, type ImageSource } from './images';
import { LOADER_HTML } from './loader';
import { Processes, type Process } from './process';
import { computeGrants } from './permissions';
import { createSyscalls, summarizeArgs, type SyscallHandler } from './syscalls';
import type { WindowHost } from './window-host';

const START_TIMEOUT_MS = 10_000;

export interface KernelOptions {
  images?: ImageSource;
  bus?: Bus;
}

/**
 * The kernel lives on the main page. It owns the process table, the syscall
 * dispatch and the devices, and talks to the shell through WindowHost.
 *
 * Phase 1 runs without a disk: `images.install`, `fs.mount`, `disk.open` and
 * `settings.load` are skipped and images come from `StaticImageSource`.
 */
export class Kernel {
  readonly bus: Bus;
  readonly procs = new Processes();
  readonly images: ImageSource;
  readonly input: InputDevice;
  readonly clock: Clock;

  slow = { enabled: false, delayMs: 300 };

  private hostImpl: WindowHost | null = null;
  private readonly syscalls: Map<string, SyscallHandler>;
  private readonly imagesByPid = new Map<number, Image>();
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly attached = new Set<number>();
  private nextPid = 1;

  constructor(options: KernelOptions = {}) {
    this.bus = options.bus ?? new EventBus();
    this.images = options.images ?? new StaticImageSource();

    this.input = new InputDevice(this.bus, {
      contentOrigin: (pid) => this.host.contentOrigin(pid),
      focusWindow: (pid) => this.host.focusWindow(pid),
      toggleInspector: () => this.host.toggleInspector(),
      toggleFullscreen: () => this.host.toggleFullscreen(),
    });

    this.clock = new Clock(this.bus, () => {
      // Phase 2 hooks the disk flush in here.
    });

    this.syscalls = createSyscalls(this);
  }

  get host(): WindowHost {
    if (!this.hostImpl) throw new Error('kernel.boot() has not run yet');
    return this.hostImpl;
  }

  /** spec-kernel 9. Phase 1 runs the device and shell steps only. */
  async boot(host: WindowHost): Promise<void> {
    this.hostImpl = host;
    this.step('devices');
    this.step('shell.start');
    this.clock.start();
  }

  private step(name: string): void {
    this.bus.emit('boot.step', 0, { step: name });
  }

  /** spec-kernel 4.3. Resolves with the pid; the container loads asynchronously. */
  async spawn(appId: string, args: string[], parentPid: number): Promise<number> {
    const image = await this.images.load(appId);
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
      grants: computeGrants(parent, args),
      watches: new Set(),
      dialogOpen: false,
      syscallCount: 0,
      startedAt: Date.now(),
    };

    this.imagesByPid.set(pid, image);
    this.procs.add(proc);
    this.bus.emit('proc.spawn', pid, { appId, args });
    this.host.createWindow(pid, manifest);

    const timer = setTimeout(() => {
      this.kill(pid, 'crashed', '应用启动超时');
    }, START_TIMEOUT_MS);
    this.timers.set(pid, timer);

    return pid;
  }

  /** spec-kernel 4.3 step 5: the iframe is in the DOM and can receive the boot message. */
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
        return;
      case 'loadError': {
        const text = typeof message.message === 'string' ? message.message : '未知错误';
        this.kill(proc.pid, 'crashed', text);
        return;
      }
      case 'input':
        this.onInput(proc.pid, message.input);
        return;
      case 'syscall':
        void this.dispatch(proc, message);
        return;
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
    try {
      const handler = this.syscalls.get(call);
      if (!handler) throw new SysError('ENOSYS', `no syscall named ${call}`);
      value = await handler(proc, args);
    } catch (err) {
      if (err instanceof SysError) {
        failure = err;
      } else {
        console.error('syscall failed', call, err);
        failure = new SysError('EIO', String(err));
      }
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
    this.imagesByPid.delete(pid);
    this.attached.delete(pid);
    proc.watches.clear();
    proc.dialogOpen = false;
    proc.fds.clear();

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

  private sendEvent(proc: Process, event: 'win.closeRequest' | 'win.focus' | 'win.blur' | 'fs.change', data: unknown): void {
    this.post(proc, { type: 'event', event, data });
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

export type { WindowHost };
