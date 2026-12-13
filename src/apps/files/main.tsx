import { useEffect, useMemo, useRef, useState } from 'react';
import { documentLanguage, tr } from '../../shared/i18n';
import { createZip, readZip } from './zip';
import { createRoot } from 'react-dom/client';
import { path, sys, SysError } from '@js-anything/sdk';
import type { DirEntry } from '@js-anything/sdk';
import { IMAGE_EXTENSIONS, imageKind, imageMime, isImageName } from '../../shared/image-utils';
import { renderMarkdown } from './markdown';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

const SIDEBAR: { key: string; path: string }[] = [
  { key: 'fm.personal', path: '/home' },
  { key: 'fm.documents', path: '/home/文档' },
  { key: 'fm.pictures', path: '/home/图片' },
  { key: 'fm.apps', path: '/apps' },
  { key: 'fm.disk', path: '/' },
];

const PROTECTED = new Set(['/', '/apps', '/home', '/system', '/tmp']);

const ERROR_TEXT: Record<string, string> = {
  ENOENT: t('fm.notFound'),
  EEXIST: t('fm.exists'),
  EACCES: t('fm.noAccess'),
  ENOSPC: t('fm.noSpace'),
  ENOTEMPTY: t('fm.notEmpty'),
  EBUSY: t('fm.busy'),
  ENAMETOOLONG: t('fm.nameTooLong'),
  ENOTDIR: t('fm.notDir'),
  EISDIR: t('fm.isDir'),
};

type SortKey = 'name' | 'mtime' | 'size' | 'kind';

