import type { DialogRequest, DialogResult, Manifest } from '../shared/protocol';

/**
 * Everything the kernel needs the trusted shell to do (spec-kernel 4.2).
 * The kernel never touches the DOM; the shell registers an implementation at boot.
 */
export interface WindowHost {
  createWindow(pid: number, manifest: Manifest): void;
  /** Console programs get a hidden container instead of a window. */
  createConsole(pid: number, manifest: Manifest): void;
  destroyWindow(pid: number): void;
  setTitle(pid: number, title: string): void;
  focusWindow(pid: number): void;
  contentOrigin(pid: number): { x: number; y: number };
  showDialog(pid: number, request: DialogRequest): Promise<DialogResult>;
  showCrash(appName: string, message: string): void;
  toggleInspector(): void;
  toggleFullscreen(): void;
  /** Global search (Ctrl+Shift+Space), available whatever window has focus. */
  openSpotlight(): void;
  tileActive(zone: 'left' | 'right' | 'max'): void;
  /** Cmd/Ctrl+W: politely close the focused window. */
  closeActive(): void;
  /** Cmd/Ctrl+M: minimize the focused window. */
  minimizeActive(): void;
  /** Number of windows currently on the desktop. */
  windowCount(): number;
  switchDesktop(delta: number): void;
  moveActiveToDesktop(delta: number): void;
}
