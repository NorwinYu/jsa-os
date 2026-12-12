import type { Bus } from '../shared/bus';
import type { KeyReport, PointerReport, Shortcut } from '../shared/protocol';

/** The input device cannot reference the kernel, so the kernel supplies callbacks. */
export interface InputHooks {
  contentOrigin(pid: number): { x: number; y: number };
  focusWindow(pid: number): void;
  toggleInspector(): void;
  toggleFullscreen(): void;
  openSpotlight(): void;
  tileActive(zone: 'left' | 'right' | 'max'): void;
  switchDesktop(delta: number): void;
  moveActiveToDesktop(delta: number): void;
  closeActive(): void;
  minimizeActive(): void;
}

/** Shortcuts the loader must swallow before the app sees them (spec-kernel 3.3). */
export const GLOBAL_SHORTCUTS: readonly Shortcut[] = [
  { code: 'KeyM', ctrl: true, alt: true, shift: false, meta: false },
  { code: 'KeyM', ctrl: false, alt: false, shift: false, meta: true },
  { code: 'KeyW', ctrl: false, alt: false, shift: false, meta: true },
  { code: 'KeyW', ctrl: true, alt: false, shift: false, meta: false },
  { code: 'KeyF', ctrl: true, alt: true, shift: false, meta: false },
  { code: 'Space', ctrl: true, alt: false, shift: true, meta: false },
  { code: 'ArrowLeft', ctrl: false, alt: true, shift: true, meta: false },
  { code: 'ArrowRight', ctrl: false, alt: true, shift: true, meta: false },
  { code: 'ArrowUp', ctrl: false, alt: true, shift: true, meta: false },
  { code: 'BracketLeft', ctrl: false, alt: true, shift: true, meta: false },
  { code: 'BracketRight', ctrl: false, alt: true, shift: true, meta: false },
  { code: 'ArrowLeft', ctrl: true, alt: true, shift: true, meta: false },
  { code: 'ArrowRight', ctrl: true, alt: true, shift: true, meta: false },
];

function matches(report: KeyReport, code: string): boolean {
  return (
    report.code === code &&
    report.ctrl &&
    report.alt &&
    !report.shift &&
    !report.meta
  );
}

/**
 * Two input paths converge here: events captured on the main page and events
 * reported by a container (spec-kernel 3.2).
 */
export class InputDevice {
  private pendingMove: PointerReport | null = null;
  private moveScheduled = false;

  constructor(
    private readonly bus: Bus,
    private readonly hooks: InputHooks,
  ) {}

  key(report: KeyReport, source: 'shell' | 'container', pid: number): void {
    this.bus.emit('irq.key', pid, { code: report.code, down: report.down, source });
    if (!report.down) return;
    if (matches(report, 'KeyM')) this.hooks.toggleInspector();
    else if (matches(report, 'KeyF')) this.hooks.toggleFullscreen();
    else if ((report.meta || report.ctrl) && !report.alt && !report.shift && report.code === 'KeyW') {
      this.hooks.closeActive();
    } else if ((report.meta || report.ctrl) && !report.alt && !report.shift && report.code === 'KeyM') {
      this.hooks.minimizeActive();
    } else if (report.code === 'Space' && report.ctrl && report.shift && !report.alt && !report.meta) {
      this.hooks.openSpotlight();
    } else if (report.alt && report.shift && report.ctrl && !report.meta) {
      if (report.code === 'ArrowLeft') this.hooks.moveActiveToDesktop(-1);
      else if (report.code === 'ArrowRight') this.hooks.moveActiveToDesktop(1);
    } else if (report.alt && report.shift && !report.ctrl && !report.meta) {
      if (report.code === 'ArrowLeft') this.hooks.tileActive('left');
      else if (report.code === 'ArrowRight') this.hooks.tileActive('right');
      else if (report.code === 'ArrowUp') this.hooks.tileActive('max');
      else if (report.code === 'BracketLeft') this.hooks.switchDesktop(-1);
      else if (report.code === 'BracketRight') this.hooks.switchDesktop(1);
    }
  }

  pointer(report: PointerReport, source: 'shell' | 'container', pid: number): void {
    let x = report.x;
    let y = report.y;
    if (source === 'container') {
      const origin = this.hooks.contentOrigin(pid);
      x += origin.x;
      y += origin.y;
    }

    const emit = (): void => {
      this.bus.emit('irq.pointer', pid, { phase: report.phase, x, y, source });
      if (source === 'container' && report.phase === 'down') this.hooks.focusWindow(pid);
    };

    if (report.phase !== 'move') {
      emit();
      return;
    }

    // At most one move event per animation frame.
    this.pendingMove = { ...report, x, y };
    if (this.moveScheduled) return;
    this.moveScheduled = true;
    const flush = (): void => {
      this.moveScheduled = false;
      const pending = this.pendingMove;
      this.pendingMove = null;
      if (!pending) return;
      this.bus.emit('irq.pointer', pid, { phase: 'move', x: pending.x, y: pending.y, source });
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(flush);
    else flush();
  }
}
