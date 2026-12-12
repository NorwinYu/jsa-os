import { afterEach, describe, expect, it, vi } from 'vitest';
import { StaticImageSource, validateManifest } from './images';

const valid = {
  id: 'textedit',
  name: '文本编辑',
  version: '0.1.0',
  window: { width: 640, height: 480, minWidth: 320, minHeight: 200 },
  opens: ['.txt', '.md'],
  permissions: { fs: ['/home'], spawn: false, settings: true, net: ['example.com'], install: true, system: false },
};

describe('validateManifest', () => {
  it('accepts a valid manifest and fills in defaults', () => {
    const manifest = validateManifest({ id: 'hello', name: 'Hello', version: '1', window: { width: 400, height: 300 } });
    expect(manifest.opens).toEqual([]);
    expect(manifest.permissions).toEqual({ fs: [], spawn: false, settings: false, net: [], install: false, system: false });
    expect(manifest.window).toEqual({ width: 400, height: 300 });
  });

  it('keeps the optional fields it was given', () => {
    expect(validateManifest(valid)).toEqual(valid);
  });

  it('accepts and rejects net host patterns', () => {
    expect(validateManifest({ ...valid, permissions: { net: ['example.com', '*.openai.com'] } }).permissions?.net).toEqual([
      'example.com',
      '*.openai.com',
    ]);
    expect(() => validateManifest({ ...valid, permissions: { net: ['https://example.com'] } })).toThrowError(
      /permissions\.net/,
    );
    expect(() => validateManifest({ ...valid, permissions: { net: ['a b'] } })).toThrowError(/permissions\.net/);
  });

  it('rejects a bad id', () => {
    for (const id of ['Hello', 'a b', '', 'a'.repeat(33), 'héllo', 42]) {
      expect(() => validateManifest({ ...valid, id })).toThrowError(/manifest\.id/);
    }
  });

  it('rejects a bad name or version', () => {
    expect(() => validateManifest({ ...valid, name: '' })).toThrowError(/manifest\.name/);
    expect(() => validateManifest({ ...valid, name: 'x'.repeat(33) })).toThrowError(/manifest\.name/);
    expect(() => validateManifest({ ...valid, version: 1 })).toThrowError(/manifest\.version/);
  });

  it('rejects a bad window size', () => {
    expect(() => validateManifest({ ...valid, window: { width: 0, height: 100 } })).toThrowError(/window/);
    expect(() => validateManifest({ ...valid, window: { width: 100.5, height: 100 } })).toThrowError(/window/);
    expect(() => validateManifest({ ...valid, window: { width: 100, height: 100, minWidth: -1 } })).toThrowError(/minWidth/);
  });

  it('rejects malformed opens and permissions', () => {
    expect(() => validateManifest({ ...valid, opens: ['txt'] })).toThrowError(/opens/);
    expect(() => validateManifest({ ...valid, permissions: { fs: ['home'] } })).toThrowError(/permissions/);
    expect(() => validateManifest({ ...valid, permissions: { spawn: 'yes' } })).toThrowError(/permissions/);
    expect(() => validateManifest({ ...valid, permissions: { settings: 'yes' } })).toThrowError(/permissions/);
  });
});

describe('StaticImageSource', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const files: Record<string, string> = {
    '/images/index.json': JSON.stringify({ images: [{ id: 'hello', hash: 'abc' }] }),
    '/images/hello/manifest.json': JSON.stringify({
      id: 'hello',
      name: 'Hello',
      version: '1',
      window: { width: 400, height: 300 },
    }),
    '/images/hello/main.js': 'export {}',
    '/images/hello/style.css': 'body{}',
    '/images/hello/icon.svg': '<svg/>',
  };

  it('loads and caches an image', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      const body = files[url];
      return body === undefined
        ? new Response('missing', { status: 404 })
        : new Response(body, { status: 200 });
    });

    const source = new StaticImageSource();
    const image = await source.load('hello');
    expect(image.manifest.name).toBe('Hello');
    expect(image.js).toBe('export {}');
    expect(image.css).toBe('body{}');

    await source.load('hello');
    expect(calls.filter((url) => url.endsWith('main.js'))).toHaveLength(1);
  });

  it('reports a missing app with ENOENT and treats a bad id as missing', async () => {
    vi.stubGlobal('fetch', async () => new Response('missing', { status: 404 }));
    const source = new StaticImageSource();
    await expect(source.load('nope')).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(source.load('Bad Id')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('lists manifests and reads icons', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const body = files[url];
      return body === undefined
        ? new Response('missing', { status: 404 })
        : new Response(body, { status: 200 });
    });

    const source = new StaticImageSource();
    expect(await source.list()).toHaveLength(1);
    expect(await source.icon('hello')).toBe('<svg/>');
  });
});

import { DiskImageSource, installImages } from './images';
import type { Vfs } from './vfs';

/** A tiny in-memory Vfs for the image installer and the disk image source. */
class FakeVfs {
  readonly files = new Map<string, string>();
  readonly dirs = new Set<string>(['/', '/apps', '/system']);
  writes = 0;

  seed(path: string, text: string): void {
    this.files.set(path, text);
    const parts = path.split('/').filter(Boolean);
    parts.pop();
    let dir = '';
    for (const part of parts) {
      dir += '/' + part;
      this.dirs.add(dir);
    }
  }

  async exists(path: string): Promise<boolean> {
    return this.files.has(path) || this.dirs.has(path);
  }

  async mkdir(path: string): Promise<void> {
    if (this.dirs.has(path)) throw new Error('EEXIST');
    this.dirs.add(path);
  }

