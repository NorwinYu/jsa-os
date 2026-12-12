import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { documentLanguage, tr } from '../../shared/i18n';
import { CITIES, CONTINENTS, type City } from './data';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

const toXY = (lon: number, lat: number, width: number, height: number): { x: number; y: number } => ({
  x: ((lon + 180) / 360) * width,
  y: ((90 - lat) / 180) * height,
});

function App(): React.ReactElement {
  const en = documentLanguage() === 'en';
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [selected, setSelected] = useState<City | null>(CITIES[0] ?? null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const draw = (): void => {
      const width = parent.clientWidth;
      const height = parent.clientHeight;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);

      ctx.fillStyle = '#0b2b45';
      ctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.translate(offset.x, offset.y);
      ctx.scale(zoom, zoom);

      // Graticule
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      for (let lon = -180; lon <= 180; lon += 30) {
        const { x } = toXY(lon, 0, width, height);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let lat = -60; lat <= 60; lat += 30) {
        const { y } = toXY(0, lat, width, height);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      ctx.fillStyle = '#2f7d5b';
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      for (const continent of CONTINENTS) {
        ctx.beginPath();
        continent.forEach(([lon, lat], index) => {
          const point = toXY(lon ?? 0, lat ?? 0, width, height);
          if (index === 0) ctx.moveTo(point.x, point.y);
          else ctx.lineTo(point.x, point.y);
        });
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      CITIES.forEach((city, index) => {
        const point = toXY(city.lon, city.lat, width, height);
        const active = selected?.id === city.id;
        ctx.beginPath();
        ctx.arc(point.x, point.y, active ? 6 : 4, 0, Math.PI * 2);
        ctx.fillStyle = active ? '#ffd60a' : '#ff9f0a';
        ctx.fill();
        if (active) {
          ctx.strokeStyle = '#ffd60a';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(point.x, point.y, 11, 0, Math.PI * 2);
          ctx.stroke();
        }
        // Alternate label sides so nearby cities (London/Paris) stay readable.
        const label = en ? city.nameEn : city.nameZh;
        const above = index % 2 === 0;
        const labelX = point.x;
        const labelY = point.y + (above ? -12 : 18);
        ctx.font = active ? '600 11.5px system-ui, sans-serif' : '11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(6, 16, 28, 0.85)';
        ctx.strokeText(label, labelX, labelY);
        ctx.fillStyle = active ? '#ffe066' : 'rgba(235, 243, 252, 0.92)';
        ctx.fillText(label, labelX, labelY);
        ctx.textAlign = 'start';
      });
      ctx.restore();
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [zoom, offset, selected, en]);

  return (
    <div className="maps">
      <div className="maps-canvas-wrap">
        <canvas
          ref={canvasRef}
          className="maps-canvas"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
          }}
          onPointerMove={(event) => {
            const state = drag.current;
            if (!state) return;
            setOffset({ x: state.ox + (event.clientX - state.x), y: state.oy + (event.clientY - state.y) });
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const width = rect.width;
            const height = rect.height;
            let best: City | null = null;
            for (const city of CITIES) {
              const point = toXY(city.lon, city.lat, width, height);
              const x = point.x * zoom + offset.x;
              const y = point.y * zoom + offset.y;
              const dx = event.clientX - rect.left - x;
              const dy = event.clientY - rect.top - y;
              if (Math.hypot(dx, dy) < 12 && (!best || true)) best = city;
            }
            if (best) setSelected(best);
          }}
        />
      </div>

      <div className="maps-bar">
        <div className="maps-info">
          {selected ? (
            <>
              <span className="maps-city">{en ? selected.nameEn : selected.nameZh}</span>
              <span className="maps-coord">
                {selected.lat.toFixed(1)}°, {selected.lon.toFixed(1)}°
              </span>
            </>
          ) : (
            <span className="maps-coord">{t('maps.pick')}</span>
          )}
        </div>
        <div className="maps-controls">
          <button type="button" className="maps-button" onClick={() => setZoom((value) => Math.max(0.6, value - 0.2))}>
            −
          </button>
          <span className="maps-zoom">{Math.round(zoom * 100)}%</span>
          <button type="button" className="maps-button" onClick={() => setZoom((value) => Math.min(3, value + 0.2))}>
            +
          </button>
          <button
            type="button"
            className="maps-button"
            onClick={() => {
              setZoom(1);
              setOffset({ x: 0, y: 0 });
            }}
          >
            {t('maps.reset')}
          </button>
        </div>
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
