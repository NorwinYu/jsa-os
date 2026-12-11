import { SysError } from '../shared/errors';
import { normalize } from '../shared/path';
import type { Process } from './process';

/** Normalize a manifest prefix once. A trailing slash would break prefix matching. */
function prefixOf(raw: string): string {
  const p = normalize(raw);
  return p;
}

/** spec-kernel 6: a path is allowed when it matches a manifest prefix or was granted. */
export function pathAllowed(
  proc: Pick<Process, 'manifest' | 'grants'>,
  path: string,
): boolean {
  const p = normalize(path);
  if (proc.grants.has(p)) return true;

  for (const raw of proc.manifest.permissions?.fs ?? []) {
    const prefix = prefixOf(raw);
    if (prefix === '/') return true;
    if (p === prefix || p.startsWith(prefix + '/')) return true;
  }
  return false;
}

export function requirePath(proc: Pick<Process, 'manifest' | 'grants'>, path: string): string {
  const p = normalize(path);
  if (!pathAllowed(proc, p)) throw new SysError('EACCES', `no access to ${p}`);
  return p;
}

/**
 * Paths a child process may access because they were passed as spawn arguments
 * (spec-kernel 6). The shell (pid 0) may pass anything.
 */
export function computeGrants(
  parent: Pick<Process, 'manifest' | 'grants'> | null,
  args: readonly string[],
): Set<string> {
  const grants = new Set<string>();
  for (const arg of args) {
    if (!arg.startsWith('/')) continue;
    let p: string;
    try {
      p = normalize(arg);
    } catch {
      continue;
    }
    if (!parent || pathAllowed(parent, p)) grants.add(p);
  }
  return grants;
}
