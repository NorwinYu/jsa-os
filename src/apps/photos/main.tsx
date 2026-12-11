import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { path, sys } from '@js-anything/sdk';
import './style.css';

const DIR = '/home/图片';
const MAX_PHOTOS = 80;

interface Photo {
  name: string;
  size: number;
  mtime: number;
  url: string;
}

type SortKey = 'name' | 'mtime' | 'size';

function App() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [slideIndex, setSlideIndex] = useState<number | null>(null);
  const [playing, setPlaying] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [cell, setCell] = useState(150);

  const urlsRef = useRef<string[]>([]);
  const tokenRef = useRef(0);

  const refresh = async (): Promise<void> => {
    const token = ++tokenRef.current;
    setLoading(true);
    const next: Photo[] = [];
    let entries: { name: string; type: 'file' | 'dir'; size: number; mtime: number }[] = [];
    try {
      entries = await sys.fs.readdir(DIR);
    } catch {
      setStatus(`${DIR} 不存在`);
    }

    const names = entries
      .filter((entry) => entry.type === 'file' && /\.png$/i.test(entry.name))
      .map((entry) => ({ name: entry.name, size: entry.size, mtime: entry.mtime }))
      .slice(0, MAX_PHOTOS);

    for (const item of names) {
      try {
        const bytes = await sys.fs.readFile(path.join(DIR, item.name));
        if (token !== tokenRef.current) return;
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const url = URL.createObjectURL(new Blob([buffer], { type: 'image/png' }));
        urlsRef.current.push(url);
        next.push({ name: item.name, size: item.size, mtime: item.mtime, url });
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
    if (selected && !next.some((photo) => photo.name === selected)) setSelected(null);
    setLoading(false);
    if (next.length === 0) setStatus(`${DIR} 里还没有图片，可以用画图存一张`);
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

  const step = (delta: number): void => {
    if (sortedPhotos.length === 0) return;
    const current = sortedPhotos.findIndex((photo) => photo.name === selected);
    const next = (current + delta + sortedPhotos.length) % sortedPhotos.length;
    const target = sortedPhotos[next];
    if (target) setSelected(target.name);
  };

  const startSlideshow = (): void => {
    if (sortedPhotos.length === 0) return;
    const index = sortedPhotos.findIndex((photo) => photo.name === selected);
    setSlideIndex(index >= 0 ? index : 0);
    setPlaying(true);
  };

  useEffect(() => {
    if (slideIndex === null || !playing || photos.length < 2) return;
    const timer = setInterval(() => {
      setSlideIndex((index) => (index === null ? index : (index + 1) % sortedPhotos.length));
    }, 3000);
    return () => clearInterval(timer);
  }, [slideIndex, playing, sortedPhotos.length]);

  useEffect(() => {
    if (slideIndex === null) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setSlideIndex(null);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setSlideIndex((index) => (index === null ? index : (index + 1) % sortedPhotos.length));
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setSlideIndex((index) => (index === null ? index : (index - 1 + sortedPhotos.length) % sortedPhotos.length));
      } else if (event.key === ' ') {
        event.preventDefault();
        setPlaying((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [slideIndex, sortedPhotos.length]);

  const openSelected = async (): Promise<void> => {
    if (!selected) return;
    try {
      await sys.proc.open(path.join(DIR, selected));
    } catch {
      setStatus('无法打开');
    }
  };

  const removeSelected = async (): Promise<void> => {
    if (!selected) return;
    const answer = await sys.dialog.message({
      title: '删除图片',
      message: `要删除“${selected}”吗？`,
      buttons: ['取消', '删除'],
    });
    if (answer !== 1) return;
    try {
      await sys.fs.unlink(path.join(DIR, selected));
      setSelected(null);
      await refresh();
    } catch {
      setStatus('删除失败');
    }
  };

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
          刷新
        </button>
        <button type="button" onClick={() => void openSelected()} disabled={!selected}>
          打开
        </button>
        <button type="button" onClick={() => void removeSelected()} disabled={!selected}>
          删除
        </button>
        <button type="button" onClick={() => step(-1)} disabled={photos.length < 2}>
          上一张
        </button>
        <button type="button" onClick={() => step(1)} disabled={photos.length < 2}>
          下一张
        </button>
        <button type="button" onClick={startSlideshow} disabled={photos.length === 0}>
          幻灯片
        </button>
        <select
          className="photos-sort"
          value={sortKey}
          onChange={(event) => setSortKey(event.target.value as SortKey)}
        >
          <option value="name">按名称</option>
          <option value="mtime">按日期</option>
          <option value="size">按大小</option>
        </select>
        <button type="button" onClick={() => setSortDir((dir) => (dir === 1 ? -1 : 1))} title="切换排序方向">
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
              {size === 110 ? '小' : size === 150 ? '中' : '大'}
            </button>
          ))}
        </span>
        <span className="photos-count">{photos.length} 张</span>
      </div>

      {photos.length === 0 ? (
        <div className="photos-empty">
          <div>{loading ? '正在读取…' : `${DIR} 里还没有图片`}</div>
          {!loading ? <div className="photos-hint">用画图画一张，保存到“图片”目录</div> : null}
        </div>
      ) : (
        <div className="photos-grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${cell}px, 1fr))` }}>
          {sortedPhotos.map((photo) => (
            <button
              key={photo.name}
              type="button"
              className={`photos-cell${photo.name === selected ? ' is-selected' : ''}`}
              onClick={() => setSelected(photo.name)}
              onDoubleClick={() => {
                setSelected(photo.name);
                void sys.proc.open(path.join(DIR, photo.name)).catch(() => setStatus('无法打开'));
              }}
              title={`${photo.name} · ${photo.size} B`}
            >
              <img className="photos-thumb" src={photo.url} alt={photo.name} draggable={false} />
              <span className="photos-name">{photo.name}</span>
            </button>
          ))}
        </div>
      )}

      <div className="photos-status">
        <span>{status || (selected ? selected : '选中一张图片，双击用预览打开')}</span>
      </div>

      {slideIndex !== null && sortedPhotos[slideIndex] ? (
        <div className="photos-slide" onClick={() => setSlideIndex(null)}>
          <img
            className="photos-slide-image"
            src={sortedPhotos[slideIndex].url}
            alt={sortedPhotos[slideIndex].name}
            draggable={false}
            onClick={(event) => event.stopPropagation()}
          />
          <div className="photos-slide-bar" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              onClick={() =>
                setSlideIndex((index) => (index === null ? index : (index - 1 + sortedPhotos.length) % sortedPhotos.length))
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
              onClick={() =>
                setSlideIndex((index) => (index === null ? index : (index + 1) % sortedPhotos.length))
              }
              aria-label="下一张"
            >
              ›
            </button>
            <span className="photos-slide-caption">
              {sortedPhotos[slideIndex].name} · {slideIndex + 1}/{sortedPhotos.length}
            </span>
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
