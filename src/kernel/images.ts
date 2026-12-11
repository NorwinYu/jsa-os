import type { Image, Manifest } from '../shared/protocol';
import { SysError } from '../shared/errors';

/** Where the kernel reads images from (spec-kernel 8). */
export interface ImageSource {
  load(appId: string): Promise<Image>;        // ENOENT when the app is not installed
  list(): Promise<Manifest[]>;
  icon(appId: string): Promise<string>;       // the icon.svg text, for the Dock
}

const ID_PATTERN = /^[a-z0-9-]{1,32}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);

/** Check an untrusted manifest and return a typed copy (spec-kernel 4.6). */
export function validateManifest(raw: unknown): Manifest {
  if (!isRecord(raw)) throw new SysError('EINVAL', 'manifest must be an object');

  const { id, name, version, window, opens, permissions } = raw;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw new SysError('EINVAL', 'bad manifest.id');
  if (typeof name !== 'string' || name.length < 1 || name.length > 32) {
    throw new SysError('EINVAL', 'bad manifest.name');
  }
  if (typeof version !== 'string') throw new SysError('EINVAL', 'bad manifest.version');
  if (!isRecord(window)) throw new SysError('EINVAL', 'bad manifest.window');

  const width = window['width'];
  const height = window['height'];
  if (!isInt(width) || width <= 0 || !isInt(height) || height <= 0) {
    throw new SysError('EINVAL', 'bad manifest.window size');
  }
  const minWidth = window['minWidth'];
  const minHeight = window['minHeight'];
  if (minWidth !== undefined && (!isInt(minWidth) || minWidth <= 0)) {
    throw new SysError('EINVAL', 'bad manifest.window.minWidth');
  }
  if (minHeight !== undefined && (!isInt(minHeight) || minHeight <= 0)) {
    throw new SysError('EINVAL', 'bad manifest.window.minHeight');
  }

  let openList: string[] | undefined;
  if (opens !== undefined) {
    if (!Array.isArray(opens) || opens.some((e) => typeof e !== 'string' || !e.startsWith('.'))) {
      throw new SysError('EINVAL', 'bad manifest.opens');
    }
    openList = opens as string[];
  }

  let perms: Manifest['permissions'];
  if (permissions !== undefined) {
    if (!isRecord(permissions)) throw new SysError('EINVAL', 'bad manifest.permissions');
    const fs = permissions['fs'];
    const spawn = permissions['spawn'];
    if (fs !== undefined && (!Array.isArray(fs) || fs.some((p) => typeof p !== 'string' || !p.startsWith('/')))) {
      throw new SysError('EINVAL', 'bad manifest.permissions.fs');
    }
    if (spawn !== undefined && typeof spawn !== 'boolean') {
      throw new SysError('EINVAL', 'bad manifest.permissions.spawn');
    }
    perms = {
      fs: fs as string[] | undefined,
      spawn: spawn as boolean | undefined,
    };
  }

  return {
    id,
    name,
    version,
    window: {
      width,
      height,
      ...(minWidth === undefined ? {} : { minWidth }),
      ...(minHeight === undefined ? {} : { minHeight }),
    },
    opens: openList ?? [],
    permissions: { fs: perms?.fs ?? [], spawn: perms?.spawn ?? false },
  };
}

/** Cache of installed images; `list()` and `icon()` go through it too. */
export class StaticImageSource implements ImageSource {
  private readonly cache = new Map<string, Image>();

  constructor(private readonly baseUrl = '/images') {}

  async load(appId: string): Promise<Image> {
    if (!ID_PATTERN.test(appId)) throw new SysError('ENOENT', `no such app ${appId}`);
    const cached = this.cache.get(appId);
    if (cached) return cached;

    const manifestText = await this.fetchText(`${this.baseUrl}/${appId}/manifest.json`);
    if (manifestText === null) throw new SysError('ENOENT', `no such app ${appId}`);
    const manifest = validateManifest(JSON.parse(manifestText) as unknown);
    if (manifest.id !== appId) throw new SysError('EINVAL', 'manifest.id does not match the image');

    const js = await this.fetchText(`${this.baseUrl}/${appId}/main.js`);
    if (js === null) throw new SysError('ENOENT', `no code for app ${appId}`);
    const css = (await this.fetchText(`${this.baseUrl}/${appId}/style.css`)) ?? '';

    const image: Image = { manifest, js, css };
    this.cache.set(appId, image);
    return image;
  }

  async list(): Promise<Manifest[]> {
    const index = await this.fetchJson(`${this.baseUrl}/index.json`);
    if (!index || !Array.isArray(index['images'])) return [];
    const manifests: Manifest[] = [];
    for (const entry of index['images'] as unknown[]) {
      if (!isRecord(entry) || typeof entry['id'] !== 'string') continue;
      try {
        manifests.push((await this.load(entry['id'])).manifest);
      } catch {
        // A broken image must not break the Dock.
      }
    }
    return manifests;
  }

  async icon(appId: string): Promise<string> {
    const text = await this.fetchText(`${this.baseUrl}/${appId}/icon.svg`);
    if (text === null) throw new SysError('ENOENT', `no icon for app ${appId}`);
    return text;
  }

  /** Drop the cache after installing images. */
  invalidate(): void {
    this.cache.clear();
  }

  private async fetchText(url: string): Promise<string | null> {
    const res = await fetch(url);
    if (!res.ok) return null;
    return res.text();
  }

  private async fetchJson(url: string): Promise<Record<string, unknown> | null> {
    const text = await this.fetchText(url);
    if (text === null) return null;
    try {
      const parsed = JSON.parse(text) as unknown;
      return isRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
}
