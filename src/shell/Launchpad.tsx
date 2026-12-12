import { useEffect, useMemo, useState } from 'react';
import type { Manifest } from '../shared/protocol';
import { tr, type Language } from '../shared/i18n';

export interface LaunchpadProps {
  apps: readonly Manifest[];
  icons: Readonly<Record<string, string>>;
  language: Language;
  onLaunch: (appId: string) => void;
  onClose: () => void;
}

/** Categories shown as filter chips; unknown ids fall under "other". */
const CATEGORY: Record<string, 'system' | 'create' | 'work' | 'games'> = {
  files: 'system',
  terminal: 'system',
  browser: 'system',
  activity: 'system',
  disk: 'system',
  logs: 'system',
  vault: 'system',
  automation: 'system',
  settings: 'system',
  appstore: 'system',
  trash: 'system',
  clock: 'system',
  calculator: 'system',
  textedit: 'create',
  paint: 'create',
  imageviewer: 'create',
  photos: 'create',
  music: 'create',
  notes: 'create',
  calendar: 'work',
  converter: 'work',
  dictionary: 'work',
  reminders: 'work',
  mail: 'work',
  backup: 'work',
  minesweeper: 'games',
  game2048: 'games',
};

/** Full-screen app browser: every installed window app, searchable. */
export function Launchpad({ apps, icons, language, onLaunch, onClose }: LaunchpadProps): React.ReactElement {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | 'system' | 'create' | 'work' | 'games' | 'other'>('all');
  const en = language === 'en';
  const nameOf = (app: Manifest): string => (en && app.nameEn ? app.nameEn : app.name);


  const windowApps = useMemo(() => apps.filter((app) => !app.console), [apps]);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return windowApps
      .filter((app) => category === 'all' || (CATEGORY[app.id] ?? 'other') === category)
      .filter((app) => needle === '' || nameOf(app).toLowerCase().includes(needle) || app.id.includes(needle))
      .sort((a, b) => nameOf(a).localeCompare(nameOf(b), en ? 'en' : 'zh-Hans-CN'));
  }, [windowApps, query, category, language]);

  const categories: { id: typeof category; label: string }[] = [
    { id: 'all', label: tr(language, 'lp.catAll') },
    { id: 'system', label: tr(language, 'lp.catSystem') },
    { id: 'create', label: tr(language, 'lp.catCreate') },
    { id: 'work', label: tr(language, 'lp.catWork') },
    { id: 'games', label: tr(language, 'lp.catGames') },
    { id: 'other', label: tr(language, 'lp.catOther') },
  ];

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const first = visible[0];
        if (first) onLaunch(first.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, visible, onLaunch]);

  return (
    <div className="launchpad" onPointerDown={() => onClose()}>
      <div className="launchpad-inner" onPointerDown={(event) => event.stopPropagation()}>
        <div className="launchpad-head">
          <input
            className="launchpad-search"
            autoFocus
            value={query}
            placeholder={tr(language, 'lp.search')}
            onChange={(event) => setQuery(event.target.value)}
          />
          <span className="launchpad-count">{tr(language, 'lp.count').replace('{n}', String(visible.length))}</span>
        </div>
        <div className="launchpad-categories">
          {categories.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`launchpad-chip${category === item.id ? ' is-active' : ''}`}
              onClick={() => setCategory(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {visible.length === 0 ? (
          <div className="launchpad-empty">{tr(language, 'lp.empty')}</div>
        ) : (
          <div className="launchpad-grid">
            {visible.map((app) => (
              <button
                key={app.id}
                type="button"
                className="launchpad-item"
                onClick={() => {
                  onLaunch(app.id);
                  onClose();
                }}
              >
                {icons[app.id] ? (
                  <img
                    className="launchpad-icon"
                    alt=""
                    draggable={false}
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(icons[app.id] as string)}`}
                  />
                ) : (
                  <span className="launchpad-icon-placeholder" />
                )}
                <span className="launchpad-name">{nameOf(app)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
