import { describe, expect, it } from 'vitest';
import type { Kernel } from '../kernel/kernel';
import { loadSearchIndex } from './search-index';

interface FakeFile {
  type: 'file' | 'dir';
  data?: string;
}

const makeKernel = (files: Record<string, FakeFile>) => {
  const written: Record<string, string> = {};
  const kernel = {
    currentHome: () => '/home',
    fsVersion: () => 7,
    vfs: {
      stat: async (first: unknown, second?: unknown) => {
        const path = (second ?? first) as string;
        const entry = files[path];
        if (!entry) throw new Error('ENOENT ' + path);
        return { type: entry.type, size: entry.data?.length ?? 0 };
      },
      readdir: async (first: unknown, second?: unknown) => {
        const path = (second ?? first) as string;
        const prefix = path.endsWith('/') ? path : `${path}/`;
        const names = new Set<string>();
        for (const key of Object.keys(files)) {
          if (!key.startsWith(prefix)) continue;
          const rest = key.slice(prefix.length);
          if (rest === '' || rest.includes('/')) continue;
          names.add(rest);
        }
        return [...names].map((name) => ({ name, type: files[prefix + name]?.type ?? 'file' }));
      },
      readFile: async (first: unknown, second?: unknown) => {
        const path = (second ?? first) as string;
        const entry = files[path];
        if (!entry || entry.type !== 'file') throw new Error('ENOENT ' + path);
        return new TextEncoder().encode(entry.data ?? '');
      },
      writeFile: async (first: unknown, second: unknown) => {
        written[first as string] = new TextDecoder().decode(second as Uint8Array);
      },
    },
  } as unknown as Kernel;
  return { kernel, written };
};

describe('loadSearchIndex', () => {
  it('indexes files, text contents and app data', async () => {
    const { kernel } = makeKernel({
      '/home/文档': { type: 'dir' },
      '/home/文档/笔记.txt': { type: 'file', data: '里面有搜索关键字' },
      '/home/.reminders.json': { type: 'file', data: JSON.stringify([{ text: '提醒喝水' }]) },
      '/home/备忘录': { type: 'dir' },
      '/home/备忘录/想法.txt': { type: 'file', data: 'x' },
    });
    const items = await loadSearchIndex(kernel, (id) => id);
    const paths = items.filter((item) => item.kind === 'file').map((item) => item.detail);
    expect(paths).toContain('/home/文档/笔记.txt');
    expect(paths).toContain('/home/备忘录/想法.txt');
    const noteText = items.find((item) => item.detail === '/home/文档/笔记.txt')?.text;
    expect(noteText).toContain('搜索关键字');
    expect(items.some((item) => item.kind === 'content' && item.title === '提醒喝水')).toBe(true);
    expect(items.some((item) => item.kind === 'content' && item.appId === 'notes' && item.title === '想法')).toBe(true);
  });

  it('writes the index and reuses it while the epoch is unchanged', async () => {
    const { kernel, written } = makeKernel({ '/home/a.txt': { type: 'file', data: 'hello' } });
    const first = await loadSearchIndex(kernel, (id) => id);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(written['/home/.search-index.json']).toBeTruthy();
    const second = await loadSearchIndex(kernel, (id) => id);
    expect(second).toEqual(first);
  });
});
