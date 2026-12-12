import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { documentLanguage, tr } from '../../shared/i18n';
import { createRoot } from 'react-dom/client';
import { path, sys, SysError } from '@js-anything/sdk';
import { IMAGE_EXTENSIONS, imageMime } from '../../shared/image-utils';
import './style.css';

type Tool = 'brush' | 'eraser' | 'line' | 'rect' | 'ellipse' | 'fill' | 'picker' | 'text' | 'select';

const t = (key: string): string => tr(documentLanguage(), key);

const TOOLS: { id: Tool; label: string }[] = [
  { id: 'brush', label: 'paint.brush' },
  { id: 'eraser', label: 'paint.eraser' },
  { id: 'line', label: 'paint.line' },
  { id: 'rect', label: 'paint.rect' },
  { id: 'ellipse', label: 'paint.ellipse' },
  { id: 'fill', label: 'paint.fill' },
  { id: 'picker', label: 'paint.picker' },
  { id: 'text', label: 'paint.text' },
  { id: 'select', label: 'paint.select' },
];

/** Toolbar glyphs drawn as SVG so they stay crisp at any size. */
function ToolIcon({ tool }: { tool: Tool }) {
  const common = {
    width: 15,
    height: 15,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.4,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (tool === 'brush') {
    return (
      <svg {...common}>
        <path d="M11.5 2.5 13.5 4.5 7 11H5v-2l6.5-6.5Z" />
        <path d="M4.5 11.5c-1 .6-1.6 1.6-1.8 2.8 1.2-.2 2.2-.8 2.8-1.8" />
      </svg>
    );
  }
  if (tool === 'eraser') {
    return (
      <svg {...common}>
        <rect x="3" y="6" width="10" height="6" rx="1.4" transform="rotate(-24 8 9)" />
        <path d="M4 13h9" />
      </svg>
    );
  }
  if (tool === 'line') {
    return (
      <svg {...common}>
        <path d="M3 13 13 3" />
      </svg>
    );
  }
  if (tool === 'select') {
    return (
      <svg {...common}>
        <rect x="3" y="3.5" width="10" height="9" rx="1" strokeDasharray="2 2" />
        <path d="M3 8h1.4M6.3 8h1.4M9.6 8h1.4M12 8h1" strokeWidth="0.9" />
      </svg>
    );
  }
  if (tool === 'rect') {
    return (
      <svg {...common}>
        <rect x="3" y="4" width="10" height="8" rx="1" />
      </svg>
    );
  }
  if (tool === 'ellipse') {
    return (
      <svg {...common}>
        <ellipse cx="8" cy="8" rx="5" ry="4" />
      </svg>
    );
  }
  if (tool === 'fill') {
    return (
      <svg {...common}>
        <path d="M6 2.5 12.5 9 7 14 2 9l5.5-5.5Z" />
        <path d="M3.4 10.2 6 12.8" />
      </svg>
    );
  }
  if (tool === 'picker') {
    return (
      <svg {...common}>
        <path d="M3 13v-2l7-7 2 2-7 7H3Z" />
        <path d="m10 4 2 2" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M4 4h8M8 4v8M6 12h4" />
    </svg>
  );
}

const COLORS = [
  '#000000', '#ffffff', '#8e8e93', '#ff3b30', '#ff9500', '#ffcc00',
  '#34c759', '#00c7be', '#0a84ff', '#5856d6', '#af52de', '#a2845e',
];

const MAX_UNDO = 20;
const MAX_DIMENSION = 4096;
const TOLERANCE = 32;
const DEFAULT_SIZE = { width: 800, height: 600 };

const ERROR_TEXT: Record<string, string> = {
  ENOENT: t('fm.notFound'),
  EACCES: t('fm.noAccess'),
  ENOSPC: t('fm.noSpace'),
  ENAMETOOLONG: t('fm.nameTooLong'),
};

function describe(err: unknown): string {
  if (err instanceof SysError) return `${ERROR_TEXT[err.code] ?? t('fm.failed')}${documentLanguage() === 'en' ? ' (' + err.code + ')' : '（' + err.code + '）'}`;
  return t('fm.failed');
}

interface Point {
  x: number;
  y: number;
}

type Drawing =
  | { mode: 'freehand'; last: Point }
  | { mode: 'shape'; tool: 'line' | 'rect' | 'ellipse'; start: Point; end: Point }
  | { mode: 'select'; start: Point; end: Point };

interface Selection {
  x: number;
  y: number;
  w: number;
  h: number;
}

function App() {
  const [tool, setTool] = useState<Tool>('brush');
  const [fillShape, setFillShape] = useState(false);
  const [textEdit, setTextEdit] = useState<{ x: number; y: number; value: string } | null>(null);
  const textEditRef = useRef<{ x: number; y: number; value: string } | null>(null);
  textEditRef.current = textEdit;
  const textInputRef = useRef<HTMLInputElement>(null);
  const [color, setColor] = useState('#000000');
  const [recentColors, setRecentColors] = useState<string[]>([]);
  const [size, setSize] = useState(4);
  const [current, setCurrent] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [canvasSize, setCanvasSize] = useState(DEFAULT_SIZE);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const selectionRef = useRef<Selection | null>(null);
  selectionRef.current = selection;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const undoRef = useRef<ImageData[]>([]);
  const redoRef = useRef<ImageData[]>([]);
  const drawingRef = useRef<Drawing | null>(null);
  const lastToolRef = useRef<Tool>('brush');

  const toolRef = useRef(tool);
  const fillShapeRef = useRef(fillShape);
  fillShapeRef.current = fillShape;
  const colorRef = useRef(color);
  const sizeRef = useRef(size);
  const dirtyRef = useRef(dirty);
  const pathRef = useRef(current);
  const sizeRef2 = useRef(canvasSize);
  toolRef.current = tool;
  colorRef.current = color;
  sizeRef.current = size;
  dirtyRef.current = dirty;
  pathRef.current = current;
  sizeRef2.current = canvasSize;

  const mainCtx = (): CanvasRenderingContext2D | null => canvasRef.current?.getContext('2d') ?? null;
  const previewCtx = (): CanvasRenderingContext2D | null => previewRef.current?.getContext('2d') ?? null;

  const title = (target: string | null, edited: boolean): void => {
    const base = target ? path.basename(target) : t('paint.untitled');
    void sys.win.setTitle(base + (edited ? t('paint.edited') : ''));
  };

  useEffect(() => {
    title(current, dirty);
  }, [current, dirty]);

  // Initial white canvas.
  useEffect(() => {
    const canvas = canvasRef.current;
    const preview = previewRef.current;
    if (!canvas || !preview) return;
    canvas.width = DEFAULT_SIZE.width;
    canvas.height = DEFAULT_SIZE.height;
    preview.width = DEFAULT_SIZE.width;
    preview.height = DEFAULT_SIZE.height;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const initial = sys.args[0];
    if (initial) void loadImage(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const snapshot = (): ImageData | null => {
    const context = mainCtx();
    const canvas = canvasRef.current;
    if (!context || !canvas) return null;
    return context.getImageData(0, 0, canvas.width, canvas.height);
  };

  const refreshFlags = (): void => {
    setCanUndo(undoRef.current.length > 0);
    setCanRedo(redoRef.current.length > 0);
  };

  const pushUndo = (): void => {
    const image = snapshot();
    if (!image) return;
    undoRef.current.push(image);
    if (undoRef.current.length > MAX_UNDO) undoRef.current.shift();
    redoRef.current = [];
    setDirty(true);
    refreshFlags();
  };

  const undo = (): void => {
    const context = mainCtx();
    const image = undoRef.current.pop();
    const now = snapshot();
    if (!context || !image || !now) return;
    redoRef.current.push(now);
    context.putImageData(image, 0, 0);
    setDirty(true);
    refreshFlags();
  };

  const redo = (): void => {
    const context = mainCtx();
    const image = redoRef.current.pop();
    const now = snapshot();
    if (!context || !image || !now) return;
    undoRef.current.push(now);
    context.putImageData(image, 0, 0);
    setDirty(true);
    refreshFlags();
  };

  const styleFor = (context: CanvasRenderingContext2D, activeTool: Tool): void => {
    context.strokeStyle = activeTool === 'eraser' ? '#ffffff' : colorRef.current;
    context.fillStyle = activeTool === 'eraser' ? '#ffffff' : colorRef.current;
    context.lineWidth = sizeRef.current;
    context.lineCap = 'round';
    context.lineJoin = 'round';
  };

  const pointFrom = (event: ReactPointerEvent<HTMLCanvasElement>): Point => {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
    return {
      x: Math.min(canvas.width, Math.max(0, x)),
      y: Math.min(canvas.height, Math.max(0, y)),
    };
  };

  const dot = (context: CanvasRenderingContext2D, point: Point): void => {
    styleFor(context, toolRef.current);
    context.beginPath();
    context.arc(point.x, point.y, sizeRef.current / 2, 0, Math.PI * 2);
    context.fill();
  };

  const segment = (context: CanvasRenderingContext2D, from: Point, to: Point): void => {
    styleFor(context, toolRef.current);
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.stroke();
  };

  const constrain = (start: Point, end: Point, activeTool: Tool, shift: boolean): Point => {
    if (!shift) return end;
    const dx = end.x - start.x;
    const dy = end.y - start.y;

    if (activeTool === 'line') {
      const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      const length = Math.hypot(dx, dy);
      return { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length };
    }

    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return { x: start.x + Math.sign(dx) * side, y: start.y + Math.sign(dy) * side };
  };

  const drawShape = (context: CanvasRenderingContext2D, activeTool: Tool, start: Point, end: Point): void => {
    styleFor(context, activeTool);
    context.beginPath();
    if (activeTool === 'line') {
      context.moveTo(start.x, start.y);
      context.lineTo(end.x, end.y);
    } else if (activeTool === 'rect') {
      context.rect(start.x, start.y, end.x - start.x, end.y - start.y);
    } else {
      const cx = (start.x + end.x) / 2;
      const cy = (start.y + end.y) / 2;
      context.ellipse(cx, cy, Math.abs(end.x - start.x) / 2, Math.abs(end.y - start.y) / 2, 0, 0, Math.PI * 2);
    }
    if (activeTool !== 'line' && fillShapeRef.current) context.fill();
    else context.stroke();
  };

  const parseColor = (hex: string): [number, number, number, number] => {
    const value = hex.replace('#', '');
    return [
      parseInt(value.slice(0, 2), 16),
      parseInt(value.slice(2, 4), 16),
      parseInt(value.slice(4, 6), 16),
      255,
    ];
  };

  /** Scanline flood fill with a tolerance, so anti-aliased edges do not leave a ring (spec-ui 11.2). */
  const floodFill = (start: Point): void => {
    const context = mainCtx();
    const canvas = canvasRef.current;
    if (!context || !canvas) return;

    const width = canvas.width;
    const height = canvas.height;
    const image = context.getImageData(0, 0, width, height);
    const data = image.data;
    const sx = Math.floor(start.x);
    const sy = Math.floor(start.y);
    if (sx < 0 || sy < 0 || sx >= width || sy >= height) return;

    const target = parseColor(colorRef.current);
    const origin = (sy * width + sx) * 4;
    const sr = data[origin] ?? 0;
    const sg = data[origin + 1] ?? 0;
    const sb = data[origin + 2] ?? 0;
    const sa = data[origin + 3] ?? 0;

    const same = (index: number): boolean =>
      Math.abs((data[index] ?? 0) - sr) <= TOLERANCE &&
      Math.abs((data[index + 1] ?? 0) - sg) <= TOLERANCE &&
      Math.abs((data[index + 2] ?? 0) - sb) <= TOLERANCE &&
      Math.abs((data[index + 3] ?? 0) - sa) <= TOLERANCE;

    if (
      Math.abs(sr - (target[0] ?? 0)) <= TOLERANCE &&
      Math.abs(sg - (target[1] ?? 0)) <= TOLERANCE &&
      Math.abs(sb - (target[2] ?? 0)) <= TOLERANCE
    ) {
      return; // already this colour
    }

    pushUndo();

    const seen = new Uint8Array(width * height);
    const stack: number[] = [sx, sy];

    while (stack.length > 0) {
      const y = stack.pop() as number;
      const x = stack.pop() as number;
      if (seen[y * width + x]) continue;

      let left = x;
      while (left > 0 && !seen[y * width + left - 1] && same(((y * width + left - 1) * 4))) left -= 1;
      let right = x;
      while (right < width - 1 && !seen[y * width + right + 1] && same(((y * width + right + 1) * 4))) right += 1;

      for (let i = left; i <= right; i += 1) {
        seen[y * width + i] = 1;
        const index = (y * width + i) * 4;
        data[index] = target[0];
        data[index + 1] = target[1];
        data[index + 2] = target[2];
        data[index + 3] = target[3];
      }

      for (let i = left; i <= right; i += 1) {
        if (y > 0 && !seen[(y - 1) * width + i] && same(((y - 1) * width + i) * 4)) stack.push(i, y - 1);
        if (y < height - 1 && !seen[(y + 1) * width + i] && same(((y + 1) * width + i) * 4)) stack.push(i, y + 1);
      }
    }

    context.putImageData(image, 0, 0);
    setDirty(true);
  };

  const rememberColor = (next: string): void => {
    setColor(next);
    setRecentColors((previous) => [next, ...previous.filter((item) => item !== next)].slice(0, 6));
  };

  const pickColor = (point: Point): void => {
    const context = mainCtx();
    const canvas = canvasRef.current;
    if (!context || !canvas) return;
    const [r, g, b] = context.getImageData(
      Math.min(canvas.width - 1, Math.max(0, Math.floor(point.x))),
      Math.min(canvas.height - 1, Math.max(0, Math.floor(point.y))),
      1,
      1,
    ).data;
    const hex = `#${[r, g, b].map((value) => (value ?? 0).toString(16).padStart(2, '0')).join('')}`;
    rememberColor(hex);
    setTool(lastToolRef.current);
  };

  const clearPreview = (): void => {
    const context = previewCtx();
    const preview = previewRef.current;
    if (context && preview) context.clearRect(0, 0, preview.width, preview.height);
  };

  const commitText = (value: string): void => {
    const editor = textEditRef.current;
    if (!editor) return;
    setTextEdit(null);
    textEditRef.current = null;
    if (value.trim() === '') return;
    const context = mainCtx();
    if (!context) return;
    pushUndo();
    context.fillStyle = colorRef.current;
    context.textBaseline = 'top';
    context.font = `${Math.max(sizeRef.current, 16)}px -apple-system, "PingFang SC", "Helvetica Neue", sans-serif`;
    context.fillText(value, editor.x, editor.y);
    setDirty(true);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic or already-released pointers cannot be captured; drawing still works.
    }
    const point = pointFrom(event);
    const active = toolRef.current;

    if (active === 'text') {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const x = Math.max(0, Math.min(canvas.width - 4, point.x));
      const y = Math.max(0, Math.min(canvas.height - 4, point.y));
      const editor = { x, y, value: '' };
      setTextEdit(editor);
      textEditRef.current = editor;
      requestAnimationFrame(() => textInputRef.current?.focus());
      return;
    }

    if (active === 'picker') {
      pickColor(point);
      return;
    }
    if (active === 'fill') {
      floodFill(point);
      return;
    }
    if (active === 'select') {
      drawingRef.current = { mode: 'select', start: point, end: point };
      setSelection({ x: point.x, y: point.y, w: 0, h: 0 });
      return;
    }
    if (active === 'brush' || active === 'eraser') {
      pushUndo();
      const context = mainCtx();
      if (context) dot(context, point);
      drawingRef.current = { mode: 'freehand', last: point };
      return;
    }
    drawingRef.current = { mode: 'shape', tool: active, start: point, end: point };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const drawing = drawingRef.current;
    if (!drawing) return;
    const point = pointFrom(event);

    if (drawing.mode === 'freehand') {
      const context = mainCtx();
      if (context) segment(context, drawing.last, point);
      drawing.last = point;
      return;
    }

    if (drawing.mode === 'select') {
      drawing.end = point;
      const canvas = canvasRef.current;
      const maxW = canvas?.width ?? 0;
      const maxH = canvas?.height ?? 0;
      const x = Math.max(0, Math.min(maxW, Math.min(drawing.start.x, point.x)));
      const y = Math.max(0, Math.min(maxH, Math.min(drawing.start.y, point.y)));
      const w = Math.max(0, Math.min(maxW, Math.max(drawing.start.x, point.x)) - x);
      const h = Math.max(0, Math.min(maxH, Math.max(drawing.start.y, point.y)) - y);
      setSelection({ x, y, w, h });
      return;
    }

    drawing.end = point;
    const context = previewCtx();
    if (!context) return;
    clearPreview();
    context.globalAlpha = 0.75;
    drawShape(context, drawing.tool, drawing.start, constrain(drawing.start, point, drawing.tool, event.shiftKey));
    context.globalAlpha = 1;
  };

  const finishStroke = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const drawing = drawingRef.current;
    drawingRef.current = null;
    if (!drawing) return;
    if (drawing.mode === 'select') {
      const canvas = canvasRef.current;
      const maxW = canvas?.width ?? 0;
      const maxH = canvas?.height ?? 0;
      const x = Math.max(0, Math.min(maxW, Math.min(drawing.start.x, drawing.end.x)));
      const y = Math.max(0, Math.min(maxH, Math.min(drawing.start.y, drawing.end.y)));
      const w = Math.min(maxW, Math.max(drawing.start.x, drawing.end.x)) - x;
      const h = Math.min(maxH, Math.max(drawing.start.y, drawing.end.y)) - y;
      setSelection(w >= 2 && h >= 2 ? { x, y, w, h } : null);
      return;
    }
    if (drawing.mode !== 'shape') return;

    const end = constrain(drawing.start, drawing.end, drawing.tool, event.shiftKey);
    clearPreview();
    pushUndo();
    const context = mainCtx();
    if (context) drawShape(context, drawing.tool, drawing.start, end);
    setDirty(true);
  };

  const showError = (err: unknown): void => {
    void sys.dialog.message({ title: t('fm.failed'), message: describe(err), kind: 'error' });
  };

  const confirmDiscard = async (): Promise<boolean> => {
    if (!dirtyRef.current) return true;
    const name = pathRef.current ? path.basename(pathRef.current) : '未命名';
    const choice = await sys.dialog.message({
      title: t('paint.savePrompt').replace('{name}', name),
      message: t('paint.loseChanges'),
      buttons: [t('fm.cancel'), t('paint.dontSave'), t('agent.save')],
    });
    if (choice === 0) return false;
    if (choice === 2) return save();
    return true;
  };

  const saveTo = async (target: string): Promise<boolean> => {
    const canvas = canvasRef.current;
    if (!canvas) return false;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) {
      void sys.dialog.message({ title: t('paint.saveFailed'), message: t('paint.noPng'), kind: 'error' });
      return false;
    }
    try {
      await sys.fs.writeFile(target, new Uint8Array(await blob.arrayBuffer()));
      setCurrent(target);
      setDirty(false);
      return true;
    } catch (err) {
      if (err instanceof SysError && err.code === 'ENOSPC') {
        void sys.dialog.message({ title: t('paint.diskFull'), message: t('paint.noSpace'), kind: 'error' });
        return false;
      }
      showError(err);
      return false;
    }
  };

  const save = async (): Promise<boolean> => {
    let target = pathRef.current;
    if (!target) {
      target = await sys.dialog.saveFile({
        defaultName: `${t('paint.untitled')}.png`,
        extensions: [...IMAGE_EXTENSIONS],
        startDir: pathRef.current ? path.dirname(pathRef.current) : '/home/图片',
      });
      if (!target) return false;
    }
    return saveTo(target);
  };

  const exportAs = async (): Promise<void> => {
    const target = await sys.dialog.saveFile({
      defaultName: `${t('paint.untitled')}.png`,
      extensions: [...IMAGE_EXTENSIONS],
      startDir: pathRef.current ? path.dirname(pathRef.current) : '/home/图片',
    });
    if (!target) return;
    const ok = await saveTo(target);
    if (ok) void sys.notify(t('paint.exported'), target).catch(() => undefined);
  };

  const applyResize = async (width: number, height: number): Promise<void> => {
    if (!Number.isFinite(width) || !Number.isFinite(height)) return;
    const w = Math.max(16, Math.min(4096, Math.round(width)));
    const h = Math.max(16, Math.min(4096, Math.round(height)));
    if (dirtyRef.current) {
      const choice = await sys.dialog.message({
        title: t('paint.resize'),
        message: t('paint.resizeWarn'),
        buttons: [t('fm.cancel'), t('paint.apply')],
        kind: 'warning',
      });
      if (choice !== 1) return;
    }
    resizeCanvas(w, h);
    setDirty(true);
  };

  const cropToSelection = (): void => {
    const sel = selection;
    const canvas = canvasRef.current;
    if (!sel || !canvas || sel.w < 2 || sel.h < 2) return;
    const context = mainCtx();
    if (!context) return;
    const data = context.getImageData(Math.round(sel.x), Math.round(sel.y), Math.round(sel.w), Math.round(sel.h));
    pushUndo();
    resizeCanvas(Math.round(sel.w), Math.round(sel.h));
    const next = mainCtx();
    if (next) next.putImageData(data, 0, 0);
    setSelection(null);
    setDirty(true);
  };

  const resizeCanvas = (width: number, height: number): void => {
    const canvas = canvasRef.current;
    const preview = previewRef.current;
    if (!canvas || !preview) return;
    canvas.width = width;
    canvas.height = height;
    preview.width = width;
    preview.height = height;
    setCanvasSize({ width, height });
  };

  const loadImage = async (target: string): Promise<void> => {
    try {
      const bytes = await sys.fs.readFile(target);
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const bitmap = await createImageBitmap(new Blob([buffer], { type: imageMime(target) }));
      if (bitmap.width > MAX_DIMENSION || bitmap.height > MAX_DIMENSION) {
        bitmap.close();
        await sys.dialog.message({ title: t('paint.tooLarge'), message: t('paint.tooLargeOpen'), kind: 'warning' });
        return;
      }
      resizeCanvas(bitmap.width, bitmap.height);
      const context = mainCtx();
      if (!context) return;
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, bitmap.width, bitmap.height);
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      undoRef.current = [];
      redoRef.current = [];
      refreshFlags();
      setCurrent(target);
      setDirty(false);
    } catch (err) {
      if (err instanceof Error && !(err instanceof SysError)) {
        void sys.dialog.message({ title: t('fm.cannotOpen'), message: t('paint.cannotOpenFile'), kind: 'error' });
        return;
      }
      showError(err);
    }
  };

  const open = async (): Promise<void> => {
    if (!(await confirmDiscard())) return;
    const chosen = await sys.dialog.openFile({
      extensions: [...IMAGE_EXTENSIONS],
      startDir: '/home/图片',
    });
    if (chosen) await loadImage(chosen);
  };

  const clearCanvas = (): void => {
    const context = mainCtx();
    const canvas = canvasRef.current;
    if (!context || !canvas) return;
    pushUndo();
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    setDirty(true);
  };

  // Latest actions for the keyboard handler and the close request.
  const actions = useRef({ save, open, undo, redo, confirmDiscard });
  actions.current = { save, open, undo, redo, confirmDiscard };

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing) return;
      const modifier = event.ctrlKey || event.metaKey;
      if (!modifier) return;
      if (event.code === 'KeyS') {
        event.preventDefault();
        void actions.current.save();
      } else if (event.code === 'KeyO') {
        event.preventDefault();
        void actions.current.open();
      } else if (event.code === 'KeyZ') {
        event.preventDefault();
        if (event.shiftKey) actions.current.redo();
        else actions.current.undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    return sys.on('win.closeRequest', async () => {
      if (!(await actions.current.confirmDiscard())) return;
      await sys.proc.exit(0);
    });
  }, []);

  const chooseTool = (next: Tool): void => {
    if (next === 'picker') lastToolRef.current = toolRef.current === 'picker' ? 'brush' : toolRef.current;
    setTool(next);
  };

  return (
    <div className="pt">
      <div className="pt-toolbar">
        <button type="button" className="pt-button" onClick={() => void open()}>
          {t('paint.open')}
        </button>
        <button type="button" className="pt-button" onClick={() => void save()}>
          {t('paint.save')}
        </button>
        <button type="button" className="pt-button" onClick={() => void exportAs()}>
          {t('paint.export')}
        </button>
        <span className="pt-sep" />
        <span className="pt-resize">
          <span className="pt-resize-label">{t('paint.canvasSize')}</span>
          <input
            className="pt-size-input"
            type="number"
            min={16}
            max={4096}
            value={canvasSize.width}
            aria-label={t('paint.width')}
            onChange={(event) => setCanvasSize((size) => ({ ...size, width: Number(event.target.value) }))}
          />
          <span className="pt-resize-x">×</span>
          <input
            className="pt-size-input"
            type="number"
            min={16}
            max={4096}
            value={canvasSize.height}
            aria-label={t('paint.height')}
            onChange={(event) => setCanvasSize((size) => ({ ...size, height: Number(event.target.value) }))}
          />
          <button type="button" className="pt-button" onClick={() => void applyResize(canvasSize.width, canvasSize.height)}>
            {t('paint.apply')}
          </button>
        </span>
        {selection && selection.w >= 2 && selection.h >= 2 ? (
          <>
            <button type="button" className="pt-button" onClick={cropToSelection}>
              {t('paint.crop')} {Math.round(selection.w)}×{Math.round(selection.h)}
            </button>
            <button type="button" className="pt-button" onClick={() => setSelection(null)}>
              {t('paint.clearSelection')}
            </button>
          </>
        ) : null}
        <span className="pt-sep" />
        <button
          type="button"
          className="pt-button pt-icon-button"
          disabled={!canUndo}
          onClick={undo}
          title={t('paint.undo')}
          aria-label={t('paint.undo')}
        >
          ↶
        </button>
        <button
          type="button"
          className="pt-button pt-icon-button"
          disabled={!canRedo}
          onClick={redo}
          title={t('paint.redo')}
          aria-label={t('paint.redo')}
        >
          ↷
        </button>
        <button
          type="button"
          className="pt-button pt-icon-button"
          onClick={clearCanvas}
          title={t('paint.clear')}
          aria-label={t('paint.clear')}
        >
          ⌫
        </button>
        <button
          type="button"
          className={`pt-button pt-icon-button pt-fill-toggle${fillShape ? ' is-on' : ''}`}
          title={t('paint.fillShapes')}
          aria-label={t('paint.fillShapes')}
          onClick={() => setFillShape((value) => !value)}
        >
          ◧
        </button>
        <span className="pt-sep" />
        <span className="pt-colors">
          {COLORS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-label={preset}
              className={`pt-swatch${color === preset ? ' is-active' : ''}`}
              style={{ background: preset }}
              onClick={() => rememberColor(preset)}
            />
          ))}
        </span>
        <input
          type="color"
          className="pt-color-input"
          value={color}
          onChange={(event) => rememberColor(event.target.value)}
        />
        <span className="pt-sep" />
        <span className="pt-size-label">{t('paint.size')}</span>
        <input
          type="range"
          className="pt-size"
          min={1}
          max={40}
          value={size}
          onChange={(event) => setSize(Number(event.target.value))}
        />
        <span className="pt-size-value">{size}</span>
      </div>

      <div className="pt-body">
        <div className="pt-tools">
          {TOOLS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`pt-tool${tool === item.id ? ' is-active' : ''}`}
              onClick={() => chooseTool(item.id)}
            >
              <span className="pt-tool-icon" aria-hidden="true">
                <ToolIcon tool={item.id} />
              </span>
              {t(item.label)}
            </button>
          ))}
          {recentColors.length > 0 ? (
            <div className="pt-recent">
              {recentColors.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="pt-recent-swatch"
                  style={{ background: preset }}
                  aria-label={`${t('paint.recentColor')} ${preset}`}
                  title={preset}
                  onClick={() => rememberColor(preset)}
                />
              ))}
            </div>
          ) : null}
        </div>

        <div className="pt-canvas-wrap">
          <div className="pt-canvas-stage" style={{ width: canvasSize.width, height: canvasSize.height }}>
            <canvas
              ref={canvasRef}
              className="pt-canvas"
              style={{ width: canvasSize.width, height: canvasSize.height }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={finishStroke}
              onPointerCancel={finishStroke}
            />
            {textEdit ? (
              <input
                ref={textInputRef}
                className="pt-text-input"
                style={{
                  left: textEdit.x,
                  top: textEdit.y,
                  color,
                  fontSize: Math.max(size, 16),
                  fontFamily: '-apple-system, "PingFang SC", "Helvetica Neue", sans-serif',
                }}
                value={textEdit.value}
                spellCheck={false}
                onChange={(event) => {
                  const editor = textEditRef.current;
                  if (!editor) return;
                  const next = { ...editor, value: event.target.value };
                  textEditRef.current = next;
                  setTextEdit(next);
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    commitText(textEdit.value);
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    setTextEdit(null);
                    textEditRef.current = null;
                  }
                }}
                onBlur={() => {
                  if (textEditRef.current) commitText(textEditRef.current.value);
                }}
              />
            ) : null}
            {selection ? (
              <div
                className="pt-selection"
                style={{ left: selection.x, top: selection.y, width: selection.w, height: selection.h }}
              />
            ) : null}
            <canvas
              ref={previewRef}
              className="pt-preview"
              style={{ width: canvasSize.width, height: canvasSize.height }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
