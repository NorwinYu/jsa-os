import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import type { Kernel } from '../kernel/kernel';

const GRID = 128;
const MAP_SIZE = 256;
const CELL = MAP_SIZE / GRID;

interface Tip {
  text: string;
  left: number;
  top: number;
}

/** The 128x128 block map (spec-ui 12.3). Every render repaints it; the inspector runs at ~8fps. */
export function DiskMap({ kernel }: { kernel: Kernel }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);

  const showTip = (event: ReactMouseEvent<HTMLCanvasElement>): void => {
    const canvas = ref.current;
    if (!canvas) return;
    let fs;
    try {
      fs = kernel.fs;
    } catch {
      return;
    }

    const layout = fs.layout();
    const rect = canvas.getBoundingClientRect();
    const scale = MAP_SIZE / rect.width;
    const x = (event.clientX - rect.left) * scale;
    const y = (event.clientY - rect.top) * scale;
    const column = Math.floor(x / CELL);
    const row = Math.floor(y / CELL);
    const block = row * GRID + column;
    if (block < 0 || block >= layout.blockCount) {
      setTip(null);
      return;
    }

    const bitmap = fs.bitmapSnapshot();
    const used = ((bitmap[block >> 3] ?? 0) & (1 << (block & 7))) !== 0;

    let region = '数据区';
    if (block === 0) region = '超级块';
    else if (block >= layout.bitmapStart && block < layout.bitmapStart + layout.bitmapBlocks) region = '块位图';
    else if (block >= layout.dataStart) region = '数据区';
    else region = '索引节点表';

    let text = `块 ${block} · ${region} · ${used ? '已使用' : '空闲'}`;
    if (region === '索引节点表') {
      const first = (block - layout.inodeTableStart) * 32;
      text += ` · 索引节点 ${first}–${first + 31}`;
    }

    setTip({
      text,
      left: Math.min(Math.max(x, 70), MAP_SIZE - 70),
      top: Math.max(y - 8, 12),
    });
  };

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    let fs;
    try {
      fs = kernel.fs;
    } catch {
      return;
    }

    const layout = fs.layout();
    const bitmap = fs.bitmapSnapshot();
    const ratio = window.devicePixelRatio || 1;
    const size = 256;
    if (canvas.width !== size * ratio) {
      canvas.width = size * ratio;
      canvas.height = size * ratio;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, size, size);

    for (let block = 0; block < layout.blockCount; block += 1) {
      const used = ((bitmap[block >> 3] ?? 0) & (1 << (block & 7))) !== 0;
      let color = used ? '#636366' : '#2c2c2e';
      if (block === 0) color = '#bf5af2';
      else if (block >= layout.bitmapStart && block < layout.bitmapStart + layout.bitmapBlocks) color = '#0a84ff';
      else if (block >= layout.dataStart) color = used ? '#636366' : '#2c2c2e';
      else color = '#64d2ff';

      context.fillStyle = color;
      context.fillRect((block & 127) * 2, (block >> 7) * 2, 2, 2);
    }

    const now = performance.now();
    for (const event of kernel.bus.history()) {
      const age = now - event.t;
      const data = event.data as { block?: number } | undefined;
      if (age > 800 || typeof data?.block !== 'number') continue;

      let color: string | null = null;
      if (event.type === 'disk.read') color = `rgba(48, 209, 88, ${Math.max(0, 1 - age / 600)})`;
      else if (event.type === 'disk.write') color = `rgba(255, 69, 58, ${Math.max(0, 1 - age / 800)})`;
      else if (event.type === 'cache.dirty') color = '#ff9f0a';
      if (!color) continue;

      context.fillStyle = color;
      context.fillRect((data.block & 127) * 2, (data.block >> 7) * 2, 2, 2);
    }
  });

  return (
    <div className="insp-diskmap-wrap">
      <canvas
        ref={ref}
        className="insp-diskmap"
        style={{ width: MAP_SIZE, height: MAP_SIZE }}
        onMouseMove={showTip}
        onMouseLeave={() => setTip(null)}
      />
      {tip ? (
        <div className="insp-diskmap-tip" style={{ left: tip.left, top: tip.top }}>
          {tip.text}
        </div>
      ) : null}
    </div>
  );
}
