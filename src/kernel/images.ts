import type { Image, Manifest } from '../shared/protocol';
import { SysError } from '../shared/errors';
import type { Vfs } from './vfs';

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

  const { id, name, nameEn, version, window, opens, permissions, console: isConsole } = raw;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw new SysError('EINVAL', 'bad manifest.id');
  if (typeof name !== 'string' || name.length < 1 || name.length > 32) {
    throw new SysError('EINVAL', 'bad manifest.name');
  }
  if (typeof version !== 'string') throw new SysError('EINVAL', 'bad manifest.version');
  if (nameEn !== undefined && (typeof nameEn !== 'string' || nameEn.length < 1 || nameEn.length > 32)) {
    throw new SysError('EINVAL', 'bad manifest.nameEn');
  }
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
    const settings = permissions['settings'];
    const net = permissions['net'];
    const install = permissions['install'];
    const system = permissions['system'];
    if (fs !== undefined && (!Array.isArray(fs) || fs.some((p) => typeof p !== 'string' || !p.startsWith('/')))) {
      throw new SysError('EINVAL', 'bad manifest.permissions.fs');
    }
    if (spawn !== undefined && typeof spawn !== 'boolean') {
      throw new SysError('EINVAL', 'bad manifest.permissions.spawn');
    }
    if (settings !== undefined && typeof settings !== 'boolean') {
      throw new SysError('EINVAL', 'bad manifest.permissions.settings');
    }
    if (net !== undefined && (!Array.isArray(net) || net.some((h) => typeof h !== 'string' || h.length > 128 || /\s|\//.test(h)))) {
      throw new SysError('EINVAL', 'bad manifest.permissions.net');
    }
    if (install !== undefined && typeof install !== 'boolean') {
      throw new SysError('EINVAL', 'bad manifest.permissions.install');
    }
    if (system !== undefined && typeof system !== 'boolean') {
      throw new SysError('EINVAL', 'bad manifest.permissions.system');
    }
    perms = {
      system: system as boolean | undefined,
      fs: fs as string[] | undefined,
      spawn: spawn as boolean | undefined,
      settings: settings as boolean | undefined,
      net: net as string[] | undefined,
      install: install as boolean | undefined,
    };
  }

  return {
    id,
    name,
    ...(isConsole === true ? { console: true } : {}),
    ...(nameEn === undefined ? {} : { nameEn }),
    version,
    window: {
      width,
      height,
      ...(minWidth === undefined ? {} : { minWidth }),
      ...(minHeight === undefined ? {} : { minHeight }),
    },
    opens: openList ?? [],
    permissions: {
      fs: perms?.fs ?? [],
      spawn: perms?.spawn ?? false,
      settings: perms?.settings ?? false,
      net: perms?.net ?? [],
      install: perms?.install ?? false,
      system: perms?.system ?? false,
    },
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

/** Reads images from /apps on the virtual disk (spec-kernel 8). */
export class DiskImageSource implements ImageSource {
  constructor(private readonly vfs: Vfs) {}

  async load(appId: string): Promise<Image> {
    if (!ID_PATTERN.test(appId)) throw new SysError('ENOENT', `no such app ${appId}`);
    const base = `/apps/${appId}`;
    if (!(await this.vfs.exists(`${base}/manifest.json`))) throw new SysError('ENOENT', `no such app ${appId}`);

    const manifest = validateManifest(JSON.parse(await this.readText(`${base}/manifest.json`)) as unknown);
    if (manifest.id !== appId) throw new SysError('EINVAL', 'manifest.id does not match the directory');
    const js = await this.readText(`${base}/main.js`);
    const css = (await this.vfs.exists(`${base}/style.css`)) ? await this.readText(`${base}/style.css`) : '';
    return { manifest, js, css };
  }

  async list(): Promise<Manifest[]> {
    const manifests: Manifest[] = [];
    let entries: { name: string; type: string }[];
    try {
      entries = await this.vfs.readdir(null, '/apps');
    } catch {
      return [];
    }
    for (const entry of entries) {
      if (entry.type !== 'dir') continue;
      try {
        manifests.push((await this.load(entry.name)).manifest);
      } catch {
        // A broken image must not break the Dock.
      }
    }
    return manifests.sort((a, b) => a.id.localeCompare(b.id));
  }

  async icon(appId: string): Promise<string> {
    return this.readText(`/apps/${appId}/icon.svg`);
  }

  private async readText(path: string): Promise<string> {
    try {
      return new TextDecoder('utf-8', { fatal: false }).decode(await this.vfs.readFile(path));
    } catch (err) {
      if (err instanceof SysError) throw err;
      throw new SysError('ENOENT', `cannot read ${path}`);
    }
  }
}

export interface ImageIndexEntry {
  id: string;
  hash: string;
}

/**
 * Install every image whose hash changed (spec-storage 9.2).
 * Returns true when something was written.
 */
export async function installImages(
  cache: { flush(): Promise<void> },
  vfs: Vfs,
  baseUrl = '/images',
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  let index: { images?: ImageIndexEntry[] };
  try {
    const response = await fetcher(`${baseUrl}/index.json`);
    if (!response.ok) return false;
    index = (await response.json()) as { images?: ImageIndexEntry[] };
  } catch {
    return false;
  }
  if (!Array.isArray(index.images)) return false;

  const recordPath = '/system/images.json';
  let record: Record<string, string> = {};
  if (await vfs.exists(recordPath)) {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(await vfs.readFile(recordPath))) as unknown;
      if (isRecord(parsed)) {
        for (const [key, value] of Object.entries(parsed)) if (typeof value === 'string') record[key] = value;
      }
    } catch {
      record = {};
    }
  }

  let skip = new Set<string>();
  try {
    const disabled = JSON.parse(new TextDecoder().decode(await vfs.readFile('/system/disabled.json'))) as unknown;
    if (Array.isArray(disabled)) skip = new Set(disabled.filter((id): id is string => typeof id === 'string'));
  } catch {
    // No uninstalls recorded.
  }

  let installed = false;
  let recordChanged = false;

  // Apps that used to ship but were removed from the index must go away, so an
  // old profile cannot keep a retired image (and its Dock pin) forever. Store
  // apps are installed from the catalogue and must survive this cleanup.
  const shipped = new Set(index.images.map((image) => image.id));
  const trustedIndex = index.images.length >= 10;
  const storeIds = new Set<string>();
  try {
    const store = JSON.parse(new TextDecoder().decode(await vfs.readFile('/system/store/index.json'))) as {
      apps?: { id?: unknown }[];
    };
    for (const entry of store.apps ?? []) if (typeof entry.id === 'string') storeIds.add(entry.id);
  } catch {
    // No store catalogue yet.
  }
  for (const id of Object.keys(record)) {
    if (!trustedIndex || shipped.has(id) || storeIds.has(id)) continue;
    try {
      const removeTree = async (target: string): Promise<void> => {
        const stat = await vfs.stat(null, target);
        if (stat.type === 'dir') {
          for (const entry of await vfs.readdir(null, target)) await removeTree(`${target}/${entry.name}`);
          await vfs.rmdir(null, target);
        } else {
          await vfs.unlink(null, target);
        }
      };
      if (await vfs.exists(`/apps/${id}`)) await removeTree(`/apps/${id}`);
    } catch {
      // Best effort; the record entry still goes away.
    }
    delete record[id];
    recordChanged = true;
  }
  for (const image of index.images) {
    if (!isRecord(image) || typeof image.id !== 'string' || typeof image.hash !== 'string') continue;
    if (skip.has(image.id)) {
      if (image.id in record) {
        delete record[image.id];
        recordChanged = true;
      }
      continue;
    }
    if (record[image.id] === image.hash) {
      // Trust the hash, but repair installs damaged by an interrupted build.
      let intact = false;
      try {
        const raw = new TextDecoder().decode(await vfs.readFile(`/apps/${image.id}/manifest.json`));
        const icon = new TextDecoder().decode(await vfs.readFile(`/apps/${image.id}/icon.svg`));
        intact = validateManifest(JSON.parse(raw) as unknown).id === image.id && icon.trimStart().startsWith('<svg');
      } catch {
        intact = false;
      }
      if (intact) continue;
      delete record[image.id];
    }

    // A dev server may answer unknown paths with index.html; never install that as a manifest.
    let manifest: Manifest;
    // Cache-bust: a dev server may have cached an HTML fallback for an earlier 404.
    const version = `?v=${encodeURIComponent(image.hash)}`;
    try {
      const manifestResponse = await fetcher(`${baseUrl}/${image.id}/manifest.json${version}`);
      if (!manifestResponse.ok) continue;
      manifest = validateManifest((await manifestResponse.json()) as unknown);
      if (manifest.id !== image.id) continue;
    } catch {
      continue;
    }

    const dir = `/apps/${image.id}`;
    if (!(await vfs.exists(dir))) await vfs.mkdir(null, dir);
    await vfs.writeFile(`${dir}/manifest.json`, new TextEncoder().encode(JSON.stringify(manifest, null, 2)));
    for (const file of ['main.js', 'style.css', 'icon.svg']) {
      const response = await fetcher(`${baseUrl}/${image.id}/${file}${version}`);
      if (!response.ok) continue;
      await vfs.writeFile(`${dir}/${file}`, new Uint8Array(await response.arrayBuffer()));
    }
    record[image.id] = image.hash;
    installed = true;
  }

  if (installed || recordChanged) {
    await vfs.writeFile(recordPath, new TextEncoder().encode(JSON.stringify(record, null, 2) + '\n'));
    await cache.flush();
  }
  return installed;
}

