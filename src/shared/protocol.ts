import type { ErrorCode } from './errors';

/** Application manifest (spec-kernel 4.6). */
export interface Manifest {
  id: string;
  name: string;
  /** Optional English name used when the UI language is English. */
  nameEn?: string;
  /** Console programs run inside a terminal (no window). */
  console?: boolean;
  version: string;
  window: { width: number; height: number; minWidth?: number; minHeight?: number };
  opens?: string[];
  permissions?: {
    fs?: string[];
    spawn?: boolean;
    settings?: boolean;
    net?: string[];
    install?: boolean;
    /** Trusted system app: may inspect and stop other processes. */
    system?: boolean;
  };
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Stat {
  type: 'file' | 'dir';
  size: number;
  mtime: number;
  ctime: number;
  ino: number;
}

export interface DirEntry {
  name: string;
  type: 'file' | 'dir';
  size: number;
  mtime: number;
}

export interface StatFs {
  blockSize: number;
  totalBlocks: number;
  freeBlocks: number;
  totalInodes: number;
  freeInodes: number;
}

export type OpenFlags = 'r' | 'r+' | 'w' | 'a';

export interface OpenFileOptions {
  title?: string;
  extensions?: string[];
  startDir?: string;
}

export interface SaveFileOptions {
  title?: string;
  defaultName?: string;
  extensions?: string[];
  startDir?: string;
}

export interface MessageOptions {
  title: string;
  message?: string;
  buttons?: string[];
  kind?: 'info' | 'warning' | 'error';
}

export type DialogRequest = (
  | { kind: 'message'; options: MessageOptions }
  | { kind: 'openFile'; options: OpenFileOptions }
  | { kind: 'saveFile'; options: SaveFileOptions }
) & {
  /** Real home directory of the calling process; `/home` for the shell. */
  home?: string;
};

export type DialogResult = number | string | null;

export interface Shortcut {
  code: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

import type { AccentName } from './accent';
import type { Language } from './i18n';

/** Main page -> container. The only message that does not use the port. */
export interface BootMessage {
  type: 'boot';
  pid: number;
  appId: string;
  args: string[];
  js: string;
  css: string;
  shortcuts: Shortcut[];
  theme: 'light' | 'dark';
  accent: AccentName;
  language: Language;
}

export interface KeyReport {
  kind: 'key';
  down: boolean;
  code: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  repeat: boolean;
  global: boolean;
}

export interface PointerReport {
  kind: 'pointer';
  phase: 'down' | 'up' | 'move';
  x: number;
  y: number;
}

export type ContainerInput = KeyReport | PointerReport;

/** Container -> kernel. */
export type ToKernel =
  | { type: 'ready' }
  | { type: 'loadError'; message: string }
  | { type: 'syscall'; id: number; call: string; args: unknown[] }
  | { type: 'input'; input: ContainerInput };

export type AppEventName =
  | 'win.closeRequest'
  | 'win.focus'
  | 'win.blur'
  | 'fs.change'
  | 'theme.change'
  | 'net.data'
  | 'net.end';

/** Kernel -> container. */
export type ToContainer =
  | { type: 'result'; id: number; ok: true; value: unknown }
  | { type: 'result'; id: number; ok: false; code: ErrorCode; message: string }
  | { type: 'event'; event: AppEventName; data: unknown };

/** An installed image, in memory. */
export interface Image {
  manifest: Manifest;
  js: string;
  css: string;
}