  async writeFile(path: string, data: Uint8Array): Promise<void> {
    this.writes += 1;
    this.seed(path, new TextDecoder().decode(data));
  }

  async readFile(path: string): Promise<Uint8Array> {
    const text = this.files.get(path);
    if (text === undefined) throw new Error('ENOENT');
    return new TextEncoder().encode(text);
  }

  async readdir(_ctx: unknown, path: string): Promise<{ name: string; type: 'file' | 'dir' }[]> {
    const prefix = path === '/' ? '/' : `${path}/`;
    const names = new Map<string, 'file' | 'dir'>();
    for (const file of this.files.keys()) {
      if (!file.startsWith(prefix)) continue;
      const rest = file.slice(prefix.length).split('/');
      names.set(rest[0] as string, rest.length > 1 ? 'dir' : 'file');
    }
    for (const dir of this.dirs) {
      if (!dir.startsWith(prefix) || dir === path) continue;
      const rest = dir.slice(prefix.length).split('/');
      names.set(rest[0] as string, rest.length > 1 ? 'dir' : 'dir');
    }
    return [...names].map(([name, type]) => ({ name, type }));
  }
}

describe('DiskImageSource', () => {
  it('loads an image from /apps', async () => {
    const vfs = new FakeVfs();
    vfs.seed('/apps/hello/manifest.json', JSON.stringify({ id: 'hello', name: 'Hello', version: '1', window: { width: 10, height: 10 } }));
    vfs.seed('/apps/hello/main.js', 'export {}');
    vfs.seed('/apps/hello/style.css', 'body{}');

    const source = new DiskImageSource(vfs as unknown as Vfs);
    const image = await source.load('hello');
    expect(image.manifest.id).toBe('hello');
    expect(image.js).toBe('export {}');
    expect(image.css).toBe('body{}');
  });

  it('reports a missing app and skips broken entries in list()', async () => {
    const vfs = new FakeVfs();
    vfs.seed('/apps/hello/manifest.json', JSON.stringify({ id: 'hello', name: 'Hello', version: '1', window: { width: 10, height: 10 } }));
    vfs.seed('/apps/broken/main.js', 'export {}');
    vfs.seed('/apps/hello/main.js', 'export {}');
    vfs.seed('/apps/hello/icon.svg', '<svg/>');

    const source = new DiskImageSource(vfs as unknown as Vfs);
    await expect(source.load('missing')).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await source.list()).map((manifest) => manifest.id)).toEqual(['hello']);
    expect(await source.icon('hello')).toBe('<svg/>');
  });
});

describe('installImages', () => {
  const files: Record<string, string> = {
    '/images/index.json': JSON.stringify({ images: [{ id: 'hello', hash: 'h1' }] }),
    '/images/hello/manifest.json': JSON.stringify({ id: 'hello', name: 'Hello', version: '1', window: { width: 10, height: 10 } }),
    '/images/hello/main.js': 'export {}',
    '/images/hello/style.css': 'body{}',
    '/images/hello/icon.svg': '<svg/>',
  };

  const fetcher = (async (input: URL | RequestInfo): Promise<Response> => {
    // Image URLs carry a ?v=<hash> cache-buster.
    const body = files[String(input).split('?')[0] as string];
    return body === undefined ? new Response('missing', { status: 404 }) : new Response(body, { status: 200 });
  }) as typeof fetch;

  it('installs changed images and records their hashes', async () => {
    const vfs = new FakeVfs();
    let flushes = 0;
    const cache = { flush: async () => void (flushes += 1) };

    expect(await installImages(cache, vfs as unknown as Vfs, '/images', fetcher)).toBe(true);
    expect(vfs.files.get('/apps/hello/manifest.json')).toContain('"hello"');
    expect(vfs.files.get('/apps/hello/main.js')).toBe('export {}');
    expect(vfs.files.get('/system/images.json')).toContain('"hello": "h1"');
    expect(flushes).toBe(1);
  });

  it('does nothing when the hashes match and the files are intact', async () => {
    const vfs = new FakeVfs();
    vfs.seed('/system/images.json', JSON.stringify({ hello: 'h1' }));
    vfs.seed('/apps/hello/manifest.json', files['/images/hello/manifest.json'] as string);
    vfs.seed('/apps/hello/main.js', 'export {}');
    vfs.seed('/apps/hello/icon.svg', '<svg/>');
    const before = vfs.writes;
    const cache = { flush: async () => {} };

    expect(await installImages(cache, vfs as unknown as Vfs, '/images', fetcher)).toBe(false);
    expect(vfs.writes).toBe(before);
  });

  it('repairs an install whose files were replaced by an error page', async () => {
    const vfs = new FakeVfs();
    vfs.seed('/system/images.json', JSON.stringify({ hello: 'h1' }));
    vfs.seed('/apps/hello/manifest.json', '<!doctype html><html></html>');
    const cache = { flush: async () => {} };

    expect(await installImages(cache, vfs as unknown as Vfs, '/images', fetcher)).toBe(true);
    expect(vfs.files.get('/apps/hello/manifest.json')).toContain('"hello"');
  });

  it('skips the step when the index cannot be fetched', async () => {
    const vfs = new FakeVfs();
    const cache = { flush: async () => {} };
    const failing = async (): Promise<Response> => new Response('nope', { status: 404 });

    expect(await installImages(cache, vfs as unknown as Vfs, '/images', failing)).toBe(false);
    expect(vfs.writes).toBe(0);
  });
});
