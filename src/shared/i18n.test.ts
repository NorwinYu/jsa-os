import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DICT } from './i18n';

const walk = (dir: string, files: string[] = []): string[] => {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, files);
    else if (/\.(tsx?|jsx?)$/.test(entry) && !/\.test\./.test(entry)) files.push(path);
  }
  return files;
};

/** Keys referenced as `t('x')` or `tr(language, 'x')` somewhere in the sources. */
const referencedKeys = (): Map<string, string[]> => {
  const found = new Map<string, string[]>();
  for (const file of walk(join(process.cwd(), 'src'))) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/\bt\(\s*'([A-Za-z0-9_.]+)'\s*\)/g)) {
      const key = match[1] as string;
      found.set(key, [...(found.get(key) ?? []), file]);
    }
    for (const match of source.matchAll(/\btr\([^,]+,\s*'([A-Za-z0-9_.]+)'\s*\)/g)) {
      const key = match[1] as string;
      found.set(key, [...(found.get(key) ?? []), file]);
    }
  }
  return found;
};

describe('i18n', () => {
  it('defines every key referenced by the UI', () => {
    const missing = [...referencedKeys().entries()].filter(([key]) => DICT[key] === undefined);
    expect(missing.map(([key, files]) => `${key} (${[...new Set(files)].join(', ')})`)).toEqual([]);
  });

  it('ships both languages for every entry', () => {
    const broken = Object.entries(DICT).filter(
      ([, value]) => !Array.isArray(value) || value.length !== 2 || value.some((text) => typeof text !== 'string' || text === ''),
    );
    expect(broken.map(([key]) => key)).toEqual([]);
  });
});
