import { useEffect, useRef, useState } from 'react';
import { documentLanguage, tr } from '../../shared/i18n';
import { createRoot } from 'react-dom/client';
import { path, sys } from '@js-anything/sdk';
import { IMAGE_EXTENSIONS, imageMime, isImageName } from '../../shared/image-utils';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

function App() {
  const [current, setCurrent] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [siblings, setSiblings] = useState<string[]>([]);
  const [meta, setMeta] = useState<{ size: number; mtime: number } | null>(null);
  const [turn, setTurn] = useState(0);
  const [flip, setFlip] = useState(false);
  const [note, setNote] = useState('');
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const panDrag = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);

  const areaRef = useRef<HTMLDivElement>(null);
  const urlRef = useRef<string | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const applyFit = (width: number, height: number): void => {
    const area = areaRef.current;
    if (!area || width === 0 || height === 0) return;
    const scale = Math.min((area.clientWidth - 28) / width, (area.clientHeight - 28) / height, 1);
    setZoom(scale > 0 ? scale : 1);
  };

  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const observer = new ResizeObserver(() => {
      if (fit) applyFit(size.width, size.height);
    });
    observer.observe(area);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit, size]);

  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const index = current ? siblings.indexOf(current) : -1;

  const refreshSiblings = async (target: string): Promise<void> => {
    try {
      const dir = path.dirname(target);
      const entries = await sys.fs.readdir(dir);
      setSiblings(
        entries
          .filter((entry) => entry.type === 'file' && isImageName(entry.name))
          .map((entry) => path.join(dir, entry.name))
          .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true })),
      );
    } catch {
      setSiblings([]);
    }
  };

  const navigate = (delta: number): void => {
    if (siblings.length < 2) {
      return;
    }
    const at = siblings.indexOf(current ?? '');
    const next = siblings[(at + delta + siblings.length) % siblings.length];
    if (next) void load(next);
  };

  const formatSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const load = async (target: string): Promise<void> => {
    try {
      const bytes = await sys.fs.readFile(target);
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const next = URL.createObjectURL(new Blob([buffer], { type: imageMime(target) }));
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = next;
      setUrl(next);
      setCurrent(target);
      setFit(true);
      setTurn(0);
      setFlip(false);
      setError(null);
      void sys.win.setTitle(path.basename(target));
      try {
        const stat = await sys.fs.stat(target);
        setMeta({ size: stat.size, mtime: stat.mtime });
      } catch {
        setMeta(null);
      }
      await refreshSiblings(target);
    } catch {
      setError(t('pv.openFailed'));
    }
  };

  useEffect(() => {
    const initial = sys.args[0];
    if (initial) void load(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveAs = async (): Promise<void> => {
    const image = imgRef.current;
    if (!image || !current || image.naturalWidth === 0) return;
    const rotated = turn % 2 === 1;
    const canvas = document.createElement('canvas');
    canvas.width = rotated ? image.naturalHeight : image.naturalWidth;
    canvas.height = rotated ? image.naturalWidth : image.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((turn * 90 * Math.PI) / 180);
    if (flip) context.scale(-1, 1);
    context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const base = path.basename(current).replace(/\.[^.]+$/, '');
    try {
      const chosen = await sys.dialog.saveFile({
        defaultName: `${base}${t('pv.copySuffix')}.png`,
        extensions: ['.png'],
        startDir: path.dirname(current),
      });
      if (!chosen) return;
      await sys.fs.writeFile(chosen, bytes);
      setNote(`${t('pv.savedTo')} ${chosen}`);
    } catch {
      setNote(t('pv.saveFailed'));
    }
  };

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(''), 4000);
    return () => clearTimeout(timer);
  }, [note]);

  const open = async (): Promise<void> => {
    const chosen = await sys.dialog.openFile({ extensions: [...IMAGE_EXTENSIONS], startDir: '/home/图片' });
    if (chosen) await load(chosen);
  };

  const zoomBy = (factor: number): void => {
    setFit(false);
    setZoom((value) => Math.min(8, Math.max(0.1, value * factor)));
  };

  const showFit = (): void => {
    setFit(true);
    setPan({ x: 0, y: 0 });
    applyFit(size.width, size.height);
  };

  const actualSize = (): void => {
    setFit(false);
    setPan({ x: 0, y: 0 });
    setZoom(1);
  };

  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const onWheel = (event: WheelEvent): void => {
      if (!url) return;
      event.preventDefault();
      zoomBy(event.deltaY < 0 ? 1.1 : 0.9);
    };
    area.addEventListener('wheel', onWheel, { passive: false });
    return () => area.removeEventListener('wheel', onWheel);
  }, [url]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing) return;
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.code === 'KeyO') {
        event.preventDefault();
        void open();
        return;
      }
      if (modifier) return;
      if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoomBy(1.25);
      } else if (event.key === '-') {
        event.preventDefault();
        zoomBy(0.8);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        navigate(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        navigate(1);
      } else if (event.key === '0') {
        event.preventDefault();
        showFit();
      } else if (event.key === '1') {
        event.preventDefault();
        actualSize();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);

  return (
    <div className="pv">
      <div className="pv-toolbar">
        <button type="button" onClick={() => void open()}>
          {t('pv.open')}
        </button>
        <button type="button" onClick={() => void saveAs()} disabled={!url}>
          {t('pv.saveAs')}
        </button>
        <span className="pv-sep" />
        <button type="button" onClick={() => navigate(-1)} disabled={siblings.length < 2} aria-label={t('pv.prev')}>
          ‹
        </button>
        <button type="button" onClick={() => navigate(1)} disabled={siblings.length < 2} aria-label={t('pv.next')}>
          ›
        </button>
        <span className="pv-sep" />
        <button type="button" onClick={showFit}>
          {t('pv.fit')}
        </button>
        <button type="button" onClick={actualSize}>
          {t('pv.actual')}
        </button>
        <span className="pv-sep" />
        <button type="button" onClick={() => setTurn((value) => (value + 3) % 4)} title={t('pv.rotateLeft')}>
          ↺
        </button>
        <button type="button" onClick={() => setTurn((value) => (value + 1) % 4)} title={t('pv.rotateRight')}>
          ↻
        </button>
        <button
          type="button"
          className={flip ? 'pv-flip is-on' : 'pv-flip'}
          onClick={() => setFlip((value) => !value)}
          title={t('pv.flipH')}
        >
          ⇋
        </button>
        <span className="pv-sep" />
        <button type="button" onClick={() => zoomBy(0.8)} aria-label={t('pv.zoomOut')}>
          −
        </button>
        <button type="button" onClick={() => zoomBy(1.25)} aria-label={t('pv.zoomIn')}>
          +
        </button>
        <span className="pv-zoom">{Math.round(zoom * 100)}%</span>
      </div>

      <div
        className="pv-viewport"
        ref={areaRef}
        onPointerDown={(event) => {
          if (!url || event.button !== 0) return;
          panDrag.current = { x: pan.x, y: pan.y, startX: event.clientX, startY: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const drag = panDrag.current;
          if (!drag) return;
          setPan({ x: drag.x + event.clientX - drag.startX, y: drag.y + event.clientY - drag.startY });
        }}
        onPointerUp={(event) => {
          panDrag.current = null;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onDoubleClick={() => {
          if (!url) return;
          if (fit) actualSize();
          else showFit();
        }}
      >
        {url ? (
          <div
            className="pv-frame"
            style={
              size.width > 0
                ? turn % 2 === 1
                  ? { width: size.height * zoom, height: size.width * zoom }
                  : { width: size.width * zoom, height: size.height * zoom }
                : undefined
            }
          >
            <img
              ref={imgRef}
              className="pv-image"
              src={url}
              alt={current ?? ''}
              draggable={false}
              style={
                size.width > 0
                  ? {
                      width: size.width * zoom,
                      height: size.height * zoom,
                      transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) rotate(${turn * 90}deg) scaleX(${flip ? -1 : 1})`,
                    }
                  : undefined
              }
              onLoad={(event) => {
                const image = event.currentTarget;
                setSize({ width: image.naturalWidth, height: image.naturalHeight });
                if (fit) applyFit(image.naturalWidth, image.naturalHeight);
              }}
            />
          </div>
        ) : (
          <div className="pv-empty">
            <div className="pv-empty-title">{error ?? t('pv.noImage')}</div>
            <button type="button" className="pv-open" onClick={() => void open()}>
              {t('pv.openImage')}
            </button>
          </div>
        )}
      </div>

      <div className="pv-status">
        <span>{note || current || t('pv.noFile')}</span>
        <span>
          {index >= 0 ? `${index + 1}/${siblings.length} · ` : ''}
          {size.width > 0 ? `${size.width} × ${size.height}` : ''}
          {meta ? ` · ${formatSize(meta.size)}` : ''}
          {meta ? ` · ${new Date(meta.mtime).toLocaleString('zh-CN', { hour12: false })}` : ''}
        </span>
        <span>{Math.round(zoom * 100)}%</span>
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
