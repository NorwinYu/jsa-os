import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { DialogResult } from '../shared/protocol';
import type { Kernel } from '../kernel/kernel';
import { LOADER_HTML } from '../kernel/loader';
import { Dialog } from './dialogs/Dialog';
import { registerFrame } from './frame-registry';
import { tr, type Language } from '../shared/i18n';
import { resizeRect, type ResizeEdge, type SnapZone, type Win, type WindowManager } from './window-manager';

export interface WindowProps {
  win: Win;
  title: string;
  language: Language;
  wm: WindowManager;
  kernel: Kernel;
  active: boolean;
  offDesktop?: boolean;
  onDialogResult: (pid: number, result: DialogResult) => void;
}

const EDGES: ResizeEdge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

type DragState = { startX: number; startY: number; rectX: number; rectY: number };
type ResizeState = { edge: ResizeEdge; startX: number; startY: number; rect: { x: number; y: number; width: number; height: number } };

export function WindowView({ win, title, language, wm, kernel, active, onDialogResult, offDesktop = false }: WindowProps) {
  const drag = useRef<DragState | null>(null);
  const [snapZone, setSnapZone] = useState<SnapZone | null>(null);
  const resize = useRef<ResizeState | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const frame = iframeRef.current;
    if (!frame) return;
    return registerFrame(win.pid, frame);
  }, [win.pid]);

  const rect = win.state === 'maximized' ? wm.workspace() : win.rect;
  const hidden = win.state === 'minimized';
  const visible = !offDesktop;
  const screen = wm.size;
  const dockX = screen.width / 2 - (rect.x + rect.width / 2);
  const dockY = screen.height - 34 - (rect.y + rect.height / 2);

  const beginDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('.wm-light')) return;
    const current = wm.get(win.pid);
    if (!current || current.state === 'maximized') return;

    event.preventDefault();
    wm.focus(win.pid);
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startY: event.clientY, rectX: current.rect.x, rectY: current.rect.y };
    wm.setDragging(true);
  };

  const zoneAt = (clientX: number, clientY: number): SnapZone | null => {
    const screen = document.getElementById('screen')?.getBoundingClientRect();
    if (!screen) return null;
    const x = clientX - screen.left;
    const y = clientY - screen.top;
    const nearLeft = x <= 8;
    const nearRight = x >= screen.width - 8;
    const nearBottom = y >= screen.height - 8;
    const nearTop = y <= 8;
    if (y <= 3) return 'max';
    if (nearLeft && nearBottom) return 'bottom-left';
    if (nearRight && nearBottom) return 'bottom-right';
    if (nearLeft && nearTop) return 'top-left';
    if (nearRight && nearTop) return 'top-right';
    if (nearLeft) return 'left';
    if (nearRight) return 'right';
    return null;
  };

  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const state = drag.current;
    if (!state) return;
    wm.move(win.pid, state.rectX + (event.clientX - state.startX), state.rectY + (event.clientY - state.startY), false);
    setSnapZone(zoneAt(event.clientX, event.clientY));
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!drag.current) return;
    drag.current = null;
    setSnapZone(null);
    const screen = document.getElementById('screen')?.getBoundingClientRect();
    const pointerX = screen ? event.clientX - screen.left : -1;
    const pointerY = screen ? event.clientY - screen.top : -1;
    const width = screen?.width ?? 0;
    const height = screen?.height ?? 0;
    let zone: 'left' | 'right' | 'max' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | null = null;
    const nearBottom = pointerY >= height - 8;
    const nearTop = pointerY <= 8;
    if (pointerY <= 3) zone = 'max';
    else if (pointerX <= 8 && nearBottom) zone = 'bottom-left';
    else if (pointerX >= width - 8 && nearBottom) zone = 'bottom-right';
    else if (pointerX <= 8 && nearTop) zone = 'top-left';
    else if (pointerX >= width - 8 && nearTop) zone = 'top-right';
    else if (pointerX <= 8) zone = 'left';
    else if (pointerX >= width - 8) zone = 'right';
    if (zone) {
      wm.snap(win.pid, zone);
    } else {
      const current = wm.get(win.pid);
      if (current) wm.move(win.pid, current.rect.x, current.rect.y, true);
    }
    wm.setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const beginResize = (event: ReactPointerEvent<HTMLDivElement>, edge: ResizeEdge): void => {
    if (event.button !== 0) return;
    const current = wm.get(win.pid);
    if (!current || current.state === 'maximized') return;

    event.preventDefault();
    event.stopPropagation();
    wm.focus(win.pid);
    event.currentTarget.setPointerCapture(event.pointerId);
    resize.current = { edge, startX: event.clientX, startY: event.clientY, rect: { ...current.rect } };
    wm.setDragging(true);
  };

  const moveResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const state = resize.current;
    if (!state) return;
    const next = resizeRect(
      state.rect,
      state.edge,
      event.clientX - state.startX,
      event.clientY - state.startY,
      win.minWidth,
      win.minHeight,
    );
    wm.resize(win.pid, next, false);
  };

  const endResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!resize.current) return;
    resize.current = null;
    const current = wm.get(win.pid);
    if (current) wm.resize(win.pid, current.rect, true);
    wm.setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const previewRect = ((): { x: number; y: number; width: number; height: number } | null => {
    if (!snapZone) return null;
    const workspace = wm.workspace();
    const gap = 8;
    if (snapZone === 'max') return { x: workspace.x, y: workspace.y, width: workspace.width, height: workspace.height };
    const halfWidth = Math.max(win.minWidth, Math.floor((workspace.width - gap * 3) / 2));
    const halfHeight = Math.max(win.minHeight, Math.floor((workspace.height - gap * 3) / 2));
    if (snapZone === 'left' || snapZone === 'right') {
      return {
        x: snapZone === 'left' ? gap : workspace.width - halfWidth - gap,
        y: workspace.y + gap,
        width: halfWidth,
        height: workspace.height - gap * 2,
      };
    }
    const right = snapZone === 'top-right' || snapZone === 'bottom-right';
    const bottom = snapZone === 'bottom-left' || snapZone === 'bottom-right';
    return {
      x: right ? workspace.width - halfWidth - gap : gap,
      y: workspace.y + (bottom ? workspace.height - halfHeight - gap : gap),
      width: halfWidth,
      height: halfHeight,
    };
  })();

  return (
    <>
    {previewRect ? (
      <div
        className="snap-preview"
        style={{
          left: previewRect.x,
          top: previewRect.y,
          width: previewRect.width,
          height: previewRect.height,
        }}
      >
        <span className="snap-preview-label">{tr(language, `snap.${snapZone ?? 'left'}`)}</span>
      </div>
    ) : null}
    <div
      className={`wm-window${active ? ' is-active' : ''}${win.state === 'maximized' ? ' is-maximized' : ''}`}
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        zIndex: win.z,
        display: visible ? undefined : 'none',
        pointerEvents: hidden ? 'none' : 'auto',
        opacity: hidden ? 0 : 1,
        transform: hidden ? `translate(${dockX}px, ${dockY}px) scale(0.18)` : 'none',
      }}
      onPointerDown={() => wm.focus(win.pid)}
    >
      <div
        className="wm-titlebar"
        onPointerDown={beginDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => wm.toggleMaximize(win.pid)}
      >
        <div className="wm-lights">
          <button
            type="button"
            className="wm-light wm-close"
            aria-label="关闭"
            onClick={() => kernel.requestClose(win.pid)}
          />
          <button
            type="button"
            className="wm-light wm-minimize"
            aria-label="最小化"
            onClick={() => wm.minimize(win.pid)}
          />
          <button
            type="button"
            className="wm-light wm-maximize"
            aria-label="最大化"
            onClick={() => wm.toggleMaximize(win.pid)}
          />
        </div>
        <div className="wm-title">{title}</div>
      </div>

      <div className="wm-content">
        <iframe
          ref={iframeRef}
          className="wm-iframe"
          title={win.appId}
          sandbox="allow-scripts"
          srcDoc={LOADER_HTML}
          onLoad={(event) => {
            const frame = event.currentTarget;
            if (frame.contentWindow) kernel.containerLoaded(win.pid, frame.contentWindow);
            // Give the freshly loaded app the keyboard (V9: iframe.focus works).
            const current = wm.get(win.pid);
            if (current && current.dialog === null && wm.activePid === win.pid) frame.focus();
          }}
        />
      </div>

      {win.dialog ? (
        <div className="wm-dialog-layer">
          <Dialog
            request={win.dialog}
            kernel={kernel}
            language={language}
            onResult={(result) => onDialogResult(win.pid, result)}
          />
        </div>
      ) : null}

      {win.state === 'maximized'
        ? null
        : EDGES.map((edge) => (
            <div
              key={edge}
              className={`wm-handle wm-handle-${edge}`}
              data-edge={edge}
              onPointerDown={(event) => beginResize(event, edge)}
              onPointerMove={moveResize}
              onPointerUp={endResize}
              onPointerCancel={endResize}
            />
          ))}
    </div>
    </>
  );
}
