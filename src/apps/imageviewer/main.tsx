import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { path, sys } from '@js-anything/sdk';
import './style.css';

function App() {
  const [current, setCurrent] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const areaRef = useRef<HTMLDivElement>(null);
  const urlRef = useRef<string | null>(null);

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

  const load = async (target: string): Promise<void> => {
    try {
      const bytes = await sys.fs.readFile(target);
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const next = URL.createObjectURL(new Blob([buffer], { type: 'image/png' }));
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = next;
      setUrl(next);
      setCurrent(target);
      setFit(true);
      setError(null);
      void sys.win.setTitle(path.basename(target));
    } catch {
      setError('无法打开这个文件');
    }
  };

  useEffect(() => {
    const initial = sys.args[0];
    if (initial) void load(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = async (): Promise<void> => {
    const chosen = await sys.dialog.openFile({ extensions: ['.png'], startDir: '/home/图片' });
    if (chosen) await load(chosen);
  };

  const zoomBy = (factor: number): void => {
    setFit(false);
    setZoom((value) => Math.min(8, Math.max(0.1, value * factor)));
  };

  const showFit = (): void => {
    setFit(true);
    applyFit(size.width, size.height);
  };

  const actualSize = (): void => {
    setFit(false);
    setZoom(1);
  };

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
          打开
        </button>
        <span className="pv-sep" />
        <button type="button" onClick={showFit}>
          适应窗口
        </button>
        <button type="button" onClick={actualSize}>
          实际大小
        </button>
        <span className="pv-sep" />
        <button type="button" onClick={() => zoomBy(0.8)} aria-label="缩小">
          −
        </button>
        <button type="button" onClick={() => zoomBy(1.25)} aria-label="放大">
          +
        </button>
        <span className="pv-zoom">{Math.round(zoom * 100)}%</span>
      </div>

      <div className="pv-viewport" ref={areaRef}>
        {url ? (
          <img
            className="pv-image"
            src={url}
            alt={current ?? ''}
            draggable={false}
            style={size.width > 0 ? { width: size.width * zoom, height: size.height * zoom } : undefined}
            onLoad={(event) => {
              const image = event.currentTarget;
              setSize({ width: image.naturalWidth, height: image.naturalHeight });
              if (fit) applyFit(image.naturalWidth, image.naturalHeight);
            }}
          />
        ) : (
          <div className="pv-empty">
            <div className="pv-empty-title">{error ?? '没有打开图片'}</div>
            <button type="button" className="pv-open" onClick={() => void open()}>
              打开图片
            </button>
          </div>
        )}
      </div>

      <div className="pv-status">
        <span>{current ?? '未打开文件'}</span>
        <span>{size.width > 0 ? `${size.width} × ${size.height}` : ''}</span>
        <span>{Math.round(zoom * 100)}%</span>
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
