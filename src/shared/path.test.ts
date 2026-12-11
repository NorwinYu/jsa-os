import { describe, expect, it } from 'vitest';
import { SysError } from './errors';
import { basename, dirname, extname, join, normalize } from './path';

const codeOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (err) {
    return err instanceof SysError ? err.code : 'NOT_SYSERROR';
  }
  return 'DID_NOT_THROW';
};

describe('normalize', () => {
  it('rejects relative paths with EINVAL', () => {
    expect(codeOf(() => normalize('home/文档'))).toBe('EINVAL');
    expect(codeOf(() => normalize(''))).toBe('EINVAL');
  });

  it('keeps the root', () => {
    expect(normalize('/')).toBe('/');
    expect(normalize('///')).toBe('/');
  });

  it('drops empty segments and single dots', () => {
    expect(normalize('//a///b')).toBe('/a/b');
    expect(normalize('/a/./b/.')).toBe('/a/b');
    expect(normalize('/a/b/')).toBe('/a/b');
    expect(normalize('/.')).toBe('/');
  });

  it('resolves .. and ignores it at the root', () => {
    expect(normalize('/a/b/..')).toBe('/a');
    expect(normalize('/a/b/../c')).toBe('/a/c');
    expect(normalize('/..')).toBe('/');
    expect(normalize('/../../a')).toBe('/a');
  });

  it('normalizes Unicode to NFC', () => {
    const nfd = '/cafe\u0301';
    expect(normalize(nfd)).toBe('/café');
  });

  it('rejects NUL bytes with EINVAL', () => {
    expect(codeOf(() => normalize('/a\0b'))).toBe('EINVAL');
    expect(codeOf(() => normalize('/a/\0'))).toBe('EINVAL');
  });

  it('allows names up to 251 UTF-8 bytes and rejects longer ones', () => {
    expect(normalize('/' + 'a'.repeat(251))).toBe('/' + 'a'.repeat(251));
    expect(codeOf(() => normalize('/' + 'a'.repeat(252)))).toBe('ENAMETOOLONG');

    // Chinese characters take 3 bytes each: 83 fit, 84 do not.
    expect(normalize('/' + '好'.repeat(83))).toBe('/' + '好'.repeat(83));
    expect(codeOf(() => normalize('/' + '好'.repeat(84)))).toBe('ENAMETOOLONG');

    // Emoji take 4 bytes each.
    expect(normalize('/' + '😀'.repeat(62))).toBe('/' + '😀'.repeat(62));
    expect(codeOf(() => normalize('/' + '😀'.repeat(63)))).toBe('ENAMETOOLONG');
  });

  it('rejects paths longer than 1024 UTF-8 bytes', () => {
    const segment = 'a'.repeat(250);
    const ok = '/' + Array.from({ length: 4 }, () => segment).join('/'); // 1004 bytes
    expect(ok.length).toBeLessThanOrEqual(1024);
    expect(normalize(ok)).toBe(ok);

    const tooLong = '/' + Array.from({ length: 5 }, () => segment).join('/');
    expect(codeOf(() => normalize(tooLong))).toBe('ENAMETOOLONG');
  });
});

describe('join', () => {
  it('joins segments and collapses duplicate slashes', () => {
    expect(join('/home', '文档', 'a.txt')).toBe('/home/文档/a.txt');
    expect(join('/home/', '/x/')).toBe('/home/x');
    expect(join('a', 'b')).toBe('a/b');
    expect(join()).toBe('');
    expect(join('/')).toBe('/');
  });
});

describe('dirname', () => {
  it('follows POSIX rules', () => {
    expect(dirname('/a/b')).toBe('/a');
    expect(dirname('/a')).toBe('/');
    expect(dirname('/')).toBe('/');
    expect(dirname('/a/b/')).toBe('/a');
    expect(dirname('a')).toBe('.');
    expect(dirname('')).toBe('.');
  });
});

describe('basename', () => {
  it('follows POSIX rules', () => {
    expect(basename('/a/b.txt')).toBe('b.txt');
    expect(basename('/a/b/')).toBe('b');
    expect(basename('/')).toBe('/');
    expect(basename('')).toBe('');
    expect(basename('名字.txt')).toBe('名字.txt');
  });
});

describe('extname', () => {
  it('returns a lower-case extension including the dot', () => {
    expect(extname('/a/B.TXT')).toBe('.txt');
    expect(extname('/a/b.md')).toBe('.md');
    expect(extname('/a/archive.tar.gz')).toBe('.gz');
  });

  it('returns an empty string when there is no extension', () => {
    expect(extname('/a/README')).toBe('');
    expect(extname('/a/.bashrc')).toBe('');
    expect(extname('/a/trailing.')).toBe('');
    expect(extname('/a/')).toBe('');
  });
});
