/** /system/settings.json (spec-storage 10). Bad content falls back to the defaults. */
import { isAccentName, type AccentName } from '../shared/accent';
import { isLanguage, type Language } from '../shared/i18n';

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
  /** Extension to app id, e.g. `{ ".png": "imageviewer" }`. */
  defaultApps: Record<string, string>;
  theme: 'light' | 'dark' | 'system';
  /** VFS path of the desktop wallpaper, or null for the built-in gradient. */
  wallpaper: string | null;
  /** Accent colour name, see shared/accent. */
  accent: AccentName;
  /** Optional 4-digit lock screen PIN; null means no password. */
  pin: string | null;
  /** UI language (zh/en). */
  language: Language;
  /** Current user profile name. */
  user: string;
  /** Known user profiles. */
  users: string[];
  /** Do Not Disturb: record notifications without showing toasts. */
  dnd: boolean;
  /** Optional daily quiet-hours window in HH:MM (null when disabled). */
  dndFrom: string | null;
  dndTo: string | null;
  /** Minutes of inactivity before the screen locks (0 = never). */
  lockAfterMinutes: number;
  /** Days to keep deleted files in the trash (0 = keep forever). */
  trashRetentionDays: number;
  /** Apps that had a window when the page last unloaded, restored on boot. */
  sessionApps: string[];
  /** Apps whose notifications never show toasts (still recorded). */
  mutedApps: string[];
  /** Apps launched automatically once the desktop is ready. */
  startup: string[];
  /** Apps the user uninstalled; boot skips reinstalling them. */
  disabledApps: string[];
  /** Accessibility: disable window/overlay animations. */
  reduceMotion: boolean;
  /** Accessibility: stronger borders and text contrast. */
  highContrast: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  dock: [
    'files',
    'terminal',
    'textedit',
    'browser',
    'paint',
    'imageviewer',
    'photos',
    'notes',
    'calculator',
    'calendar',
    'clock',
    'appstore',
    'settings',
    'trash',
  ],
  windows: {},
  // The inspector is the point of the project: first boot shows it.
  inspectorVisible: true,
  defaultApps: {},
  theme: 'light',
  wallpaper: null,
  accent: 'blue',
  pin: null,
  language: 'zh',
  user: '我',
  users: ['我'],
  startup: [],
  dnd: false,
  dndFrom: null,
  dndTo: null,
  lockAfterMinutes: 0,
  trashRetentionDays: 30,
  sessionApps: [],
  mutedApps: [],
  disabledApps: [],
  reduceMotion: false,
  highContrast: false,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function parseSettings(text: string | null): Settings {
  if (!text) return { ...DEFAULT_SETTINGS, windows: {} };
  try {
    const raw = JSON.parse(text) as unknown;
    if (!isRecord(raw) || raw['version'] !== 1) return { ...DEFAULT_SETTINGS, windows: {} };

    const dock =
      Array.isArray(raw['dock']) && raw['dock'].every((id) => typeof id === 'string')
        // Older builds could append the same app twice; keep the first occurrence.
        ? [...new Set(raw['dock'] as string[])]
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

    const defaultApps: Record<string, string> = {};
    if (isRecord(raw['defaultApps'])) {
      for (const [extension, appId] of Object.entries(raw['defaultApps'])) {
        if (extension.startsWith('.') && typeof appId === 'string') defaultApps[extension] = appId;
      }
    }

    const theme = raw['theme'] === 'dark' ? 'dark' : raw['theme'] === 'system' ? 'system' : 'light';
    const wallpaper =
      typeof raw['wallpaper'] === 'string' && raw['wallpaper'].startsWith('/') ? raw['wallpaper'] : null;
    const accent = isAccentName(raw['accent']) ? raw['accent'] : 'blue';
    const pin = typeof raw['pin'] === 'string' && /^\d{4}$/.test(raw['pin']) ? raw['pin'] : null;
    const language: Language = isLanguage(raw['language']) ? raw['language'] : 'zh';
    const user = typeof raw['user'] === 'string' && raw['user'].trim() !== '' ? raw['user'].slice(0, 24) : '我';
    const users = Array.isArray(raw['users'])
      ? (raw['users'] as unknown[]).filter((name): name is string => typeof name === 'string').slice(0, 8)
      : [user];
    if (!users.includes(user)) users.push(user);
    const dnd = raw['dnd'] === true;
    const clock = (value: unknown): string | null =>
      typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null;
    const dndFrom = clock(raw['dndFrom']);
    const dndTo = clock(raw['dndTo']);
    const lockAfter = Number(raw['lockAfterMinutes'] ?? 0);
    const trashDays = Number(raw['trashRetentionDays'] ?? 30);
    const muted = Array.isArray(raw['mutedApps'])
      ? (raw['mutedApps'] as unknown[]).filter((item): item is string => typeof item === 'string').slice(0, 50)
      : [];
    const session = Array.isArray(raw['sessionApps'])
      ? (raw['sessionApps'] as unknown[]).filter((item): item is string => typeof item === 'string').slice(0, 8)
      : [];
    const startup = Array.isArray(raw['startup'])
      ? (raw['startup'] as unknown[]).filter((id): id is string => typeof id === 'string').slice(0, 12)
      : [];
    const disabledApps = Array.isArray(raw['disabledApps'])
      ? (raw['disabledApps'] as unknown[]).filter((id): id is string => typeof id === 'string').slice(0, 64)
      : [];

    return {
      version: 1,
      dock,
      windows,
      inspectorVisible:
        typeof raw['inspectorVisible'] === 'boolean' ? raw['inspectorVisible'] : DEFAULT_SETTINGS.inspectorVisible,
      defaultApps,
      theme,
      wallpaper,
      accent,
      pin,
      language,
      user,
      users,
      startup,
      dnd,
      dndFrom,
      dndTo,
      lockAfterMinutes: Number.isFinite(lockAfter) && lockAfter >= 0 ? Math.min(240, Math.floor(lockAfter)) : 0,
      trashRetentionDays: Number.isFinite(trashDays) && trashDays >= 0 ? Math.min(365, Math.floor(trashDays)) : 30,
      sessionApps: session,
      mutedApps: muted,
      disabledApps,
      reduceMotion: raw['reduceMotion'] === true,
      highContrast: raw['highContrast'] === true,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, windows: {} };
  }
}

export function serializeSettings(settings: Settings): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(settings, null, 2) + '\n');
}
