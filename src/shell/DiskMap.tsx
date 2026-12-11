import { useEffect, useRef } from 'react';
import type { Kernel } from '../kernel/kernel';

/** The 128x128 block map (spec-ui 12.3). Every render repaints it; the inspector runs at ~8fps. */
export function DiskMap({ kernel }: { kernel: Kernel }) {
  const ref = useRef<HTMLCanvasElement>(null);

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

  return <canvas ref={ref} className="insp-diskmap" style={{ width: 256, height: 256 }} />;
}
