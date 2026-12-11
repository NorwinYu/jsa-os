import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../shared/bus';
import type { Manifest } from '../shared/protocol';
import {
  MENUBAR_HEIGHT,
  WindowManager,
  clampPosition,
  resizeRect,
  type SavedRect,
} from './window-manager';

const MANIFEST: Manifest = {
  id: 'hello',
  name: 'Hello',
  version: '1',
  window: { width: 480, height: 360, minWidth: 240, minHeight: 160 },
  opens: [],
  permissions: { fs: [], spawn: false },
};

const SCREEN = { width: 1280, height: 800 };

describe('WindowManager', () => {
  let bus: EventBus;
  let manager: WindowManager;
  let focusCalls: [number | null, number | null][];
  let saved: { appId: string; rect: SavedRect }[];

  beforeEach(() => {
    bus = new EventBus();
    focusCalls = [];
    saved = [];
    manager = new WindowManager({
      bus,
      screen: SCREEN,
      hooks: {
        notifyFocus: (pid, previous) => focusCalls.push([pid, previous]),
        saveRect: (appId, rect) => saved.push({ appId, rect }),
      },
    });
  });

  it('centers a new window in the workspace and focuses it', () => {
    manager.createWindow(1, MANIFEST);

    const win = manager.get(1);
    expect(win?.state).toBe('normal');
    expect(win?.rect).toEqual({
      x: Math.round((SCREEN.width - 480) / 2),
      y: Math.round(MENUBAR_HEIGHT + (SCREEN.height - MENUBAR_HEIGHT - 72 - 360) / 2),
      width: 480,
      height: 360,
    });
    expect(manager.activePid).toBe(1);
    expect(focusCalls).toEqual([[1, null]]);
    expect(bus.history().some((e) => e.type === 'win.create' && e.pid === 1)).toBe(true);
  });

  it('cascades windows that would open at the same spot', () => {
    manager.createWindow(1, MANIFEST);
    manager.createWindow(2, MANIFEST);

    const first = manager.get(1)?.rect;
    const second = manager.get(2)?.rect;
    expect(second?.x).toBe((first?.x ?? 0) + 24);
    expect(second?.y).toBe((first?.y ?? 0) + 24);
  });

  it('keeps the window list sorted by pid', () => {
    manager.createWindow(3, { ...MANIFEST, id: 'b' });
    manager.createWindow(1, MANIFEST);
    manager.createWindow(2, MANIFEST);

    expect(manager.getState().windows.map((w) => w.pid)).toEqual([1, 2, 3]);
  });

  it('raises the focused window and notifies the kernel once', () => {
    manager.createWindow(1, MANIFEST);
    manager.createWindow(2, MANIFEST);
    focusCalls.length = 0;

    manager.focus(1);
    expect(manager.get(1)?.z).toBeGreaterThan(manager.get(2)?.z ?? 0);
    expect(focusCalls).toEqual([[1, 2]]);

    manager.focus(1);
    expect(focusCalls).toHaveLength(1);
  });

  it('saves the rect and focuses the next window when one closes', () => {
    manager.createWindow(1, MANIFEST);
    manager.createWindow(2, MANIFEST);
    manager.focus(1);
    focusCalls.length = 0;

    manager.destroyWindow(1);
    expect(saved[0]?.appId).toBe('hello');
    expect(manager.activePid).toBe(2);
    expect(focusCalls).toEqual([[2, 1]]);
    expect(bus.history().some((e) => e.type === 'win.move')).toBe(false);
  });

  it('clears the active window when the last one closes', () => {
    manager.createWindow(1, MANIFEST);
    focusCalls.length = 0;
    manager.destroyWindow(1);

    expect(manager.activePid).toBeNull();
    expect(focusCalls).toEqual([[null, 1]]);
  });

  it('minimizes, hides the window and restores it on focus', () => {
    manager.createWindow(1, MANIFEST);
    manager.minimize(1);

    expect(manager.get(1)?.state).toBe('minimized');
    expect(manager.displayRect(1)).toBeNull();
    expect(manager.activePid).toBeNull();

    manager.focus(1);
    expect(manager.get(1)?.state).toBe('normal');
    expect(manager.displayRect(1)).toEqual(manager.get(1)?.rect);
  });

  it('remembers that a minimized window was maximized', () => {
    manager.createWindow(1, MANIFEST);
    manager.toggleMaximize(1);
    manager.minimize(1);
    manager.focus(1);
    expect(manager.get(1)?.state).toBe('maximized');
  });

  it('fills the workspace when maximized', () => {
    manager.createWindow(1, MANIFEST);
    manager.toggleMaximize(1);
    expect(manager.get(1)?.state).toBe('maximized');
    expect(manager.displayRect(1)).toEqual({ x: 0, y: MENUBAR_HEIGHT, width: SCREEN.width, height: SCREEN.height - MENUBAR_HEIGHT - 72 });

    manager.toggleMaximize(1);
    expect(manager.get(1)?.state).toBe('normal');
  });

  it('reports the content origin below the titlebar', () => {
    manager.createWindow(1, MANIFEST);
    const rect = manager.get(1)?.rect;
    expect(manager.contentOrigin(1)).toEqual({ x: rect?.x, y: (rect?.y ?? 0) + MENUBAR_HEIGHT });
  });

  it('moves a window within the allowed range and emits win.move on commit', () => {
    manager.createWindow(1, MANIFEST);
    manager.move(1, -5000, -5000, false);
    expect(manager.get(1)?.rect.x).toBe(80 - 480);
    expect(manager.get(1)?.rect.y).toBe(MENUBAR_HEIGHT);

    manager.move(1, 0, 0, true);
    expect(manager.get(1)?.rect).toMatchObject({ x: 0, y: MENUBAR_HEIGHT });
    expect(bus.history().some((e) => e.type === 'win.move')).toBe(true);
    expect(saved.at(-1)?.appId).toBe('hello');
  });

  it('resizes with a minimum size and keeps the top below the menubar', () => {
    manager.createWindow(1, MANIFEST);
    manager.resize(1, { x: 0, y: 0, width: 100, height: 100 }, false);
    expect(manager.get(1)?.rect.width).toBe(240);
    expect(manager.get(1)?.rect.height).toBe(160);
  });

  it('re-clamps windows when the screen shrinks', () => {
    manager.createWindow(1, MANIFEST);
    manager.move(1, 1000, 700, false);

    manager.setScreen({ width: 800, height: 600 });
    const rect = manager.get(1)?.rect;
    expect(rect?.x).toBeLessThanOrEqual(800 - 80);
    expect(rect?.y).toBeLessThanOrEqual(600 - MENUBAR_HEIGHT);
    expect(rect?.width).toBeLessThanOrEqual(800);
  });

  it('renumbers z values before they run out', () => {
    manager.createWindow(1, MANIFEST);
    for (let i = 0; i < 8100; i += 1) manager.focus(1);
    const z = manager.get(1)?.z ?? 0;
    expect(z).toBeGreaterThanOrEqual(100);
    expect(z).toBeLessThanOrEqual(8000);
  });
});

