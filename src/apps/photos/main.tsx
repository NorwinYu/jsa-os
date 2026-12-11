import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { path, sys } from '@js-anything/sdk';
import './style.css';

const DIR = '/home/图片';
const MAX_PHOTOS = 80;

interface Photo {
  name: string;
  size: number;
  url: string;
}

function App() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [slideIndex, setSlideIndex] = useState<number | null>(null);
  const [playing, setPlaying] = useState(true);

  const urlsRef = useRef<string[]>([]);
  const tokenRef = useRef(0);

  const refresh = async (): Promise<void> => {
    const token = ++tokenRef.current;
    setLoading(true);
    const next: Photo[] = [];
    let entries: { name: string; type: 'file' | 'dir'; size: number }[] = [];
    try {
      entries = await sys.fs.readdir(DIR);
    } catch {
      setStatus(`${DIR} 不存在`);
    }

    const names = entries
      .filter((entry) => entry.type === 'file' && /\.png$/i.test(entry.name))
      .map((entry) => ({ name: entry.name, size: entry.size }))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }))
      .slice(0, MAX_PHOTOS);

    for (const item of names) {
      try {
        const bytes = await sys.fs.readFile(path.join(DIR, item.name));
        if (token !== tokenRef.current) return;
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const url = URL.createObjectURL(new Blob([buffer], { type: 'image/png' }));
        urlsRef.current.push(url);
        next.push({ name: item.name, size: item.size, url });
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

  const step = (delta: number): void => {
    if (photos.length === 0) return;
    const current = photos.findIndex((photo) => photo.name === selected);
    const next = (current + delta + photos.length) % photos.length;
    const target = photos[next];
    if (target) setSelected(target.name);
  };

  const startSlideshow = (): void => {
    if (photos.length === 0) return;
    const index = photos.findIndex((photo) => photo.name === selected);
    setSlideIndex(index >= 0 ? index : 0);
    setPlaying(true);
  };

  useEffect(() => {
    if (slideIndex === null || !playing || photos.length < 2) return;
    const timer = setInterval(() => {
      setSlideIndex((index) => (index === null ? index : (index + 1) % photos.length));
    }, 3000);
    return () => clearInterval(timer);
  }, [slideIndex, playing, photos.length]);

  useEffect(() => {
    if (slideIndex === null) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setSlideIndex(null);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setSlideIndex((index) => (index === null ? index : (index + 1) % photos.length));
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setSlideIndex((index) => (index === null ? index : (index - 1 + photos.length) % photos.length));
      } else if (event.key === ' ') {
        event.preventDefault();
        setPlaying((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [slideIndex, photos.length]);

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
        <span className="photos-count">{photos.length} 张</span>
      </div>

      {photos.length === 0 ? (
        <div className="photos-empty">
          <div>{loading ? '正在读取…' : `${DIR} 里还没有图片`}</div>
          {!loading ? <div className="photos-hint">用画图画一张，保存到“图片”目录</div> : null}
        </div>
      ) : (
        <div className="photos-grid">
          {photos.map((photo) => (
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

      {slideIndex !== null && photos[slideIndex] ? (
        <div className="photos-slide" onClick={() => setSlideIndex(null)}>
          <img
            className="photos-slide-image"
            src={photos[slideIndex].url}
            alt={photos[slideIndex].name}
            draggable={false}
            onClick={(event) => event.stopPropagation()}
          />
          <div className="photos-slide-bar" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              onClick={() => setSlideIndex((index) => (index === null ? index : (index - 1 + photos.length) % photos.length))}
              aria-label="上一张"
            >
              ‹
            </button>
            <button type="button" onClick={() => setPlaying((value) => !value)} className="photos-slide-play">
              {playing ? '暂停' : '播放'}
            </button>
            <button
              type="button"
              onClick={() => setSlideIndex((index) => (index === null ? index : (index + 1) % photos.length))}
              aria-label="下一张"
            >
              ›
            </button>
            <span className="photos-slide-caption">
              {photos[slideIndex].name} · {slideIndex + 1}/{photos.length}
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
