import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, parseSettings, serializeSettings } from './settings';

describe('parseSettings', () => {
  it('returns the defaults for missing or broken content', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{not json')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('[]')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(JSON.stringify({ version: 2, dock: ['files'] }))).toEqual(DEFAULT_SETTINGS);
  });

  it('drops duplicate dock entries from an old or hand-edited file', () => {
    const settings = parseSettings(
      JSON.stringify({ version: 1, dock: ['files', 'files', 'paint', 'files'], windows: {}, inspectorVisible: true }),
    );
    expect(settings.dock).toEqual(['files', 'paint']);
  });

  it('reads a valid file', () => {
    const settings = parseSettings(
      JSON.stringify({
        version: 1,
        dock: ['files', 'paint'],
        windows: { paint: { x: 10, y: 20, width: 860, height: 640 } },
        inspectorVisible: false,
      }),
    );
    expect(settings.dock).toEqual(['files', 'paint']);
    expect(settings.windows.paint).toEqual({ x: 10, y: 20, width: 860, height: 640 });
    expect(settings.inspectorVisible).toBe(false);
    expect(settings.theme).toBe('light');
  });

  it('accepts light, dark and system themes and rejects anything else', () => {
    expect(parseSettings(JSON.stringify({ version: 1, theme: 'dark' })).theme).toBe('dark');
    expect(parseSettings(JSON.stringify({ version: 1, theme: 'system' })).theme).toBe('system');
    expect(parseSettings(JSON.stringify({ version: 1, theme: 'blue' })).theme).toBe('light');
    expect(parseSettings(JSON.stringify({ version: 1, theme: 42 })).theme).toBe('light');
  });

  it('falls back per field and drops bad window entries', () => {
    const settings = parseSettings(
      JSON.stringify({
        version: 1,
        dock: ['files', 42],
        windows: {
          paint: { x: 1, y: 2, width: 3 },
          files: { x: 1, y: 2, width: 3, height: 4 },
          textedit: 'nope',
        },
        inspectorVisible: 'yes',
      }),
    );

    expect(settings.dock).toEqual(DEFAULT_SETTINGS.dock);
    expect(Object.keys(settings.windows)).toEqual(['files']);
    expect(settings.inspectorVisible).toBe(false);
    expect(parseSettings(JSON.stringify({ version: 1, inspectorVisible: true })).inspectorVisible).toBe(true);
  });

  it('reads a wallpaper path and drops invalid values', () => {
    expect(parseSettings(JSON.stringify({ version: 1, wallpaper: '/home/图片/壁纸.png' })).wallpaper).toBe(
      '/home/图片/壁纸.png',
    );
    expect(parseSettings(JSON.stringify({ version: 1, wallpaper: 'relative.png' })).wallpaper).toBeNull();
    expect(parseSettings(JSON.stringify({ version: 1, wallpaper: 42 })).wallpaper).toBeNull();
    expect(parseSettings(JSON.stringify({ version: 1 })).wallpaper).toBeNull();
  });

  it('reads and drops malformed default app entries', () => {
    const settings = parseSettings(
      JSON.stringify({
        version: 1,
        defaultApps: { '.png': 'imageviewer', '.txt': 42, bad: 'paint' },
      }),
    );
    expect(settings.defaultApps).toEqual({ '.png': 'imageviewer' });
  });

  it('round-trips through serializeSettings', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      dock: ['paint'],
      inspectorVisible: false,
      windows: { paint: { x: 1, y: 2, width: 3, height: 4 } },
      defaultApps: { '.png': 'imageviewer' },
    };
    const text = new TextDecoder().decode(serializeSettings(settings));
    expect(parseSettings(text)).toEqual(settings);
  });
});
