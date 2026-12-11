/** /system/settings.json (spec-storage 10). Bad content falls back to the defaults. */

export interface SavedWindow {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Settings {
  version: 1;
  dock: string[];
  windows: Record<string, SavedWindow>;
  inspectorVisible: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  dock: [
    'files',
    'terminal',
    'textedit',
    'paint',
    'imageviewer',
    'photos',
    'notes',
    'calculator',
    'calendar',
    'clock',
    'settings',
  ],
  windows: {},
  inspectorVisible: true,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function parseSettings(text: string | null): Settings {
  if (!text) return { ...DEFAULT_SETTINGS, dock: [...DEFAULT_SETTINGS.dock], windows: {} };
  try {
    const raw = JSON.parse(text) as unknown;
    if (!isRecord(raw) || raw['version'] !== 1) return { ...DEFAULT_SETTINGS, dock: [...DEFAULT_SETTINGS.dock], windows: {} };

    const dock = Array.isArray(raw['dock']) && raw['dock'].every((id) => typeof id === 'string')
      ? (raw['dock'] as string[])
      : [...DEFAULT_SETTINGS.dock];

    const windows: Record<string, SavedWindow> = {};
    if (isRecord(raw['windows'])) {
      for (const [appId, value] of Object.entries(raw['windows'])) {
        if (!isRecord(value)) continue;
        const { x, y, width, height } = value;
        if ([x, y, width, height].every((n) => typeof n === 'number' && Number.isFinite(n))) {
          windows[appId] = { x: x as number, y: y as number, width: width as number, height: height as number };
        }
      }
    }

    return {
      version: 1,
      dock,
      windows,
      inspectorVisible: raw['inspectorVisible'] !== false,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, dock: [...DEFAULT_SETTINGS.dock], windows: {} };
  }
}

export function serializeSettings(settings: Settings): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(settings, null, 2) + '\n');
}
