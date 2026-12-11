import { afterEach, describe, expect, it, vi } from 'vitest';
import { StaticImageSource, validateManifest } from './images';

const valid = {
  id: 'textedit',
  name: '文本编辑',
  version: '0.1.0',
  window: { width: 640, height: 480, minWidth: 320, minHeight: 200 },
  opens: ['.txt', '.md'],
  permissions: { fs: ['/home'], spawn: false },
};

describe('validateManifest', () => {
  it('accepts a valid manifest and fills in defaults', () => {
    const manifest = validateManifest({ id: 'hello', name: 'Hello', version: '1', window: { width: 400, height: 300 } });
    expect(manifest.opens).toEqual([]);
    expect(manifest.permissions).toEqual({ fs: [], spawn: false });
    expect(manifest.window).toEqual({ width: 400, height: 300 });
  });

  it('keeps the optional fields it was given', () => {
    expect(validateManifest(valid)).toEqual(valid);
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
