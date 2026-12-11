/** Accent colours offered in the settings app. */
export const ACCENTS = {
  blue: '#0a84ff',
  purple: '#bf5af2',
  pink: '#ff2d55',
  orange: '#ff9f0a',
  green: '#30d158',
} as const;

export type AccentName = keyof typeof ACCENTS;

export const ACCENT_NAMES = Object.keys(ACCENTS) as AccentName[];

export const isAccentName = (value: unknown): value is AccentName =>
  typeof value === 'string' && value in ACCENTS;

export const accentColor = (name: AccentName): string => ACCENTS[name] ?? ACCENTS.blue;
