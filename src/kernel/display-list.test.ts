import { describe, expect, it } from 'vitest';
import { DisplayCompositor } from './display-list';

const layer = (pid: number, z: number, x = 0, y = 0) => ({
  pid,
  appId: `app${pid}`,
  x,
  y,
  width: 100,
  height: 100,
  state: 'normal',
  z,
});

describe('DisplayCompositor', () => {
  it('counts only real changes as damage', () => {
    const compositor = new DisplayCompositor();
    compositor.sync([layer(1, 1)]);
    expect(compositor.list()[0]?.dirty).toBe(1);
    compositor.sync([layer(1, 1)]);
    expect(compositor.list()[0]?.dirty).toBe(1);
    compositor.sync([layer(1, 1, 20, 20)]);
    expect(compositor.list()[0]?.dirty).toBe(2);
  });

  it('orders layers by stacking order and drops closed windows', () => {
    const compositor = new DisplayCompositor();
    compositor.sync([layer(1, 1), layer(2, 5)]);
    expect(compositor.list().map((entry) => entry.pid)).toEqual([2, 1]);
    compositor.sync([layer(2, 5)]);
    expect(compositor.list().map((entry) => entry.pid)).toEqual([2]);
  });

  it('reports how many layers cover another one', () => {
    const compositor = new DisplayCompositor();
    compositor.sync([layer(1, 1), layer(2, 5, 10, 10), layer(3, 9, 200, 200)]);
    const byPid = new Map(compositor.list().map((entry) => [entry.pid, entry]));
    expect(byPid.get(1)?.covered).toBe(1);
    expect(byPid.get(2)?.covered).toBe(0);
    expect(compositor.pixels).toBe(30000);
  });
});
