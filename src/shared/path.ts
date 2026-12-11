import { SysError } from './errors';

const encoder = new TextEncoder();

/** UTF-8 byte length, which is what all the JSFS limits are expressed in. */
export function byteLength(text: string): number {
  return encoder.encode(text).length;
}

export const NAME_MAX = 251;
export const PATH_MAX = 1024;

/**
 * Normalize a path (spec-storage 5.1). The result always starts with `/` and
 * has no empty, `.` or `..` segments.
 */
export function normalize(p: string): string {
  if (typeof p !== 'string') throw new SysError('EINVAL', 'path must be a string');
  if (!p.startsWith('/')) throw new SysError('EINVAL', 'path must be absolute');

  const text = p.normalize('NFC');
  const out: string[] = [];
  for (const segment of text.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      out.pop();
      continue;
    }
    out.push(segment);
  }

  for (const segment of out) {
    if (segment.includes('\0')) throw new SysError('EINVAL', 'path contains NUL');
    if (byteLength(segment) > NAME_MAX) {
      throw new SysError('ENAMETOOLONG', 'file name longer than 251 bytes');
    }
  }

  const result = '/' + out.join('/');
  if (byteLength(result) > PATH_MAX) throw new SysError('ENAMETOOLONG', 'path longer than 1024 bytes');
  return result;
}

const isAbsolute = (p: string): boolean => p.startsWith('/');

/** POSIX-like join. Does not resolve `.` or `..`, but collapses duplicate slashes. */
export function join(...parts: string[]): string {
  const pieces = parts.filter((part) => part !== '');
  if (pieces.length === 0) return '';
  let result = pieces.join('/');
  result = result.replace(/\/{2,}/g, '/');
  if (result.length > 1 && result.endsWith('/')) result = result.slice(0, -1);
  return result;
}

/** POSIX-like dirname. */
export function dirname(p: string): string {
  if (p === '') return '.';
  const trimmed = p.replace(/\/+$/, '');
  if (trimmed === '') return '/';
  const index = trimmed.lastIndexOf('/');
  if (index < 0) return '.';
  if (index === 0) return '/';
  return trimmed.slice(0, index);
}

/** POSIX-like basename. */
export function basename(p: string): string {
  if (p === '') return '';
  const trimmed = p.replace(/\/+$/, '');
  if (trimmed === '') return '/';
  const index = trimmed.lastIndexOf('/');
  return index < 0 ? trimmed : trimmed.slice(index + 1);
}

/**
 * Lower-case extension including the dot, or '' when there is none.
 * Files starting with a dot and names ending with a dot have no extension.
 */
export function extname(p: string): string {
  const name = basename(p);
  const index = name.lastIndexOf('.');
  if (index <= 0 || index === name.length - 1) return '';
  return name.slice(index).toLowerCase();
}

/** Split a path into its non-empty segments (the path must be absolute). */
export function segments(p: string): string[] {
  return normalize(p).split('/').filter(Boolean);
}

export { isAbsolute };