function formatDate(ms: number): string {
  const date = new Date(ms);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} ${hh}:${mm}`;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function kindOf(entry: DirEntry): string {
  if (entry.type === 'dir') return t('fm.folder');
  const extension = path.extname(entry.name);
  if (extension === '.txt' || extension === '.md') return t('fm.text');
  const image = imageKind(entry.name);
  if (image) return image;
  if (extension === '.json') return 'JSON';
  return t('fm.document');
}

/** File-type glyphs: folder, text, image, code and a generic document. */
function FileKindIcon({ name, type }: { name: string; type: string }) {
  if (type === 'dir') {
    return (
      <svg className="fm-kind" width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M1.5 4a1 1 0 0 1 1-1h3.2l1.2 1.4h6.6a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V4Z" fill="#f5b73c" />
        <path d="M1.5 6h13" stroke="#e2a120" />
      </svg>
    );
  }
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  const image = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext);
  const text = ext === 'txt' || ext === 'md';
  const code = ['json', 'js', 'ts', 'tsx', 'css', 'html', 'htm'].includes(ext);
  return (
    <svg className="fm-kind" width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3.5 1.5h6l3 3v10h-9v-13Z" fill="#f7f7fa" stroke="rgba(0,0,0,0.22)" />
      <path d="M9.5 1.5v3h3" fill="#e3e3e8" stroke="rgba(0,0,0,0.18)" />
      {image ? (
        <path d="M5 11.5 7 9l1.4 1.6L10 8.5l1 3H5Z" fill="#bf5af2" />
      ) : code ? (
        <path d="m6 7.5-1.5 1.5L6 10.5M10 7.5 11.5 9 10 10.5" stroke="#0a84ff" strokeWidth="1.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      ) : text ? (
        <path d="M5 8h6M5 10h6M5 12h4" stroke="#9a9aa0" strokeWidth="1.1" strokeLinecap="round" />
      ) : null}
    </svg>
  );
}

function describe(err: unknown): string {
  if (err instanceof SysError) return `${ERROR_TEXT[err.code] ?? t('fm.failed')}${documentLanguage() === 'en' ? ' (' + err.code + ')' : '（' + err.code + '）'}`;
  return t('fm.failed');
}

const join = (dir: string, name: string): string => (dir === '/' ? `/${name}` : `${dir}/${name}`);

/** Keep a 140x76 menu inside the window (spec-ui 7.5). */
function clampMenu(x: number, y: number, name: string | null): { x: number; y: number; name: string | null } {
  const width = 150;
  const height = name ? 84 : 60;
  return {
    x: Math.max(4, Math.min(x, window.innerWidth - width)),
    y: Math.max(4, Math.min(y, window.innerHeight - height)),
    name,
  };
}

function App() {
  const [recentOpen, setRecentOpen] = useState(false);
  const [recent, setRecent] = useState<{ path: string; name: string }[]>([]);
  const [tabDrag, setTabDrag] = useState<number | null>(null);
  const [tabs, setTabs] = useState<{ key: number; cwd: string; history: string[]; index: number }[]>([
    { key: 1, cwd: '/home', history: ['/home'], index: 0 },
  ]);
  const [activeTab, setActiveTab] = useState(1);
  const active = tabs.find((tab) => tab.key === activeTab) ?? tabs[0] ?? { key: 1, cwd: '/home', history: ['/home'], index: 0 };
  const cwd = active.cwd;
  const history = active.history;
  const historyIndex = active.index;
  const updateActive = (patch: Partial<(typeof tabs)[number]>): void => {
    setTabs((previous) => previous.map((tab) => (tab.key === active.key ? { ...tab, ...patch } : tab)));
  };
  const setCwd = (next: string): void => updateActive({ cwd: next });
  const [entries, setEntries] = useState<DirEntry[]>([]);

  const clearRecent = async (): Promise<void> => {
    setRecent([]);
    await sys.fs.writeText('/home/最近文档.json', JSON.stringify([], null, 2)).catch(() => undefined);
  };

  const forgetRecent = async (target: string): Promise<void> => {
    const next = recent.filter((item) => item.path !== target);
    setRecent(next);
    await sys.fs
      .writeText('/home/最近文档.json', JSON.stringify(next.map((item) => item.path), null, 2))
      .catch(() => undefined);
  };

  const loadRecent = async (): Promise<void> => {
    try {
      const list = JSON.parse(await sys.fs.readText('/home/最近文档.json')) as string[];
      const paths = Array.isArray(list) ? list.filter((item) => typeof item === 'string').slice(0, 8) : [];
      setRecent(
        paths.map((path) => ({
          path,
          name: path.slice(path.lastIndexOf('/') + 1),
        })),
      );
    } catch {
      setRecent([]);
    }
  };
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<{
    name: string;
    path: string;
    kind: 'text' | 'markdown' | 'image' | 'dir';
    text?: string;
    url?: string;
    size?: number;
    mtime?: number;
  } | null>(null);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [showHidden, setShowHidden] = useState(false);
  const viewLoaded = useRef(false);

  useEffect(() => {
    void (async () => {
      try {
        const raw = JSON.parse(await sys.fs.readText('/home/.files-view.json')) as Partial<{
          sortKey: SortKey;
          sortDir: number;
          showHidden: boolean;
        }>;
        if (raw.sortKey === 'name' || raw.sortKey === 'mtime' || raw.sortKey === 'size') setSortKey(raw.sortKey);
        if (raw.sortDir === 1 || raw.sortDir === -1) setSortDir(raw.sortDir);
        if (typeof raw.showHidden === 'boolean') setShowHidden(raw.showHidden);
      } catch {
        // First run.
      } finally {
        viewLoaded.current = true;
      }
    })();
  }, []);

  useEffect(() => {
    if (!viewLoaded.current) return;
    void sys.fs
      .writeText('/home/.files-view.json', JSON.stringify({ sortKey, sortDir, showHidden }, null, 2))
      .catch(() => undefined);
  }, [sortKey, sortDir, showHidden]);
  const [filter, setFilter] = useState('');
  const filterRef = useRef<HTMLInputElement | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [bulk, setBulk] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<{ mode: 'copy' | 'cut'; paths: string[] } | null>(null);
  const thumbCache = useRef<Map<string, string>>(new Map());
  const [renaming, setRenaming] = useState<{ original: string; value: string } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; name: string | null } | null>(null);
  const [cols, setCols] = useState<{ date: number; size: number; kind: number }>({ date: 130, size: 80, kind: 70 });
  const colsRef = useRef(cols);
  colsRef.current = cols;

  useEffect(() => {
    void (async () => {
      try {
        const raw = JSON.parse(await sys.fs.readText('/home/.files-columns.json')) as Partial<{
          date: number;
          size: number;
          kind: number;
        }>;
        const clamp = (value: unknown, fallback: number): number =>
          typeof value === 'number' && Number.isFinite(value) ? Math.min(260, Math.max(48, Math.round(value))) : fallback;
        setCols({ date: clamp(raw.date, 130), size: clamp(raw.size, 80), kind: clamp(raw.kind, 70) });
      } catch {
        // First run: keep the defaults.
      }
    })();
  }, []);

  const startColumnResize = (name: 'date' | 'size' | 'kind', event: React.PointerEvent<HTMLSpanElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startW = cols[name];
    let latest = startW;
    const onMove = (move: PointerEvent): void => {
      const next = Math.min(260, Math.max(48, Math.round(startW + move.clientX - startX)));
      latest = next;
      setCols((previous) => ({ ...previous, [name]: next }));
    };
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const next = { ...colsRef.current, [name]: latest };
      void sys.fs.writeText('/home/.files-columns.json', JSON.stringify(next, null, 2)).catch(() => undefined);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  const [openWith, setOpenWith] = useState<{
    name: string;
    extension: string;
    defaultId: string | null;
    apps: { id: string; name: string }[];
  } | null>(null);
  const [dragNames, setDragNames] = useState<string[]>([]);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const [free, setFree] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const renamingBusy = useRef(false);
  const cancelRename = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);

  const openWithMenu = async (name: string): Promise<void> => {
    const extension = path.extname(name);
    const apps: { id: string; name: string }[] = [];
    try {
      for (const entry of await sys.fs.readdir('/apps')) {
        if (entry.type !== 'dir') continue;
        try {
          const manifest = JSON.parse(await sys.fs.readText(`/apps/${entry.name}/manifest.json`)) as {
            id?: string;
            name?: string;
            opens?: string[];
          };
          if ((manifest.opens ?? []).includes(extension)) {
            apps.push({ id: manifest.id ?? entry.name, name: manifest.name ?? entry.name });
          }
        } catch {
          // A broken image is not a candidate.
        }
      }
    } catch {
      // Without /apps the picker is simply empty.
    }
    apps.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
    let defaultId: string | null = null;
    try {
      defaultId = (await sys.settings.get()).defaultApps[extension] ?? null;
    } catch {
      // Without the settings permission, the picker still opens files.
    }
    setOpenWith({ name, extension, defaultId, apps });
  };

  const setDefaultApp = async (appId: string | null): Promise<void> => {
    if (!openWith) return;
    try {
      const settings = await sys.settings.get();
      const defaultApps = { ...settings.defaultApps };
      if (appId === null) delete defaultApps[openWith.extension];
      else defaultApps[openWith.extension] = appId;
      await sys.settings.set({ defaultApps });
      setOpenWith({ ...openWith, defaultId: appId });
      setNotice(appId === null ? t('fm.defaultRestored') : t('fm.defaultSet'));
    } catch (err) {
      showError(err);
    }
  };

  const launchWith = async (appId: string, name: string): Promise<void> => {
    setOpenWith(null);
    try {
      await sys.proc.spawn(appId, [path.join(cwd, name)]);
    } catch (err) {
      showError(err);
    }
  };

  const showError = (err: unknown): void => {
    void sys.dialog.message({ title: t('fm.failed'), message: describe(err), kind: 'error' });
  };

  const refreshFree = async (): Promise<void> => {
    try {
      const stats = await sys.fs.statfs();
      setFree(stats.freeBlocks * stats.blockSize);
    } catch {
      setFree(0);
    }
  };

  const load = async (dir: string): Promise<void> => {
    let target = dir;
    try {
      const stat = await sys.fs.stat(target);
      if (stat.type !== 'dir') target = '/home';
    } catch {
      target = '/home';
    }
    try {
      const list = await sys.fs.readdir(target);
      setCwd(target);
      setEntries(list);
      setSelected([]);
      setAnchor(null);
      setRenaming(null);
      setNotice(null);
      void sys.win.setTitle(target === '/' ? t('fm.disk') : path.basename(target));
    } catch (err) {
      showError(err);
    }
    void refreshFree();
  };

  const refresh = async (): Promise<void> => {
    try {
      const list = await sys.fs.readdir(cwd);
      setEntries(list);
      setSelected((current) => current.filter((name) => list.some((entry) => entry.name === name)));
      void refreshFree();
    } catch (err) {
      showError(err);
    }
  };

  useEffect(() => {
    const initial = sys.args[0] ?? '/home';
    void (async () => {
      try {
        const stat = await sys.fs.stat(initial);
        if (stat.type === 'file') {
          const dir = path.dirname(initial);
          const name = path.basename(initial);
          await load(dir);
          setSelected([name]);
          setAnchor(name);
          return;
        }
      } catch {
        // Fall through to opening the argument as a directory.
      }
      await load(initial);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Watch the current directory; re-read it when anything changes.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        await sys.fs.watch(cwd);
      } catch {
        // Watching is best effort.
      }
      if (!alive) return;
    })();
    return () => {
      alive = false;
      void sys.fs.unwatch(cwd).catch(() => {});
    };
  }, [cwd]);

  useEffect(() => {
    return sys.on('fs.change', (data) => {
      const dir = (data as { dir?: string } | undefined)?.dir;
      if (dir === cwd) void refresh();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cwd]);

  const sorted = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const list = entries.filter(
      (entry) => (showHidden || !entry.name.startsWith('.')) && (needle === '' || entry.name.toLowerCase().includes(needle)),
    );
    list.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      let cmp = 0;
      if (sortKey === 'name') cmp = a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true });
      else if (sortKey === 'mtime') cmp = a.mtime - b.mtime;
      else if (sortKey === 'size') cmp = a.size - b.size;
      else cmp = kindOf(a).localeCompare(kindOf(b), 'zh-Hans-CN');
      if (cmp === 0) cmp = a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true });
      return cmp * sortDir;
    });
    return list;
  }, [entries, sortKey, sortDir, showHidden, filter]);

  useEffect(() => {
    let cancelled = false;
    const images = entries
      .filter((entry) => entry.type === 'file' && isImageName(entry.name) && entry.size <= 8 * 1024 * 1024)
      .slice(0, 40);
    void (async () => {
      const next: Record<string, string> = {};
      for (const entry of images) {
        const full = join(cwd, entry.name);
        const cached = thumbCache.current.get(full);
        if (cached) {
          next[entry.name] = cached;
          continue;
        }
        try {
          const bytes = await sys.fs.readFile(full);
          if (cancelled) return;
          const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
          const url = URL.createObjectURL(new Blob([buffer], { type: imageMime(entry.name) }));
          thumbCache.current.set(full, url);
          next[entry.name] = url;
        } catch {
          // Leave the generic icon for files that cannot be decoded.
        }
      }
      if (!cancelled) setThumbs(next);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, cwd]);

  useEffect(() => {
    return () => {
      for (const url of thumbCache.current.values()) URL.revokeObjectURL(url);
      thumbCache.current.clear();
    };
  }, []);

  const navigate = (dir: string): void => {
    const next = [...history.slice(0, historyIndex + 1), dir];
    updateActive({ history: next, index: next.length - 1, cwd: dir });
    void load(dir);
  };

  const back = (): void => {
    if (historyIndex <= 0) return;
    const index = historyIndex - 1;
    updateActive({ index, cwd: history[index] as string });
    void load(history[index] as string);
  };

  const forward = (): void => {
    if (historyIndex >= history.length - 1) return;
    const index = historyIndex + 1;
    updateActive({ index, cwd: history[index] as string });
    void load(history[index] as string);
  };

  const up = (): void => {
    if (cwd === '/') return;
    navigate(path.dirname(cwd));
  };

  const openEntry = async (entry: DirEntry): Promise<void> => {
    if (entry.type === 'dir') {
      navigate(join(cwd, entry.name));
      return;
    }
    try {
      await sys.proc.open(join(cwd, entry.name));
    } catch (err) {
      if (err instanceof SysError && err.code === 'ENOAPP') {
        void sys.dialog.message({ title: t('fm.cannotOpen'), message: t('fm.noAppForFile'), kind: 'warning' });
        return;
      }
      showError(err);
    }
  };

  const uniqueName = async (base: string, isDir: boolean): Promise<string> => {
    for (let index = 1; index < 100; index += 1) {
      const name =
        index === 1 ? base : isDir ? `${base} ${index}` : `${base.replace(/\.[^.]+$/, '')} ${index}${path.extname(base)}`;
      try {
        await sys.fs.stat(join(cwd, name));
      } catch {
        return name;
      }
    }
    return base;
  };

  const copyRecursive = async (src: string, dest: string): Promise<void> => {
    const stat = await sys.fs.stat(src);
    if (stat.type === 'dir') {
      await sys.fs.mkdir(dest);
      for (const entry of await sys.fs.readdir(src)) {
        await copyRecursive(join(src, entry.name), join(dest, entry.name));
      }
      return;
    }
    await sys.fs.writeFile(dest, await sys.fs.readFile(src));
  };

  const markClipboard = (mode: 'copy' | 'cut'): void => {
    if (selected.length === 0) return;
    const paths = selected.map((name) => join(cwd, name));
    setClipboard({ mode, paths });
    void sys.clipboard.write(paths.join('\n')).catch(() => undefined);
    setNotice(mode === 'copy' ? `${t('fm.copied')} ${selected.length}` : `${t('fm.cutPending')} (${selected.length})`);
  };

  const pasteClipboard = async (): Promise<void> => {
    if (!clipboard || clipboard.paths.length === 0) {
      setNotice(t('fm.nothingToPaste'));
      return;
    }
    try {
      for (const src of clipboard.paths) {
        const base = path.basename(src);
        const target = join(cwd, base);
        let dest = target;
        try {
          await sys.fs.stat(target);
          dest = join(cwd, await uniqueName(base, (await sys.fs.stat(src)).type === 'dir'));
        } catch {
          // Target name is free.
        }
        if (clipboard.mode === 'cut') await sys.fs.rename(src, dest);
        else await copyRecursive(src, dest);
      }
      setNotice(`${t('fm.pasted')} ${clipboard.paths.length}`);
      if (clipboard.mode === 'cut') setClipboard(null);
      void refresh();
    } catch (err) {
      setNotice(describe(err));
    }
  };

  const uniqueFilePath = async (base: string, extension: string): Promise<string> => {
    for (let index = 1; ; index += 1) {
      const candidate = `${base}${index === 1 ? '' : ` ${index}`}${extension}`;
      try {
        await sys.fs.stat(join(cwd, candidate));
      } catch {
        return candidate;
      }
    }
  };

  const collectForZip = async (target: string, name: string, out: { name: string; data: Uint8Array; mtime: number }[]): Promise<void> => {
    const stat = await sys.fs.stat(target);
    if (stat.type === 'dir') {
      const children = await sys.fs.readdir(target);
      if (children.length === 0) {
        out.push({ name: `${name}/`, data: new Uint8Array(), mtime: stat.mtime });
        return;
      }
      for (const child of children) {
        await collectForZip(`${target}/${child.name}`, `${name}/${child.name}`, out);
      }
      return;
    }
    out.push({ name, data: await sys.fs.readFile(target), mtime: stat.mtime });
  };

  const compressSelection = async (): Promise<void> => {
    if (selected.length === 0) return;
    try {
      const entries: { name: string; data: Uint8Array; mtime: number }[] = [];
      for (const name of selected) await collectForZip(join(cwd, name), name, entries);
      if (entries.length === 0) return;
      const archive = await createZip(entries);
      const base = selected.length === 1 ? selected[0]!.replace(/\.(zip)$/i, '').replace(/\.[^.]+$/, '') : '归档';
      const fileName = await uniqueFilePath(base, '.zip');
      await sys.fs.writeFile(join(cwd, fileName), archive);
      await refresh();
      setSelected([fileName]);
      setNotice(`${t('fm.compressed')} ${fileName} · ${formatSize(archive.byteLength)}`);
    } catch (err) {
      showError(err);
    }
  };

  const extractArchive = async (name: string): Promise<void> => {
    try {
      const bytes = await sys.fs.readFile(join(cwd, name));
      const entries = await readZip(bytes);
      let base = name.replace(/\.zip$/i, '');
      let target = join(cwd, base);
      for (let index = 2; ; index += 1) {
        try {
          await sys.fs.stat(target);
          base = `${name.replace(/\.zip$/i, '')} ${index}`;
          target = join(cwd, base);
        } catch {
          break;
        }
      }
      await sys.fs.mkdir(target);
      for (const entry of entries) {
        const path = join(target, entry.name);
        const parent = path.slice(0, path.lastIndexOf('/'));
        if (parent !== target) {
          await sys.fs.mkdir(parent).catch(() => undefined);
        }
        await sys.fs.writeFile(path, entry.data);
      }
      await refresh();
      setSelected([base]);
      setNotice(`${t('fm.extracted')} ${entries.length} ${t('fm.items')} → ${base}/`);
    } catch (err) {
      showError(err);
    }
  };

  const createNew = async (kind: 'dir' | 'file'): Promise<void> => {
    setMenu(null);
    try {
      if (kind === 'dir') {
        const name = await uniqueName(t('fm.untitledFolder'), true);
        await sys.fs.mkdir(join(cwd, name));
        await refresh();
        setSelected([name]);
        setRenaming({ original: name, value: name });
      } else {
        const name = await uniqueName(`${t('fm.untitled')}.txt`, false);
        const fd = await sys.fs.open(join(cwd, name), 'w');
        await sys.fs.close(fd);
        await refresh();
        setSelected([name]);
        setRenaming({ original: name, value: name });
      }
    } catch (err) {
      showError(err);
    }
  };

  const commitRename = async (): Promise<void> => {
    if (!renaming || renamingBusy.current) return;
    if (cancelRename.current) {
      cancelRename.current = false;
      return;
    }
    const name = renaming.value.trim();
    if (name === renaming.original) {
      setRenaming(null);
      return;
    }
    if (name === '' || name.includes('/')) {
      setNotice(t('fm.emptyName'));
      return;
    }
    renamingBusy.current = true;
    try {
      await sys.fs.rename(join(cwd, renaming.original), join(cwd, name));
      setRenaming(null);
      await refresh();
      setSelected([name]);
    } catch (err) {
      showError(err);
    } finally {
      renamingBusy.current = false;
    }
  };

  const removeTree = async (target: string): Promise<void> => {
    const stat = await sys.fs.stat(target);
    if (stat.type === 'dir') {
      for (const entry of await sys.fs.readdir(target)) await removeTree(join(target, entry.name));
      await sys.fs.rmdir(target);
    } else {
      await sys.fs.unlink(target);
    }
  };

  const moveInto = async (names: string[], targetDir: string): Promise<void> => {
    if (names.length === 0) return;
    try {
      for (const name of names) {
        const source = join(cwd, name);
        const target = join(targetDir, name);
        if (source === target) continue;
        const entry = entries.find((item) => item.name === name);
        if (entry?.type === 'dir' && (targetDir === source || targetDir.startsWith(`${source}/`))) {
          await sys.dialog.message({ title: t('fm.cannotMove'), message: t('fm.moveIntoSelf'), kind: 'warning' });
          continue;
        }
        await sys.fs.rename(source, target);
      }
      setSelected([]);
      await refresh();
    } catch (err) {
      showError(err);
    }
  };

  const bulkPreview = (names: string[]): string[] => {
    if (bulk === null || !bulk.includes('{n}')) return [];
    const pad = Math.max(2, String(names.length).length);
    return names.map((name, index) => {
      const extension = path.extname(name);
      return `${bulk.replace(/\{n\}/g, String(index + 1).padStart(pad, '0'))}${extension}`;
    });
  };

  const bulkPlan = (): { names: string[]; targets: string[]; conflicts: Set<number>; valid: boolean } => {
    const names = [...selected].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true }));
    const targets = bulkPreview(names);
    const conflicts = new Set<number>();
    const taken = new Set(entries.map((entry) => entry.name));
    const selectedSet = new Set(names);
    const seen = new Set<string>();
    targets.forEach((target, index) => {
      const original = names[index] as string;
      if (target === '' || target === original) return;
      if (seen.has(target) || (taken.has(target) && !selectedSet.has(target))) conflicts.add(index);
      seen.add(target);
    });
    const valid = targets.length === names.length && targets.every((target, index) => target !== '' && !conflicts.has(index));
    return { names, targets, conflicts, valid };
  };

  const installApp = async (name: string): Promise<void> => {
    setMenu(null);
    try {
      const manifest = await sys.images.install(join(cwd, name));
      setNotice(`${t('fm.installed')}: ${manifest.name}`);
      void sys.notify(t('notify.appInstalled'), manifest.name).catch(() => undefined);
      await load(cwd);
    } catch (err) {
      setNotice(err instanceof Error ? `${t('fm.installFailed')}：${err.message}` : t('fm.installFailed'));
    }
  };

  const commitBulk = async (): Promise<void> => {
    if (bulk === null || selected.length < 2) return;
    if (!bulk.includes('{n}')) {
      setNotice(t('fm.needNumber'));
      return;
    }
    const names = [...selected].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true }));
    const targets = bulkPreview(names);
    let failures = 0;
    for (let index = 0; index < names.length; index += 1) {
      const from = names[index] as string;
      const to = targets[index] as string;
      if (from === to) continue;
      try {
        await sys.fs.rename(join(cwd, from), join(cwd, to));
      } catch {
        failures += 1;
      }
    }
    setBulk(null);
    setSelected([]);
    setNotice(
      failures === 0
        ? `${t('fm.renamed')} ${names.length} ${t('fm.items')}`
        : `${failures} ${t('fm.items')} ${t('fm.renameFailed')}`,
    );
    await load(cwd);
  };

  const removeMany = async (names: string[]): Promise<void> => {
    setMenu(null);
    if (names.length === 0) return;
    for (const name of names) {
      if (PROTECTED.has(join(cwd, name))) {
        void sys.dialog.message({ title: t('fm.cannotModify'), message: t('fm.systemFolder'), kind: 'warning' });
        return;
      }
    }
    const choice = await sys.dialog.message({
      title:
        names.length === 1
          ? t('fm.deleteOne').replace('{name}', names[0] ?? '')
          : t('fm.deleteMany').replace('{count}', String(names.length)),
      message: t('fm.deleteUndo'),
      buttons: [t('fm.cancel'), t('fm.delete')],
      kind: 'warning',
    });
    if (choice !== 1) return;

    try {
      const trashDir = '/home/.trash';
      try {
        await sys.fs.mkdir(trashDir);
      } catch {
        // Already there.
      }
      const indexPath = join(trashDir, '.index.json');
      let index: { stored: string; original: string; at: number }[] = [];
      try {
        index = JSON.parse(await sys.fs.readText(indexPath)) as typeof index;
      } catch {
        index = [];
      }
      for (const name of names) {
        const stored = `${Date.now()}-${index.length}-${name}`;
        await sys.fs.rename(join(cwd, name), join(trashDir, stored));
        index.push({ stored, original: join(cwd, name), at: Date.now() });
      }
      await sys.fs.writeText(indexPath, JSON.stringify(index, null, 2));
      setNotice(`${t('trash.moved')} (${names.length})`);
      void sys.notify(t('notify.movedToTrash'), names.join(', ')).catch(() => undefined);
      setSelected([]);
      await refresh();
    } catch (err) {
      showError(err);
    }
  };

  const handleRowClick = (entry: DirEntry, event: React.MouseEvent): void => {
    if (event.ctrlKey || event.metaKey) {
      setSelected((previous) =>
        previous.includes(entry.name) ? previous.filter((name) => name !== entry.name) : [...previous, entry.name],
      );
      setAnchor(entry.name);
      return;
    }
    if (event.shiftKey && anchor) {
      const from = sorted.findIndex((item) => item.name === anchor);
      const to = sorted.findIndex((item) => item.name === entry.name);
      if (from >= 0 && to >= 0) {
        const [start, end] = from < to ? [from, to] : [to, from];
        setSelected(sorted.slice(start, end + 1).map((item) => item.name));
        return;
      }
    }
    setSelected([entry.name]);
    setAnchor(entry.name);
  };

  const startRename = (entry: DirEntry): void => {
    setMenu(null);
    const target = join(cwd, entry.name);
    if (PROTECTED.has(target)) {
      void sys.dialog.message({ title: t('fm.cannotModify'), message: t('fm.systemFolder'), kind: 'warning' });
      return;
    }
    setRenaming({ original: entry.name, value: entry.name });
  };

  // Keyboard: arrows, Enter, Ctrl+O, Delete/Backspace.
  const showProperties = async (name: string): Promise<void> => {
    const target = join(cwd, name);
    try {
      const stat = await sys.fs.stat(target);
      const mtime = new Date(stat.mtime).toLocaleString(documentLanguage() === 'en' ? 'en-US' : 'zh-CN', { hour12: false });
      let children = '';
      if (stat.type === 'dir') {
        try {
          const entries = await sys.fs.readdir(target);
          children = `${t('fm.itemsCount')}: ${entries.length}`;
        } catch {
          // Unreadable folder: omit the count.
        }
      }
      const entry = sorted.find((item) => item.name === name);
      const kind = stat.type === 'dir' ? t('fm.folder') : entry ? kindOf(entry) : t('fm.file');
      const choice = await sys.dialog.message({
        title: name,
        message: [
          `${t('fm.path')}: ${target}`,
          `${t('fm.kind')}: ${kind}`,
          `${t('fm.size')}: ${stat.type === 'dir' ? '—' : formatSize(stat.size)}`,
          ...(children === '' ? [] : [children]),
          `${t('fm.modified')}: ${mtime}`,
        ].join('\n'),
        buttons: [t('fm.ok'), t('fm.copyPath')],
      });
      if (choice === 1) {
        await sys.clipboard.write(target).catch(() => undefined);
        setNotice(t('fm.pathCopied'));
      }
    } catch (err) {
      await sys.dialog.message({
        title: name,
        message: err instanceof Error ? err.message : String(err),
        buttons: [t('fm.ok')],
        kind: 'warning',
      });
    }
  };

  const openTerminalAt = (target: string): void => {
    void sys.proc.spawn('terminal', [target]).catch(() => undefined);
  };

  const openPreview = async (name: string): Promise<void> => {
    const path = join(cwd, name);
    const entry = sorted.find((item) => item.name === name);
    if (entry?.type === 'dir') {
      setPreview({ name, path, kind: 'dir' });
      return;
    }
    try {
      const stat = await sys.fs.stat(path);
      const isImage = /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(name);
      if (isImage) {
        const bytes = await sys.fs.readFile(path);
        const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: 'image/*' }));
        setPreview({ name, path, kind: 'image', url, size: stat.size, mtime: stat.mtime });
        return;
      }
      if (stat.size > 64 * 1024) {
        setPreview({ name, path, kind: 'text', text: t('fm.previewTooLarge'), size: stat.size });
        return;
      }
      let text = await sys.fs.readText(path);
      if (/\.json$/i.test(name)) {
        try {
          text = JSON.stringify(JSON.parse(text), null, 2);
        } catch {
          // Leave malformed JSON as-is.
        }
      }
      const kind = /\.(md|markdown)$/i.test(name) ? 'markdown' : 'text';
      setPreview({ name, path, kind, text, size: stat.size, mtime: stat.mtime });
    } catch (err) {
      setPreview({ name, path, kind: 'text', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const stepPreview = (delta: number): void => {
    if (!preview) return;
    const files = sorted;
    const index = files.findIndex((item) => item.name === preview.name);
    const next = files[index + delta];
    if (next) void openPreview(next.name);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const modifier = event.ctrlKey || event.metaKey;

      if (preview && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        event.preventDefault();
        stepPreview(event.key === 'ArrowLeft' ? -1 : 1);
        return;
      }
      if (event.code === 'Space' && !modifier && !event.altKey) {
        if (preview) {
          event.preventDefault();
          setPreview(null);
          return;
        }
        if (selected.length === 1) {
          event.preventDefault();
          const only = selected[0];
          if (only !== undefined) void openPreview(only);
          return;
        }
      }
      if (event.key === 'Escape' && preview) {
        event.preventDefault();
        setPreview(null);
        return;
      }

      if (modifier && event.code === 'KeyI') {
        event.preventDefault();
        if (selected.length === 1 && selected[0]) void showProperties(selected[0]);
        return;
      }
      if (modifier && event.code === 'KeyO') {
        event.preventDefault();
        if (selected.length === 1) {
          const entry = sorted.find((item) => item.name === selected[0]);
          if (entry) void openEntry(entry);
        }
        return;
      }
      if (modifier && event.shiftKey && event.code === 'KeyN') {
        event.preventDefault();
        void createNew(event.altKey ? 'file' : 'dir');
        return;
      }
      if (event.key === 'F2' && selected.length === 1) {
        const entry = sorted.find((item) => item.name === selected[0]);
        if (entry) {
          event.preventDefault();
          startRename(entry);
        }
        return;
      }
      if (modifier && event.shiftKey && event.code === 'KeyH') {
        event.preventDefault();
        setShowHidden((value) => !value);
        return;
      }
      if (modifier && event.code === 'KeyC') {
        event.preventDefault();
        markClipboard('copy');
        return;
      }
      if (modifier && event.code === 'KeyX') {
        event.preventDefault();
        markClipboard('cut');
        return;
      }
      if (modifier && event.code === 'KeyV') {
        event.preventDefault();
        void pasteClipboard();
        return;
      }
      if (modifier && event.code === 'KeyF') {
        event.preventDefault();
        filterRef.current?.focus();
        return;
      }
      if (modifier && event.code === 'KeyA') {
        event.preventDefault();
        setSelected(sorted.map((item) => item.name));
        setAnchor(sorted[0]?.name ?? null);
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (sorted.length === 0) return;
        const index = sorted.findIndex((item) => item.name === selected[0]);
        const next = event.key === 'ArrowDown' ? Math.min(sorted.length - 1, index + 1) : Math.max(0, index < 0 ? 0 : index - 1);
        const target = sorted[next];
        if (target) {
          setSelected([target.name]);
          setAnchor(target.name);
        }
        return;
      }
      if (event.key === 'Enter') {
        if (selected.length === 1) {
          const entry = sorted.find((item) => item.name === selected[0]);
          if (entry) {
            event.preventDefault();
            startRename(entry);
          }
        }
        return;
      }
      if (event.altKey && !event.metaKey && !event.ctrlKey && event.code === 'KeyT') {
        event.preventDefault();
        const key = Date.now();
        setTabs((previous) => [...previous, { key, cwd, history: [cwd], index: 0 }]);
        setActiveTab(key);
        setSelected([]);
        return;
      }
      if (event.altKey && !event.metaKey && !event.ctrlKey && event.code === 'KeyW') {
        event.preventDefault();
        if (tabs.length > 1) {
          const remaining = tabs.filter((item) => item.key !== active.key);
          setTabs(remaining);
          setActiveTab(remaining[0]?.key ?? 1);
          setSelected([]);
        }
        return;
      }
      if (event.altKey && !event.metaKey && !event.ctrlKey && /^Digit[1-9]$/.test(event.code)) {
        const index = Number(event.code.slice(5)) - 1;
        const target = tabs[index];
        if (target) {
          event.preventDefault();
          setActiveTab(target.key);
          setSelected([]);
        }
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (selected.length > 0) {
          event.preventDefault();
          void removeMany(selected);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted, selected, cwd, preview]);

  // Close the context menu on any outside pointer press.
  useEffect(() => {
    if (!menu) return;
    const close = (): void => setMenu(null);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menu]);

  const toggleSort = (key: SortKey): void => {
    if (key === sortKey) setSortDir((dir) => (dir === 1 ? -1 : 1));
    else {
      setSortKey(key);
      setSortDir(1);
    }
  };

  const crumbs = cwd === '/' ? [] : cwd.slice(1).split('/');
  const atRoot = cwd === '/';

  return (
    <div className="fm" onContextMenu={(event) => event.preventDefault()}>
      <div className="fm-tabs">
        {tabs.map((tab) => (
          <div
            key={tab.key}
            className={`fm-tab${tab.key === active.key ? ' is-active' : ''}${tabDrag === tab.key ? ' is-dragging' : ''}`}
            draggable
            onDragStart={(event) => {
              setTabDrag(tab.key);
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', String(tab.key));
            }}
            onDragEnd={() => setTabDrag(null)}
            onDragOver={(event) => {
              if (tabDrag !== null && tabDrag !== tab.key) {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              const source = tabDrag ?? Number(event.dataTransfer.getData('text/plain'));
              setTabDrag(null);
              if (!source || source === tab.key) return;
              setTabs((previous) => {
                const from = previous.findIndex((item) => item.key === source);
                const to = previous.findIndex((item) => item.key === tab.key);
                if (from < 0 || to < 0) return previous;
                const next = [...previous];
                const [moved] = next.splice(from, 1);
                if (!moved) return previous;
                next.splice(to, 0, moved);
                return next;
              });
            }}
          >
            <button type="button" className="fm-tab-label" onClick={() => {
              setActiveTab(tab.key);
              setSelected([]);
            }}>
              {tab.cwd === '/' ? t('fm.disk') : (tab.cwd.split('/').filter(Boolean).pop() ?? t('fm.disk'))}
            </button>
            {tabs.length > 1 ? (
              <button
                type="button"
                className="fm-tab-close"
                aria-label={t('fm.closeTab')}
                onClick={() => {
                  const remaining = tabs.filter((item) => item.key !== tab.key);
                  setTabs(remaining);
                  if (active.key === tab.key) setActiveTab(remaining[0]?.key ?? 1);
                }}
              >
                ×
              </button>
            ) : null}
          </div>
        ))}
        <button
          type="button"
          className="fm-tab-add"
          aria-label={t('fm.newTab')}
          onClick={() => {
            const key = Date.now();
            setTabs((previous) => [...previous, { key, cwd, history: [cwd], index: 0 }]);
            setActiveTab(key);
            setSelected([]);
          }}
        >
          +
        </button>
      </div>
      <div className="fm-toolbar">
        <button type="button" className="fm-nav" disabled={historyIndex <= 0} onClick={back} title={t('fm.back')}>
          ‹
        </button>
        <button type="button" className="fm-nav" disabled={historyIndex >= history.length - 1} onClick={forward} title={t('fm.forward')}>
          ›
        </button>
        <button type="button" className="fm-nav" disabled={atRoot} onClick={up} title={t('fm.up')}>
          ↑
        </button>
        <div className="fm-path">
          <button
            type="button"
            className={`fm-crumb${dropKey === 'crumb:/' ? ' is-drop' : ''}`}
            onClick={() => navigate('/')}
            onDragOver={(event) => {
              if (dragNames.length === 0) return;
              event.preventDefault();
              setDropKey('crumb:/');
            }}
            onDragLeave={() => {
              if (dropKey === 'crumb:/') setDropKey(null);
            }}
            onDrop={(event) => {
              event.preventDefault();
              const names = dragNames;
              setDragNames([]);
              setDropKey(null);
              void moveInto(names, '/');
            }}
          >
            {t('fm.disk')}
          </button>
          {crumbs.map((segment, index) => {
            const target = '/' + crumbs.slice(0, index + 1).join('/');
            return (
              <span key={target} className="fm-crumb-wrap">
                <span className="fm-crumb-sep">/</span>
                <button
                  type="button"
                  className={`fm-crumb${dropKey === `crumb:${target}` ? ' is-drop' : ''}`}
                  onClick={() => navigate(target)}
                  onDragOver={(event) => {
                    if (dragNames.length === 0) return;
                    event.preventDefault();
                    setDropKey(`crumb:${target}`);
                  }}
                  onDragLeave={() => {
                    if (dropKey === `crumb:${target}`) setDropKey(null);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const names = dragNames;
                    setDragNames([]);
                    setDropKey(null);
                    void moveInto(names, target);
                  }}
                >
                  {segment}
                </button>
              </span>
            );
          })}
        </div>
        <input
          ref={filterRef}
          className="fm-filter"
          value={filter}
          placeholder={t('fm.filterPlaceholder')}
          onChange={(event) => setFilter(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              setFilter('');
              event.currentTarget.blur();
            }
          }}
        />
        <button
          type="button"
          className={`fm-action${showHidden ? ' is-on' : ''}`}
          title={t('fm.showHiddenTitle')}
          onClick={() => setShowHidden((value) => !value)}
        >
          {showHidden ? t('fm.hiddenFiles') : t('fm.showHidden')}
        </button>
        <button
          type="button"
          className="fm-action"
          disabled={selected.length < 2}
          onClick={() => setBulk(`${t('fm.file')}-{n}`)}
        >
          {t('fm.bulkRename')}
        </button>
        <button type="button" className="fm-action" disabled={selected.length === 0} onClick={() => markClipboard('copy')}>
          {t('fm.copy')}
        </button>
        <button type="button" className="fm-action" disabled={selected.length === 0} onClick={() => markClipboard('cut')}>
          {t('fm.cut')}
        </button>
        <button type="button" className="fm-action" disabled={!clipboard} onClick={() => void pasteClipboard()}>
          {t('fm.paste')}
        </button>
        <button type="button" className="fm-action" disabled={selected.length === 0} onClick={() => void removeMany(selected)}>
          {t('fm.delete')}
        </button>
        <button type="button" className="fm-action" onClick={() => void createNew('dir')}>
          {t('fm.newFolder')}
        </button>
        <button type="button" className="fm-action" onClick={() => void createNew('file')}>
          {t('fm.newTextFile')}
        </button>
        <div className="fm-recent-wrap">
          <button
            type="button"
            className={`fm-action${recentOpen ? ' is-on' : ''}`}
            onClick={() => {
              setRecentOpen((value) => !value);
              void loadRecent();
            }}
          >
            {t('fm.recent')}
          </button>
          {recentOpen ? (
            <div className="fm-recent-panel">
              {recent.length === 0 ? (
                <div className="fm-recent-empty">{t('fm.recentEmpty')}</div>
              ) : (
                <>
                  <div className="fm-recent-head">
                    <span>{recent.length} {t('fm.items')}</span>
                    <button type="button" className="fm-recent-clear" onClick={() => void clearRecent()}>
                      {t('fm.clearRecent')}
                    </button>
                  </div>
                  {recent.map((item) => (
                    <div key={item.path} className="fm-recent-row">
                      <button
                        type="button"
                        className="fm-recent-item"
                        onClick={() => {
                          setRecentOpen(false);
                          void sys.proc.open(item.path).catch(() => undefined);
                        }}
                      >
                        <span className="fm-recent-name">{item.name}</span>
                        <span className="fm-recent-dir">{item.path.slice(0, item.path.lastIndexOf('/'))}</span>
                      </button>
                      <button
                        type="button"
                        className="fm-recent-remove"
                        aria-label={t('te.removeRecent')}
                        onClick={() => void forgetRecent(item.path)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <div className="fm-body">
        <div className="fm-sidebar">
          {SIDEBAR.map((item) => (
            <button
              key={item.path}
              type="button"
              className={`fm-side-item${cwd === item.path ? ' is-active' : ''}${dropKey === `side:${item.path}` ? ' is-drop' : ''}`}
              onClick={() => navigate(item.path)}
              onDragOver={(event) => {
                if (dragNames.length === 0) return;
                event.preventDefault();
                setDropKey(`side:${item.path}`);
              }}
              onDragLeave={() => {
                if (dropKey === `side:${item.path}`) setDropKey(null);
              }}
              onDrop={(event) => {
                event.preventDefault();
                const names = dragNames;
                setDragNames([]);
                setDropKey(null);
                void moveInto(names, item.path);
              }}
            >
              {t(item.key)}
            </button>
          ))}
        </div>

        <div
          className="fm-main"
          ref={listRef}
          onContextMenu={(event) => {
            event.preventDefault();
            setMenu(clampMenu(event.clientX, event.clientY, null));
          }}
        >
          <div
            className="fm-list"
            style={{ '--fm-cols': `minmax(0, 1fr) ${cols.date}px ${cols.size}px ${cols.kind}px` } as React.CSSProperties}
          >
            <div className="fm-row fm-row-head">
              <button type="button" className="fm-col fm-col-name" onClick={() => toggleSort('name')}>
                {t('fm.name')} {sortKey === 'name' ? (sortDir === 1 ? '▲' : '▼') : ''}
              </button>
              <span className="fm-col-wrap">
                <button type="button" className="fm-col fm-col-date" onClick={() => toggleSort('mtime')}>
                  {t('fm.modified')} {sortKey === 'mtime' ? (sortDir === 1 ? '▲' : '▼') : ''}
                </button>
                <span className="fm-resize" onPointerDown={(event) => startColumnResize('date', event)} />
              </span>
              <span className="fm-col-wrap">
                <button type="button" className="fm-col fm-col-size" onClick={() => toggleSort('size')}>
                  {t('fm.size')} {sortKey === 'size' ? (sortDir === 1 ? '▲' : '▼') : ''}
                </button>
                <span className="fm-resize" onPointerDown={(event) => startColumnResize('size', event)} />
              </span>
              <span className="fm-col-wrap">
                <button type="button" className="fm-col fm-col-kind" onClick={() => toggleSort('kind')}>
                  {t('fm.kind')}
                </button>
                <span className="fm-resize" onPointerDown={(event) => startColumnResize('kind', event)} />
              </span>
            </div>

            {sorted.length === 0 ? (
              <div className="fm-empty">{t('fm.emptyFolder')}</div>
            ) : (
              sorted.map((entry) => (
                <div
                  key={entry.name}
                  className={`fm-row${selected.includes(entry.name) ? ' is-selected' : ''}${dropKey === entry.name ? ' is-drop' : ''}`}
                  draggable
                  onDragStart={(event) => {
                    const names = selected.includes(entry.name) && selected.length > 1 ? selected : [entry.name];
                    setDragNames(names);
                    setDropKey(null);
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', names.join('\n'));
                    event.dataTransfer.setData('application/x-jsa-paths', JSON.stringify(names.map((name) => join(cwd, name))));
                  }}
                  onDragEnd={() => {
                    setDragNames([]);
                    setDropKey(null);
                  }}
                  onDragOver={(event) => {
                    if (dragNames.length === 0 || entry.type !== 'dir' || dragNames.includes(entry.name)) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    setDropKey(entry.name);
                  }}
                  onDragLeave={() => {
                    if (dropKey === entry.name) setDropKey(null);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const target = entry;
                    const names = dragNames;
                    setDragNames([]);
                    setDropKey(null);
                    if (target.type === 'dir') void moveInto(names, join(cwd, target.name));
                  }}
                  onClick={(event) => handleRowClick(entry, event)}
                  onDoubleClick={() => void openEntry(entry)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (!selected.includes(entry.name)) {
                      setSelected([entry.name]);
                      setAnchor(entry.name);
                    }
                    setMenu(clampMenu(event.clientX, event.clientY, entry.name));
                  }}
                >
                  <span className="fm-col fm-col-name">
                    {thumbs[entry.name] ? (
                      <img className="fm-thumb" src={thumbs[entry.name]} alt="" />
                    ) : (
                      <FileKindIcon name={entry.name} type={entry.type} />
                    )}
                    {renaming?.original === entry.name ? (
                      <input
                        className="fm-rename"
                        value={renaming.value}
                        autoFocus
                        onChange={(event) => setRenaming({ ...renaming, value: event.target.value })}
                        onFocus={(event) => {
                          const dot = event.target.value.lastIndexOf('.');
                          event.target.setSelectionRange(0, dot > 0 ? dot : event.target.value.length);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            void commitRename();
                          } else if (event.key === 'Escape') {
                            event.preventDefault();
                            cancelRename.current = true;
                            setRenaming(null);
                          }
                        }}
                        onBlur={() => void commitRename()}
                        onClick={(event) => event.stopPropagation()}
                      />
                    ) : (
                      entry.name
                    )}
                  </span>
                  <span className="fm-col fm-col-date">{formatDate(entry.mtime)}</span>
                  <span className="fm-col fm-col-size">{entry.type === 'dir' ? '--' : formatSize(entry.size)}</span>
                  <span className="fm-col fm-col-kind">{kindOf(entry)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="fm-status">
        <span>
          {sorted.length} {t('fm.items')}, {t('fm.available')} {formatSize(free)}
          {selected.length > 1 ? ` · ${t('fm.selectedCount')} ${selected.length}` : ''}
        </span>
        {notice ? <span className="fm-notice">{notice}</span> : null}
      </div>

      {openWith ? (
        <div className="fm-picker-backdrop" onClick={() => setOpenWith(null)}>
          <div className="fm-picker" onClick={(event) => event.stopPropagation()}>
            <div className="fm-picker-title">{t('fm.openWithTitle').replace('{name}', openWith.name)}</div>
            {openWith.apps.length === 0 ? (
              <div className="fm-picker-empty">{t('fm.noApps')}</div>
            ) : (
              openWith.apps.map((app) => (
                <div key={app.id} className="fm-picker-row">
                  <button
                    type="button"
                    className="fm-picker-item"
                    onClick={() => void launchWith(app.id, openWith.name)}
                  >
                    <span>
                      {app.name}
                      {openWith.defaultId === app.id ? <span className="fm-picker-default">{t('fm.default')}</span> : null}
                    </span>
                    <span className="fm-picker-id">{app.id}</span>
                  </button>
                  {openWith.defaultId === app.id ? null : (
                    <button type="button" className="fm-picker-set" onClick={() => void setDefaultApp(app.id)}>
                      {t('fm.setDefault')}
                    </button>
                  )}
                </div>
              ))
            )}
            {openWith.defaultId ? (
              <button type="button" className="fm-picker-set fm-picker-reset" onClick={() => void setDefaultApp(null)}>
                {t('fm.restoreAuto')}
              </button>
            ) : null}
            <button type="button" className="fm-picker-cancel" onClick={() => setOpenWith(null)}>
              {t('fm.cancel')}
            </button>
          </div>
        </div>
      ) : null}

      {menu ? (
        <div className="fm-menu" style={{ left: menu.x, top: menu.y }} onPointerDown={(event) => event.stopPropagation()}>
          {menu.name ? (
            <>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  const entry = sorted.find((item) => item.name === menu.name);
                  setMenu(null);
                  if (entry) void openEntry(entry);
                }}
              >
                {t('fm.open')}
              </button>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  const entry = sorted.find((item) => item.name === menu.name);
                  setMenu(null);
                  if (entry) startRename(entry);
                }}
              >
                {t('fm.rename')}
              </button>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  const name = menu.name;
                  if (!name) return;
                  setMenu(null);
                  const entry = sorted.find((item) => item.name === name);
                  if (entry && entry.type === 'file') void openWithMenu(name);
                }}
              >
                {t('fm.openWith')}
              </button>
              <button type="button" className="menu-item" disabled={selected.length === 0} onClick={() => void compressSelection()}>
                {t('fm.compress')}
              </button>
              {selected.length === 1 && /\.zip$/i.test(selected[0] ?? '') ? (
                <button type="button" className="menu-item" onClick={() => void extractArchive(selected[0]!)}>
                  {t('fm.extract')}
                </button>
              ) : null}
              {menu.name && sorted.some((item) => item.name === menu.name && item.type === 'dir') ? (
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    const name = menu.name;
                    setMenu(null);
                    if (name) openTerminalAt(join(cwd, name));
                  }}
                >
                  {t('fm.openTerminal')}
                </button>
              ) : null}
              {menu.name && selected.length === 1 && sorted.some((item) => item.name === menu.name && item.type === 'dir') ? (
                <button type="button" className="menu-item" onClick={() => void installApp(menu.name as string)}>
                  {t('fm.installAsApp')}
                </button>
              ) : null}
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  const name = menu.name;
                  setMenu(null);
                  if (name) void showProperties(name);
                }}
              >
                {t('fm.properties')}
              </button>
              <button type="button" className="menu-item" onClick={() => markClipboard('copy')}>
                {t('fm.copy')}
              </button>
              <button type="button" className="menu-item" onClick={() => markClipboard('cut')}>
                {t('fm.cut')}
              </button>
              <button type="button" className="menu-item" onClick={() => void pasteClipboard()}>
                {t('fm.paste')}
              </button>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  const names = menu.name && selected.includes(menu.name) ? selected : menu.name ? [menu.name] : [];
                  void removeMany(names);
                }}
              >
                {selected.length > 1 && menu.name && selected.includes(menu.name)
                  ? `${t('fm.delete')} ${selected.length}`
                  : t('fm.delete')}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="menu-item" onClick={() => void createNew('dir')}>
                {t('fm.newFolder')}
              </button>
              <button type="button" className="menu-item" onClick={() => void createNew('file')}>
                {t('fm.newTextFile')}
              </button>
              <button type="button" className="menu-item" onClick={() => openTerminalAt(cwd)}>
                {t('fm.openTerminal')}
              </button>
              <button type="button" className="menu-item" onClick={() => void pasteClipboard()}>
                {t('fm.paste')}
              </button>
            </>
          )}
        </div>
      ) : null}

      {bulk !== null ? (
        <div className="fm-modal">
          <div className="fm-modal-card">
            <h3>
              {t('fm.bulkRename')} {selected.length}
            </h3>
            <p className="fm-modal-hint">{t('fm.patternHint')}</p>
            <input
              className="fm-modal-input"
              value={bulk}
              autoFocus
              spellCheck={false}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setBulk(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void commitBulk();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  setBulk(null);
                }
              }}
            />
            {(() => {
              const plan = bulkPlan();
              if (plan.targets.length === 0) return null;
              return (
                <>
                  <ul className="fm-modal-preview">
                    {plan.names.slice(0, 6).map((name, index) => (
                      <li key={name} className={plan.conflicts.has(index) ? 'is-conflict' : ''}>
                        <span className="fm-preview-old">{name}</span>
                        <span className="fm-preview-arrow">→</span>
                        <span className="fm-preview-new">{plan.targets[index]}</span>
                      </li>
                    ))}
                  </ul>
                  {plan.conflicts.size > 0 ? (
                    <p className="fm-modal-warning">
                      {t('fm.renameConflict').replace('{n}', String(plan.conflicts.size))}
                    </p>
                  ) : null}
                </>
              );
            })()}
            <div className="fm-modal-actions">
              <button type="button" onClick={() => setBulk(null)}>
                {t('fm.cancel')}
              </button>
              <button
                type="button"
                className="is-primary"
                disabled={!bulkPlan().valid}
                onClick={() => void commitBulk()}
              >
                {t('fm.rename')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {preview ? (
        <div className="fm-preview-backdrop" onPointerDown={() => setPreview(null)}>
          <div className="fm-preview" onPointerDown={(event) => event.stopPropagation()}>
            <div className="fm-preview-head">
              <span className="fm-preview-name">{preview.name}</span>
              <span className="fm-preview-size">{preview.size === undefined
                  ? ''
                  : preview.size < 1024
                    ? `${preview.size} B`
                    : `${(preview.size / 1024).toFixed(1)} KB`}</span>
              <span className="fm-preview-path" title={preview.path}>
                {preview.path.slice(0, preview.path.lastIndexOf('/')) || '/'}
              </span>
              <button type="button" className="fm-preview-step" onClick={() => stepPreview(-1)} aria-label="previous">
                ‹
              </button>
              <button type="button" className="fm-preview-step" onClick={() => stepPreview(1)} aria-label="next">
                ›
              </button>
              <button type="button" className="fm-preview-open" onClick={() => void sys.proc.open(preview.path).catch(() => undefined)}>
                {t('fm.previewOpen')}
              </button>
              <button type="button" className="fm-preview-close" onClick={() => setPreview(null)} aria-label="close">
                ×
              </button>
            </div>
            <div className="fm-preview-body">
              {preview.kind === 'image' ? <img className="fm-preview-image" src={preview.url} alt={preview.name} /> : null}
              {preview.kind === 'dir' ? <div className="fm-preview-note">{t('fm.folder')}</div> : null}
              {preview.kind === 'text' ? <pre className="fm-preview-text">{preview.text}</pre> : null}
              {preview.kind === 'markdown' ? (
                <div
                  className="fm-preview-markdown"
                  dangerouslySetInnerHTML={{ __html: renderMarkdown(preview.text ?? '') }}
                />
              ) : null}
            </div>
            <div className="fm-preview-foot">
              {preview.mtime ? `${new Date(preview.mtime).toLocaleString()} · ` : ''}
              {t('fm.quickLookHint')}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
