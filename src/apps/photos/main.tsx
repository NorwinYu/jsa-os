import { useEffect, useMemo, useRef, useState } from 'react';
import { documentLanguage, tr } from '../../shared/i18n';
import { createRoot } from 'react-dom/client';
import { path, sys } from '@js-anything/sdk';
import { imageMime, isImageName } from '../../shared/image-utils';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

const DIR = '/home/图片';
const MAX_PHOTOS = 80;

interface Photo {
  name: string;
  path: string;
  dir: string;
  size: number;
  mtime: number;
  url: string;
}

type SortKey = 'name' | 'mtime' | 'size';

function App() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [undoDelete, setUndoDelete] = useState<{ path: string; bytes: Uint8Array } | null>(null);
  const [loading, setLoading] = useState(true);
  const [slideIndex, setSlideIndex] = useState<number | null>(null);
  const [slideOrder, setSlideOrder] = useState<number[]>([]);
  const [shuffleSlide, setShuffleSlide] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [cell, setCell] = useState(150);
  const [folder, setFolder] = useState('');
  const prefsLoaded = useRef(false);

  useEffect(() => {
    void (async () => {
      try {
        const raw = JSON.parse(await sys.fs.readText('/home/.photos.json')) as Partial<{
          sortKey: SortKey;
          cell: number;
          folder: string;
          shuffleSlide?: boolean;
        }>;
        if (raw.sortKey === 'name' || raw.sortKey === 'mtime' || raw.sortKey === 'size') setSortKey(raw.sortKey);
        if (typeof raw.cell === 'number' && Number.isFinite(raw.cell)) setCell(Math.min(260, Math.max(90, Math.round(raw.cell))));
        if (typeof raw.folder === 'string') setFolder(raw.folder);
        if (typeof raw.shuffleSlide === 'boolean') setShuffleSlide(raw.shuffleSlide);
      } catch {
        // First run: defaults are fine.
      } finally {
        prefsLoaded.current = true;
      }
    })();
  }, []);

  useEffect(() => {
    if (!prefsLoaded.current) return;
    void sys.fs
      .writeText('/home/.photos.json', JSON.stringify({ sortKey, cell, folder, shuffleSlide }, null, 2))
      .catch(() => undefined);
  }, [sortKey, cell, folder, shuffleSlide]);
  const [intervalMs, setIntervalMs] = useState(3000);


  const urlsRef = useRef<string[]>([]);
  const tokenRef = useRef(0);

  const refresh = async (): Promise<void> => {
    const token = ++tokenRef.current;
    setLoading(true);
    const next: Photo[] = [];
    const found: { name: string; path: string; dir: string; size: number; mtime: number }[] = [];

    const walk = async (dir: string, relative: string, depth: number): Promise<void> => {
      if (depth > 3 || found.length >= MAX_PHOTOS) return;
      let entries: { name: string; type: 'file' | 'dir'; size: number; mtime: number }[] = [];
      try {
        entries = await sys.fs.readdir(dir);
      } catch {
        return;
      }
      for (const entry of entries) {
        if (found.length >= MAX_PHOTOS) return;
        if (entry.type === 'dir') {
          await walk(path.join(dir, entry.name), relative === '' ? entry.name : `${relative}/${entry.name}`, depth + 1);
        } else if (isImageName(entry.name)) {
          found.push({
            name: entry.name,
            path: path.join(dir, entry.name),
            dir: relative,
            size: entry.size,
            mtime: entry.mtime,
          });
        }
      }
    };

    await walk(DIR, '', 0);
    found.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }));

    for (const item of found) {
      try {
        const bytes = await sys.fs.readFile(item.path);
        if (token !== tokenRef.current) return;
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const url = URL.createObjectURL(new Blob([buffer], { type: imageMime(item.name) }));
        urlsRef.current.push(url);
        next.push({ ...item, url });
      } catch {
        // Skip files that cannot be decoded.
      }
    }

    if (token !== tokenRef.current) return;
    setPhotos((previous) => {
      for (const photo of previous) {
        if (!next.some((item) => item.url === photo.url)) URL.revokeObjectURL(photo.url);
      }
      return next;
    });
    urlsRef.current = next.map((photo) => photo.url);
    if (selected && !next.some((photo) => photo.path === selected)) setSelected(null);
    setLoading(false);
    if (next.length === 0) setStatus(`${DIR} ${t('photos.empty')}`);
    else setStatus('');
  };

  useEffect(() => {
    void refresh();
    void sys.fs.watch(DIR);
    const stop = sys.on('fs.change', (data) => {
      if ((data as { dir?: string } | undefined)?.dir === DIR) void refresh();
    });
    return () => {
      stop();
      void sys.fs.unwatch(DIR);
      for (const url of urlsRef.current) URL.revokeObjectURL(url);
      urlsRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sortedPhotos = useMemo(() => {
    const list = [...photos];
    list.sort((a, b) => {
      let result = 0;
      if (sortKey === 'name') result = a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true });
      else if (sortKey === 'mtime') result = a.mtime - b.mtime;
      else result = a.size - b.size;
      if (result === 0) result = a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true });
      return result * sortDir;
    });
    return list;
  }, [photos, sortKey, sortDir]);

  const folders = useMemo(() => {
    const counts = new Map<string, number>();
    for (const photo of sortedPhotos) counts.set(photo.dir, (counts.get(photo.dir) ?? 0) + 1);
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b, 'zh-Hans-CN'));
  }, [sortedPhotos]);

  const visible = useMemo(
    () => sortedPhotos.filter((photo) => folder === '' || photo.dir === folder),
    [sortedPhotos, folder],
  );

  useEffect(() => {
    if (folder !== '' && !folders.some(([dir]) => dir === folder)) setFolder('');
  }, [folder, folders]);

  const step = (delta: number): void => {
    if (visible.length === 0) return;
    const current = visible.findIndex((photo) => photo.path === selected);
    const next = (current + delta + visible.length) % visible.length;
    const target = visible[next];
    if (target) setSelected(target.path);
  };

  const startSlideshow = (): void => {
    if (visible.length === 0) return;
    const selectedIndex = Math.max(0, visible.findIndex((photo) => photo.path === selected));
    if (shuffleSlide) {
      const order = visible.map((_, index) => index);
      for (let i = order.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j]!, order[i]!];
      }
      const at = order.indexOf(selectedIndex);
      if (at > 0) [order[0], order[at]] = [order[at]!, order[0]!];
      setSlideOrder(order);
      setSlideIndex(0);
    } else {
      setSlideOrder(visible.map((_, index) => index));
      setSlideIndex(selectedIndex);
    }
    setPlaying(true);
  };

  useEffect(() => {
    if (slideIndex === null || !playing || visible.length < 2) return;
    const total = visible.length;
    const timer = setInterval(() => {
      setSlideIndex((index) => (index === null ? index : (index + 1) % total));
    }, intervalMs);
    return () => clearInterval(timer);
  }, [slideIndex, playing, visible.length, intervalMs]);

  useEffect(() => {
    if (slideIndex === null) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setSlideIndex(null);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setSlideIndex((index) => (index === null ? index : (index + 1) % visible.length));
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setSlideIndex((index) => (index === null ? index : (index - 1 + visible.length) % visible.length));
      } else if (event.key === ' ') {
        event.preventDefault();
        setPlaying((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [slideIndex, visible.length]);

  const openSelected = async (): Promise<void> => {
    if (!selected) return;
    try {
      await sys.proc.open(selected);
    } catch {
      setStatus(t('photos.openFailed'));
    }
  };

  const revealSelected = async (): Promise<void> => {
    if (!selected) return;
    try {
      await sys.proc.spawn('files', [selected]);
    } catch {
      setStatus(t('photos.openFilesFailed'));
    }
  };

  const setWallpaper = async (): Promise<void> => {
    if (!selected) return;
    try {
      await sys.settings.set({ wallpaper: selected });
      setStatus(t('photos.wallpaperSet'));
    } catch {
      setStatus(t('photos.wallpaperFailed'));
    }
  };

  const removeSelected = async (): Promise<void> => {
    if (!selected) return;
    const name = path.basename(selected);
    const answer = await sys.dialog.message({
      title: t('photos.deleteTitle'),
      message: t('fm.deleteOne').replace('{name}', name),
      buttons: [t('fm.cancel'), t('fm.delete')],
    });
    if (answer !== 1) return;
    try {
      const bytes = await sys.fs.readFile(selected);
      await sys.fs.unlink(selected);
      setSelected(null);
      setUndoDelete({ path: selected, bytes });
      setStatus(t('photos.deleted'));
      window.setTimeout(() => setUndoDelete((current) => (current?.path === selected ? null : current)), 10_000);
      await refresh();
    } catch {
      setStatus(t('photos.deleteFailed'));
    }
  };

  useEffect(() => {
    if (slideIndex !== null) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        step(1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        step(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slideIndex, visible, selected]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        void openSelected();
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        void removeSelected();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  return (
    <div className="photos">
      <div className="photos-toolbar">
        <button type="button" onClick={() => void refresh()} disabled={loading}>
          {t('photos.refresh')}
        </button>
        <button type="button" onClick={() => void openSelected()} disabled={!selected}>
          {t('photos.open')}
        </button>
        <button type="button" onClick={() => void removeSelected()} disabled={!selected}>
          {t('photos.delete')}
        </button>
        <button type="button" onClick={() => void revealSelected()} disabled={!selected}>
          {t('photos.reveal')}
        </button>
        <button type="button" onClick={() => void setWallpaper()} disabled={!selected}>
          {t('photos.wallpaper')}
        </button>
        <button type="button" onClick={() => step(-1)} disabled={photos.length < 2}>
          {t('photos.prev')}
        </button>
        <button type="button" onClick={() => step(1)} disabled={photos.length < 2}>
          {t('photos.next')}
        </button>
        <button type="button" onClick={startSlideshow} disabled={photos.length === 0}>
          {t('photos.slideshow')}
        </button>

        <select
          className="photos-sort"
          value={sortKey}
          onChange={(event) => setSortKey(event.target.value as SortKey)}
        >
          <option value="name">{t('photos.byName')}</option>
          <option value="mtime">{t('photos.byDate')}</option>
          <option value="size">{t('photos.bySize')}</option>
        </select>
        <button type="button" onClick={() => setSortDir((dir) => (dir === 1 ? -1 : 1))} title={t('photos.toggleSort')}>
          {sortDir === 1 ? '↑' : '↓'}
        </button>
        <span className="photos-sizes">
          {[110, 150, 200].map((size) => (
            <button
              key={size}
              type="button"
              className={`photos-size${cell === size ? ' is-active' : ''}`}
              onClick={() => setCell(size)}
            >
              {size === 110 ? t('photos.small') : size === 150 ? t('photos.medium') : t('photos.large')}
            </button>
          ))}
        </span>
        <span className="photos-count">{t('photos.count').replace('{n}', String(photos.length))}</span>
      </div>

      {folders.length > 1 ? (
        <div className="photos-folders">
          <button
            type="button"
            className={`photos-folder${folder === '' ? ' is-active' : ''}`}
            onClick={() => setFolder('')}
          >
            {t('photos.all')} ({sortedPhotos.length})
          </button>
          {folders.map(([dir, count]) => (
            <button
              key={dir}
              type="button"
              className={`photos-folder${folder === dir ? ' is-active' : ''}`}
              onClick={() => setFolder(dir)}
            >
              {dir === '' ? '根目录' : dir} ({count})
            </button>
          ))}
        </div>
      ) : null}

      {photos.length === 0 ? (
        <div className="photos-empty">
          <div>{loading ? '正在读取…' : `${DIR} 里还没有图片`}</div>
          {!loading ? <div className="photos-hint">{t('photos.emptyHint')}</div> : null}
        </div>
      ) : (
        (() => {
          const renderPhoto = (photo: Photo): React.ReactElement => (
            <button
              key={photo.path}
              type="button"
              className={`photos-cell${photo.path === selected ? ' is-selected' : ''}`}
              onClick={() => setSelected(photo.path)}
              onDoubleClick={() => {
                setSelected(photo.path);
                const index = visible.findIndex((item) => item.path === photo.path);
                setSlideOrder(visible.map((_, position) => position));
                setSlideIndex(index >= 0 ? index : 0);
                setPlaying(false);
              }}
              title={`${photo.name} · ${photo.size} B`}
            >
              <img className="photos-thumb" src={photo.url} alt={photo.name} draggable={false} />
              <span className="photos-name">{photo.dir === '' ? photo.name : `${photo.dir}/${photo.name}`}</span>
            </button>
          );
          const columns = { gridTemplateColumns: `repeat(auto-fill, minmax(${cell}px, 1fr))` };
          if (folder === '' && folders.length > 1) {
            return (
              <div className="photos-scroll">
                {folders.map(([dir, count]) => (
                  <div key={dir || 'root'} className="photos-section">
                    <div className="photos-section-head">
                      <span className="photos-section-name">{dir === '' ? '根目录' : dir}</span>
                      <span className="photos-section-count">{count}</span>
                    </div>
                    <div className="photos-grid" style={columns}>
                      {visible.filter((photo) => photo.dir === dir).map(renderPhoto)}
                    </div>
                  </div>
                ))}
              </div>
            );
          }
          return (
            <div className="photos-grid" style={columns}>
              {visible.map(renderPhoto)}
            </div>
          );
        })()
      )}

      <div className="photos-status">
        <span>{status || (selected ? path.basename(selected) : t('photos.hint'))}</span>
        {undoDelete ? (
          <button
            type="button"
            className="photos-undo"
            onClick={() => {
              void (async () => {
                try {
                  await sys.fs.writeFile(undoDelete.path, undoDelete.bytes);
                  setUndoDelete(null);
                  setStatus(t('photos.restored'));
                  await refresh();
                } catch {
                  setStatus(t('photos.deleteFailed'));
                }
              })();
            }}
          >
            {t('photos.undo')}
          </button>
        ) : null}
        <select
          className="photos-interval"
          value={intervalMs}
          onChange={(event) => setIntervalMs(Number(event.target.value))}
          title={t('photos.intervalTitle')}
        >
          <option value={3000}>{t('photos.interval').replace('{n}', '3')}</option>
          <option value={5000}>{t('photos.interval').replace('{n}', '5')}</option>
          <option value={10000}>间隔 10 秒</option>
        </select>
      </div>

      {slideIndex !== null && visible[slideOrder[slideIndex] ?? slideIndex] ? (
        <div className="photos-slide" onClick={() => setSlideIndex(null)}>
          <img
            className="photos-slide-image"
            src={visible[slideOrder[slideIndex] ?? slideIndex]!.url}
            alt={visible[slideOrder[slideIndex] ?? slideIndex]!.name}
            draggable={false}
            onClick={(event) => event.stopPropagation()}
          />
          <div className="photos-slide-bar" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              onClick={() =>
                setSlideIndex((index) => (index === null ? index : (index - 1 + visible.length) % visible.length))
              }
              aria-label="上一张"
            >
              ‹
            </button>
            <button type="button" onClick={() => setPlaying((value) => !value)} className="photos-slide-play">
              {playing ? '暂停' : '播放'}
            </button>
            <button
              type="button"
              className={`photos-slide-shuffle${shuffleSlide ? ' is-on' : ''}`}
              title={t('photos.shuffle')}
              aria-pressed={shuffleSlide}
              onClick={() => {
                setShuffleSlide((value) => !value);
                const order = visible.map((_, index) => index);
                for (let i = order.length - 1; i > 0; i -= 1) {
                  const j = Math.floor(Math.random() * (i + 1));
                  [order[i], order[j]] = [order[j]!, order[i]!];
                }
                setSlideOrder(order);
                setSlideIndex(0);
              }}
            >
              ⤨
            </button>
            <button
              type="button"
              onClick={() =>
                setSlideIndex((index) => (index === null ? index : (index + 1) % visible.length))
              }
              aria-label="下一张"
            >
              ›
            </button>
            <span className="photos-slide-caption">
              {visible[slideOrder[slideIndex] ?? slideIndex]!.name} · {slideIndex + 1}/{visible.length}
            </span>
            <span className={`photos-slide-progress${playing ? '' : ' is-paused'}`}>
              <span
                key={`${slideIndex}-${intervalMs}-${playing ? 'p' : 's'}`}
                className="photos-slide-progress-fill"
                style={{ animationDuration: `${intervalMs}ms` }}
              />
            </span>
            <select
              className="photos-slide-interval"
              value={intervalMs}
              onChange={(event) => setIntervalMs(Number(event.target.value))}
              onClick={(event) => event.stopPropagation()}
            >
              <option value={3000}>3s</option>
              <option value={5000}>5s</option>
              <option value={10000}>10s</option>
            </select>
            <button type="button" onClick={() => setSlideIndex(null)} className="photos-slide-close">
              关闭
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