/** Re-install a single built-in image that was removed from /apps. */
export async function restoreImage(
  cache: { flush(): Promise<void> },
  vfs: Vfs,
  appId: string,
  baseUrl = '/images',
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  if (!ID_PATTERN.test(appId)) throw new SysError('EINVAL', 'bad app id');
  // Built-in images live under /images; optional catalog packages under /store.
  let source = '';
  let manifest: Manifest | null = null;
  for (const base of [baseUrl, baseUrl === '/images' ? '/store' : '/images']) {
    const response = await fetcher(`${base}/${appId}/manifest.json`);
    if (!response.ok) continue;
    try {
      const parsed = validateManifest((await response.json()) as unknown);
      if (parsed.id === appId) {
        source = base;
        manifest = parsed;
        break;
      }
    } catch {
      // Try the next source.
    }
  }
  if (!source || !manifest) throw new SysError('ENOENT', `no image ${appId}`);

  const dir = `/apps/${appId}`;
  if (!(await vfs.exists(dir))) await vfs.mkdir(null, dir);
  for (const file of ['manifest.json', 'main.js', 'style.css', 'icon.svg']) {
    const fileResponse = await fetcher(`${source}/${appId}/${file}`);
    if (!fileResponse.ok) continue;
    await vfs.writeFile(`${dir}/${file}`, new Uint8Array(await fileResponse.arrayBuffer()));
  }
  await cache.flush();
  return true;
}

