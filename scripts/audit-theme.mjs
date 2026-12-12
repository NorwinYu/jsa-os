#!/usr/bin/env node
/**
 * Report dark background declarations left in the global scope of light apps.
 *
 * Theme reaches app iframes through document.documentElement.dataset.theme, so a
 * dark value outside :root[data-theme='dark'] breaks the light UI. Run with
 * `npm run audit:theme`.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const appsDir = path.join(root, 'src/apps');

const COLORS = /#[0-9a-f]{3,8}\b/gi;

const luminance = (hex) => {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value.slice(0, 6);
  if (full.length !== 6) return 0.5;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Split CSS into flat rules, remembering @media ancestors. */
const parseRules = (css) => {
  const rules = [];
  const stack = [];
  let buffer = '';
  for (const char of css) {
    if (char === '{') {
      stack.push(buffer.trim());
      buffer = '';
    } else if (char === '}') {
      const selector = stack.pop() ?? '';
      const declarations = buffer;
      const chain = [...stack, selector].join(' ');
      if (selector && !selector.startsWith('@') && !chain.includes('@keyframes')) {
        rules.push({ selector, chain, declarations });
      }
      buffer = '';
    } else {
      buffer += char;
    }
  }
  return rules;
};

/** Sources that are not shipped as apps (see scripts/build-apps.mjs). */
const EXCLUDED = new Set(['agent']);

const appIds = (await readdir(appsDir, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory() && !EXCLUDED.has(entry.name))
  .map((entry) => entry.name)
  .sort();

const findings = [];
for (const id of appIds) {
  let css;
  try {
    css = await readFile(path.join(appsDir, id, 'style.css'), 'utf8');
  } catch {
    continue;
  }
  if (!css.includes("data-theme='dark'")) continue; // dark-by-design app
  const rules = parseRules(css);
  const leaks = [];
  for (const rule of rules) {
    if (rule.chain.includes("[data-theme='dark']")) continue;
    for (const declaration of rule.declarations.split(';')) {
      const [rawProperty, ...rest] = declaration.split(':');
      const property = rawProperty?.trim().toLowerCase() ?? '';
      if (!['background', 'background-color'].includes(property)) continue;
      const value = rest.join(':');
      for (const match of value.matchAll(COLORS)) {
        if (luminance(match[0]) < 0.35) {
          leaks.push({ selector: rule.selector.replace(/\s+/g, ' '), value: match[0] });
        }
      }
    }
  }
  if (leaks.length > 0) findings.push({ id, leaks });
}

if (findings.length === 0) {
  console.log('no unscoped dark backgrounds');
} else {
  for (const { id, leaks } of findings) {
    console.log(`\n${id}`);
    for (const leak of leaks) console.log(`  ${leak.selector} { background: ${leak.value} }`);
  }
  console.log(`\n${findings.length} app(s) need review`);
  process.exitCode = 1;
}
