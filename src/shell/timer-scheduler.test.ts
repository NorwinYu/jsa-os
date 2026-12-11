import { describe, expect, it, vi } from 'vitest';
import type { Kernel } from '../kernel/kernel';
import { fireDueTimers } from './timers';

const makeKernel = (files: Record<string, string>) => {
  const written: Record<string, string> = {};
  const notified: { title: string; body: string }[] = [];
  const kernel = {
    vfs: {
      readFile: async (path: string) => {
        if (!(path in files)) throw new Error('ENOENT');
        return new TextEncoder().encode(files[path]);
      },
      writeFile: async (path: string, data: Uint8Array) => {
        written[path] = new TextDecoder().decode(data);
      },
    },
    notify: (pid: number, title: string, body: string) => {
      notified.push({ title, body });
    },
  } as unknown as Kernel;
  return { kernel, written, notified };
};

describe('fireDueTimers', () => {
  it('notifies and removes timers whose deadline passed', async () => {
    const now = 1_000_000;
    const file = JSON.stringify([
      { id: 1, label: '计时结束', body: '设定的 3 秒已经到了', at: now - 1000 },
      { id: 2, label: '计时结束', body: '设定的 1 分钟已经到了', at: now + 60_000 },
    ]);
    const { kernel, written, notified } = makeKernel({ '/home/.timers.json': file });
    const count = await fireDueTimers(kernel, now);
    expect(count).toBe(1);
    expect(notified).toEqual([{ title: '计时结束', body: '设定的 3 秒已经到了' }]);
    expect(JSON.parse(written['/home/.timers.json'] ?? '[]')).toHaveLength(1);
  });

  it('does nothing without due timers', async () => {
    const { kernel, notified } = makeKernel({
      '/home/.timers.json': JSON.stringify([{ id: 1, label: 'x', body: 'y', at: 10 }]),
    });
    expect(await fireDueTimers(kernel, 5)).toBe(0);
    expect(notified).toHaveLength(0);
  });
});
