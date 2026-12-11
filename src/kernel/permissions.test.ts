import { describe, expect, it } from 'vitest';
import { SysError } from '../shared/errors';
import { computeGrants, pathAllowed, requirePath } from './permissions';
import type { Process } from './process';

const base = (fs: string[]): Pick<Process, 'manifest' | 'grants' | 'home'> => ({
  manifest: {
    id: 'app',
    name: 'App',
    version: '1',
    window: { width: 100, height: 100 },
    permissions: { fs },
  },
  grants: new Set<string>(),
  home: '/home',
});

describe('pathAllowed', () => {
  it('matches the exact directory and its children', () => {
    const proc = base(['/home']);
    expect(pathAllowed(proc, '/home')).toBe(true);
    expect(pathAllowed(proc, '/home/文档/a.txt')).toBe(true);
    expect(pathAllowed(proc, '/home/文档')).toBe(true);
  });

  it('does not match a sibling with the same prefix', () => {
    const proc = base(['/home']);
    expect(pathAllowed(proc, '/homework/a.txt')).toBe(false);
    expect(pathAllowed(proc, '/hom')).toBe(false);
    expect(pathAllowed(proc, '/')).toBe(false);
  });

  it('treats / as everything', () => {
    const proc = base(['/']);
    expect(pathAllowed(proc, '/system/images.json')).toBe(true);
    expect(pathAllowed(proc, '/')).toBe(true);
  });

  it('accepts explicitly granted paths only', () => {
    const proc = base(['/home']);
    proc.grants.add('/system/settings.json');
    expect(pathAllowed(proc, '/system/settings.json')).toBe(true);
    expect(pathAllowed(proc, '/system/other.json')).toBe(false);
  });

  it('normalizes before matching', () => {
    const proc = base(['/home']);
    expect(pathAllowed(proc, '/home//文档/../a.txt')).toBe(true);
  });
});

describe('per-user home', () => {
  it('maps /home onto the process home directory', () => {
    const proc = { ...base(['/home', '/tmp']), home: '/users/测试用户' };
    expect(requirePath(proc, '/home/文档/a.txt')).toBe('/users/测试用户/文档/a.txt');
    expect(requirePath(proc, '/home')).toBe('/users/测试用户');
    expect(requirePath(proc, '/tmp/x')).toBe('/tmp/x');
  });

  it('still checks permissions against the virtual path', () => {
    const proc = { ...base(['/home']), home: '/users/x' };
    expect(() => requirePath(proc, '/etc/passwd')).toThrowError(/EACCES|no access/);
  });
});

describe('requirePath', () => {
  it('returns the normalized path when allowed', () => {
    expect(requirePath(base(['/home']), '/home/./a.txt')).toBe('/home/a.txt');
  });

  it('throws EACCES when outside the manifest', () => {
    try {
      requirePath(base(['/home']), '/tmp/x');
      throw new Error('did not throw');
    } catch (err) {
      expect(err).toBeInstanceOf(SysError);
      expect((err as SysError).code).toBe('EACCES');
    }
  });
});

describe('computeGrants', () => {
  it('grants every absolute argument when the parent is the shell', () => {
    const grants = computeGrants(null, ['/home/a.txt', 'relative', '/system/b']);
    expect([...grants].sort()).toEqual(['/home/a.txt', '/system/b']);
  });

  it('only passes on paths the parent can already reach', () => {
    const parent = base(['/home']);
    const grants = computeGrants(parent, ['/home/a.txt', '/system/b', '/home/../system/c']);
    expect([...grants]).toEqual(['/home/a.txt']);
  });

  it('ignores malformed arguments', () => {
    const grants = computeGrants(null, ['/home/\0bad']);
    expect(grants.size).toBe(0);
  });
});
