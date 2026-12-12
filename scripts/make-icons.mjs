#!/usr/bin/env node
/**
 * One distinct icon per app. Earlier builds reused nine template icons, so the
 * Dock could show two identical-looking tiles for different apps. Run after
 * editing this file: `node scripts/make-icons.mjs && npm run build:apps`.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();

const GLYPHS = {
  files: '<path d="M10 16c0-1.7 1.3-3 3-3h7l3 4h12c1.7 0 3 1.3 3 3v13c0 1.7-1.3 3-3 3H13c-1.7 0-3-1.3-3-3V16Z" fill="#fff"/>',
  trash: '<path d="M16 18h16v15a3 3 0 0 1-3 3H19a3 3 0 0 1-3-3V18Z" fill="none" stroke="#fff" stroke-width="3"/><path d="M13 15h22M20 15v-2h8v2M22 24v7M26 24v7" stroke="#fff" stroke-width="3" stroke-linecap="round"/>',
  disk: '<rect x="11" y="14" width="26" height="20" rx="3" fill="none" stroke="#fff" stroke-width="3"/><circle cx="24" cy="27" r="4" fill="#fff"/><path d="M15 19h8" stroke="#fff" stroke-width="3" stroke-linecap="round"/>',
  backup: '<path d="M24 12v16M17 21l7 7 7-7" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 32v3h22v-3" stroke="#fff" stroke-width="3" stroke-linecap="round"/>',
  settings: '<circle cx="24" cy="24" r="6" fill="none" stroke="#fff" stroke-width="3"/><g stroke="#fff" stroke-width="3" stroke-linecap="round"><path d="M24 9v4M24 35v4M9 24h4M35 24h4M13 13l3 3M32 32l3 3M35 13l-3 3M16 32l-3 3"/></g>',
  appstore: '<path d="M15 19h18l-2 16H17l-2-16Z" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/><path d="M19 19v-3a5 5 0 0 1 10 0v3" stroke="#fff" stroke-width="3" fill="none"/>',
  activity: '<path d="M9 25h6l4-10 6 20 4-10h10" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  logs: '<g stroke="#fff" stroke-width="3" stroke-linecap="round"><path d="M13 17h22M13 24h16M13 31h20"/></g><circle cx="34" cy="24" r="2" fill="#fff"/>',
  vault: '<rect x="14" y="21" width="20" height="16" rx="3" fill="none" stroke="#fff" stroke-width="3"/><path d="M19 21v-4a5 5 0 0 1 10 0v4" fill="none" stroke="#fff" stroke-width="3"/><circle cx="24" cy="29" r="2.4" fill="#fff"/>',
  notes: '<rect x="13" y="12" width="22" height="24" rx="3" fill="none" stroke="#fff" stroke-width="3"/><path d="M18 19h12M18 25h12M18 31h7" stroke="#fff" stroke-width="3" stroke-linecap="round"/>',
  mail: '<rect x="10" y="15" width="28" height="19" rx="3" fill="none" stroke="#fff" stroke-width="3"/><path d="m12 18 12 9 12-9" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>',
  calendar: '<rect x="12" y="14" width="24" height="22" rx="3" fill="none" stroke="#fff" stroke-width="3"/><path d="M12 21h24M18 11v5M30 11v5" stroke="#fff" stroke-width="3" stroke-linecap="round"/><text x="24" y="33" text-anchor="middle" font-family="system-ui" font-size="9" font-weight="700" fill="#fff">11</text>',
  reminders: '<circle cx="24" cy="24" r="11" fill="none" stroke="#fff" stroke-width="3"/><path d="m19 24 4 4 7-8" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  clock: '<circle cx="24" cy="24" r="12" fill="none" stroke="#fff" stroke-width="3"/><path d="M24 17v8l5 3" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>',
  calculator: '<rect x="13" y="11" width="22" height="26" rx="3" fill="none" stroke="#fff" stroke-width="3"/><g fill="#fff"><circle cx="19" cy="20" r="1.6"/><circle cx="24" cy="20" r="1.6"/><circle cx="29" cy="20" r="1.6"/><circle cx="19" cy="26" r="1.6"/><circle cx="24" cy="26" r="1.6"/><circle cx="29" cy="26" r="1.6"/><circle cx="19" cy="32" r="1.6"/><circle cx="24" cy="32" r="1.6"/></g>',
  converter: '<path d="M13 19h18l-4-4M35 29H17l4 4" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  dictionary: '<path d="M24 14c-4-3-9-3-12-2v22c3-1 8-1 12 2 4-3 9-3 12-2V12c-3-1-8-1-12 2Z" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/><path d="M24 14v22" stroke="#fff" stroke-width="2"/>',
  music: '<path d="M20 32V16l12-3v15" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/><circle cx="17" cy="32" r="3.4" fill="#fff"/><circle cx="29" cy="29" r="3.4" fill="#fff"/>',
  weather: '<circle cx="20" cy="20" r="6" fill="#fff"/><g stroke="#fff" stroke-width="2.6" stroke-linecap="round"><path d="M20 9v3M20 28v3M9 20h3M28 20h3M12 12l2 2M26 26l2 2M28 12l-2 2M14 26l-2 2"/></g>',
  photos: '<path d="M11 33l8-9 6 7 5-5 7 7v3H11Z" fill="#fff"/><circle cx="18" cy="17" r="3.4" fill="#fff"/><rect x="10" y="11" width="28" height="26" rx="3" fill="none" stroke="#fff" stroke-width="2.6"/>',
  maps: '<path d="M24 10c-6 0-10 4.2-10 9.4C14 27 24 38 24 38s10-11 10-18.6C34 14.2 30 10 24 10Z" fill="#fff"/><circle cx="24" cy="20" r="3.6" fill="k" />',
  minesweeper: '<path d="M24 13v22" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M24 14h11l-4 5 4 5H24Z" fill="#fff"/>',
  game2048: '<text x="24" y="30" text-anchor="middle" font-family="system-ui" font-size="12" font-weight="800" fill="#fff">2048</text>',
  terminal: '<path d="m14 18 8 6-8 6M25 31h9" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  textedit: '<rect x="13" y="11" width="22" height="26" rx="3" fill="none" stroke="#fff" stroke-width="3"/><path d="M18 18h12M18 24h12M18 30h8" stroke="#fff" stroke-width="3" stroke-linecap="round"/>',
  browser: '<circle cx="24" cy="24" r="12" fill="none" stroke="#fff" stroke-width="3"/><path d="M12 24h24M24 12c4 3 6 7 6 12s-2 9-6 12c-4-3-6-7-6-12s2-9 6-12Z" fill="none" stroke="#fff" stroke-width="2.4"/>',
  paint: '<path d="M17 31c-2-6 2-13 8-15l7 7c-2 6-9 10-15 8Z" fill="#fff"/><path d="M29 15l5-5" stroke="#fff" stroke-width="3" stroke-linecap="round"/>',
  imageviewer: '<path d="M24 15c-7 0-12 5-14 9 2 4 7 9 14 9s12-5 14-9c-2-4-7-9-14-9Z" fill="none" stroke="#fff" stroke-width="3"/><circle cx="24" cy="24" r="4" fill="#fff"/>',
  'pi-console': '<text x="24" y="32" text-anchor="middle" font-family="Georgia, serif" font-size="22" font-weight="700" fill="#fff">π</text>',
  'console-demo': '<path d="m14 18 8 6-8 6" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M26 30h8" stroke="#fff" stroke-width="3" stroke-linecap="round"/>',
  automation: '<circle cx="24" cy="24" r="11" fill="none" stroke="#fff" stroke-width="3"/><path d="M24 16v8l5 3" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M35 12a13 13 0 0 1 3 5" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>',
  hello: '<circle cx="24" cy="24" r="12" fill="none" stroke="#fff" stroke-width="3"/><circle cx="20" cy="21" r="1.8" fill="#fff"/><circle cx="28" cy="21" r="1.8" fill="#fff"/><path d="M19 27c1.6 2 3.4 3 5 3s3.4-1 5-3" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>',
  pomodoro: '<circle cx="24" cy="26" r="10" fill="#fff"/><path d="M24 16c0-3 2-5 5-5-1 3-2 5-5 5Z" fill="#fff"/>',
  agent: '<text x="24" y="32" text-anchor="middle" font-family="Georgia, serif" font-size="22" font-weight="700" fill="#fff">π</text>',
};

const COLORS = {
  files: '#3b82f6', trash: '#8e8e93', disk: '#5e81ac', backup: '#0ea5e9',
  settings: '#636366', appstore: '#0a84ff', activity: '#30d158', logs: '#8e8e93',
  vault: '#ff9f0a', notes: '#eab308', mail: '#3b82f6', calendar: '#ef4444',
  reminders: '#f97316', clock: '#1d1d1f', calculator: '#f97316', converter: '#14b8a6',
  dictionary: '#a855f7', music: '#ec4899', weather: '#f59e0b', photos: '#8b5cf6',
  maps: '#22c55e', minesweeper: '#ef4444', game2048: '#f59e0b', terminal: '#111827',
  textedit: '#f8fafc', browser: '#0ea5e9', paint: '#f59e0b', imageviewer: '#10b981', 'pi-console': '#7c3aed',
  'console-demo': '#111827', hello: '#6366f1', pomodoro: '#ef4444', agent: '#7c3aed', automation: '#5e5ce6',
};

const INK = { textedit: '#334155' };

const shade = (hex, amount) => {
  const value = hex.replace('#', '');
  const channels = [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16));
  const next = channels.map((channel) =>
    Math.max(0, Math.min(255, Math.round(channel + (amount > 0 ? (255 - channel) * amount : channel * amount)))),
  );
  return `#${next.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
};

const svg = (id) => {
  const bg = COLORS[id] ?? '#64748b';
  const glyph = (GLYPHS[id] ?? '').replace('fill="k"', `fill="${bg}"`);
  const ink = INK[id] ?? '#fff';
  const light = shade(bg, 0.22);
  const dark = shade(bg, -0.18);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
  <defs>
    <linearGradient id="bg-${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${light}"/>
      <stop offset="1" stop-color="${dark}"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2.6" width="44" height="43.4" rx="10.5" fill="url(#bg-${id})"/>
  <rect x="2" y="2.6" width="44" height="43.4" rx="10.5" fill="none" stroke="rgba(255,255,255,0.22)"/>
  <path d="M3.4 12.2a9 9 0 0 1 9-9h23.2a9 9 0 0 1 9 9v2.2c-9.6 2.4-19.2 2.4-41.2 0Z" fill="rgba(255,255,255,0.16)"/>
  <g fill="${ink}" color="${ink}">${glyph.replaceAll('#fff', ink)}</g>
</svg>
`;
};

const apps = { ...GLYPHS };
for (const id of Object.keys(apps)) {
  for (const base of ['src/apps', 'store-apps']) {
    const file = path.join(root, base, id, 'icon.svg');
    try {
      await writeFile(file, svg(id));
    } catch {
      // App lives in the other directory.
    }
  }
}
console.log('wrote', Object.keys(apps).length, 'icons');
