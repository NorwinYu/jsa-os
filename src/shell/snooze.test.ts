import { describe, expect, it } from 'vitest';
import type { Kernel } from '../kernel/kernel';
import { fireSnoozed } from './snooze';

const makeKernel = (file: string) => {
  const written: string[] = [];
  const notified: { title: string; body: string }[] = [];
  const kernel = {
    vfs: {
      readFile: async () => new TextEncoder().encode(file),
      writeFile: async (_path: string, data: Uint8Array) => {
        written.push(new TextDecoder().decode(data));
      },
    },
    notify: (_pid: number, title: string, body: string) => notified.push({ title, body }),
  } as unknown as Kernel;
  return { kernel, written, notified };
};

describe('fireSnoozed', () => {
  it('re-posts due notifications and keeps future ones', async () => {
    const now = 1_000_000;
    const { kernel, written, notified } = makeKernel(
      JSON.stringify([
        { id: 1, title: 'due', body: 'a', at: now - 1 },
        { id: 2, title: 'later', body: 'b', at: now + 60_000 },
      ]),
    );
    expect(await fireSnoozed(kernel, now)).toBe(1);
    expect(notified).toEqual([{ title: 'due', body: 'a' }]);
    expect(JSON.parse(written[0] ?? '[]')).toHaveLength(1);
  });
});