/** Copy the App Store's optional app packages into the disk (once per boot). */
export async function installStoreCatalog(
  cache: { flush(): Promise<void> },
  vfs: Vfs,
  baseUrl = '/store',
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  let index: { apps?: { id?: unknown }[] };
  try {
    const response = await fetcher(`${baseUrl}/index.json`);
    if (!response.ok) return false;
    index = (await response.json()) as { apps?: { id?: unknown }[] };
  } catch {
    return false;
  }
  if (!Array.isArray(index.apps)) return false;

  if (!(await vfs.exists('/system/store'))) await vfs.mkdir(null, '/system/store');
  await vfs.writeFile('/system/store/index.json', new TextEncoder().encode(JSON.stringify(index, null, 2) + '\n'));
  let wrote = false;
  for (const entry of index.apps) {
    if (!isRecord(entry) || typeof entry.id !== 'string') continue;
    const dir = `/system/store/${entry.id}`;
    if (!(await vfs.exists(dir))) await vfs.mkdir(null, dir);
    for (const file of ['manifest.json', 'main.js', 'style.css', 'icon.svg']) {
      const response = await fetcher(`${baseUrl}/${entry.id}/${file}`);
      if (!response.ok) continue;
      await vfs.writeFile(`${dir}/${file}`, new Uint8Array(await response.arrayBuffer()));
      wrote = true;
    }
  }
  if (wrote) await cache.flush();
  return wrote;
}
