import { describe, expect, it } from 'vitest';
import type { Kernel } from '../kernel/kernel';
import { cleanTrash } from './trash-cleaner';

const makeKernel = (entries: { stored: string; at: number }[]) => {
  const removed: string[] = [];
  const written: string[] = [];
  const kernel = {
    vfs: {
      readFile: async () => new TextEncoder().encode(JSON.stringify(entries)),
      unlink: async (_ctx: unknown, path: string) => {
        removed.push(path);
      },
      writeFile: async (_path: string, data: Uint8Array) => {
        written.push(new TextDecoder().decode(data));
      },
    },
  } as unknown as Kernel;
  return { kernel, removed, written };
};

describe('cleanTrash', () => {
  it('removes entries older than the retention window', async () => {
    const day = 24 * 60 * 60 * 1000;
    const now = 1_000 * day;
    const { kernel, removed, written } = makeKernel([
      { stored: '1-old.txt', at: now - 40 * day },
      { stored: '2-new.txt', at: now - 2 * day },
    ]);
    expect(await cleanTrash(kernel, 30, now)).toBe(1);
    expect(removed).toEqual(['/home/.trash/1-old.txt']);
    const kept = JSON.parse(written[0] ?? '[]') as { stored: string }[];
    expect(kept.map((item) => item.stored)).toEqual(['2-new.txt']);
  });

  it('keeps everything when retention is zero', async () => {
    const { kernel, removed } = makeKernel([{ stored: 'a', at: 0 }]);
    expect(await cleanTrash(kernel, 0, 1_000_000)).toBe(0);
    expect(removed).toHaveLength(0);
  });
});