describe('virtual desktops', () => {
  let bus: EventBus;
  let manager: WindowManager;

  beforeEach(() => {
    bus = new EventBus();
    manager = new WindowManager({
      bus,
      screen: SCREEN,
      hooks: { notifyFocus: () => undefined, saveRect: () => undefined },
    });
  });

  it('puts new windows on the active desktop and hides them when switching', () => {
    manager.createWindow(1, MANIFEST);
    expect(manager.get(1)?.desktop).toBe(1);
    expect(manager.getState().activeDesktop).toBe(1);

    manager.switchDesktop(2);
    expect(manager.getState().activeDesktop).toBe(2);
    expect(manager.getState().activePid).toBeNull();
    // The window keeps existing on desktop 1.
    expect(manager.get(1)?.desktop).toBe(1);

    manager.switchDesktop(1);
    expect(manager.getState().activeDesktop).toBe(1);
  });

  it('wraps around and moves a window to another desktop', () => {
    manager.createWindow(1, MANIFEST);
    manager.switchDesktop(0);
    expect(manager.getState().activeDesktop).toBe(3);

    manager.createWindow(2, MANIFEST);
    expect(manager.get(2)?.desktop).toBe(3);
    manager.moveToDesktop(2, 1);
    expect(manager.get(2)?.desktop).toBe(1);
    expect(manager.getState().activeDesktop).toBe(1);
  });
});

describe('clampPosition', () => {
  it('keeps 80px of the window on screen horizontally', () => {
    expect(clampPosition({ x: -9999, y: 0, width: 400, height: 300 }, SCREEN).x).toBe(-320);
    expect(clampPosition({ x: 9999, y: 0, width: 400, height: 300 }, SCREEN).x).toBe(SCREEN.width - 80);
  });

  it('keeps the titlebar between the menubar and the bottom edge', () => {
    expect(clampPosition({ x: 0, y: 0, width: 400, height: 300 }, SCREEN).y).toBe(MENUBAR_HEIGHT);
    expect(clampPosition({ x: 0, y: 10000, width: 400, height: 300 }, SCREEN).y).toBe(SCREEN.height - MENUBAR_HEIGHT);
  });
});

describe('resizeRect', () => {
  const start = { x: 100, y: 100, width: 400, height: 300 };

  it('keeps the opposite edge fixed', () => {
    expect(resizeRect(start, 'e', 50, 0, 240, 160)).toEqual({ x: 100, y: 100, width: 450, height: 300 });
    expect(resizeRect(start, 's', 0, -50, 240, 160)).toEqual({ x: 100, y: 100, width: 400, height: 250 });
    expect(resizeRect(start, 'w', 50, 0, 240, 160)).toEqual({ x: 150, y: 100, width: 350, height: 300 });
    expect(resizeRect(start, 'n', 0, 50, 240, 160)).toEqual({ x: 100, y: 150, width: 400, height: 250 });
  });

  it('stops at the minimum size', () => {
    const north = resizeRect(start, 'n', 0, 1000, 240, 160);
    expect(north.height).toBe(160);
    expect(north.y).toBe(400 - 160);

    const west = resizeRect(start, 'w', 1000, 0, 240, 160);
    expect(west.width).toBe(240);
    expect(west.x).toBe(500 - 240);
  });

  it('does not let the top edge enter the menubar', () => {
    const rect = resizeRect(start, 'n', 0, -500, 240, 160);
    expect(rect.y).toBe(MENUBAR_HEIGHT);
    expect(rect.height).toBe(100 + 300 - MENUBAR_HEIGHT);
  });
});
