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

/** Full-screen app browser: every installed window app, searchable. */
export function Launchpad({ apps, icons, language, onLaunch, onClose }: LaunchpadProps): React.ReactElement {
  const [query, setQuery] = useState('');
  const en = language === 'en';
  const nameOf = (app: Manifest): string => (en && app.nameEn ? app.nameEn : app.name);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return apps
      .filter((app) => !app.console)
      .filter((app) => needle === '' || nameOf(app).toLowerCase().includes(needle) || app.id.includes(needle))
      .sort((a, b) => nameOf(a).localeCompare(nameOf(b), en ? 'en' : 'zh-Hans-CN'));
  }, [apps, query, language]);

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
