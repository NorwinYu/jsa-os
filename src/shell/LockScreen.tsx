import { useEffect, useState } from 'react';
import type { Shell } from './shell';
import { tr, type Language } from '../shared/i18n';

interface LockUser {
  name: string;
  pin: string | null;
}

interface LockScreenProps {
  shell: Shell;
  wallpaper: string | null;
  pin: string | null;
  language: Language;
  users?: LockUser[];
  currentUser?: string;
}

/** The login screen: no password, click or press Enter to unlock. */
export function LockScreen({ shell, wallpaper, pin, language, users, currentUser }: LockScreenProps) {
  const profiles = users && users.length > 0 ? users : [{ name: currentUser ?? '', pin }];
  const [selected, setSelected] = useState(currentUser ?? profiles[0]?.name ?? '');
  const selectedPin = profiles.find((user) => user.name === selected)?.pin ?? null;
  const [now, setNow] = useState(() => new Date());
  const [leaving, setLeaving] = useState(false);
  const [entry, setEntry] = useState('');
  const [error, setError] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);

  const unlock = (value: string = entry): void => {
    if (leaving || Date.now() < lockedUntil) return;
    if (selectedPin !== null && value !== selectedPin) {
      const next = attempts + 1;
      setAttempts(next);
      setError(true);
      setEntry('');
      if (next >= 5) {
        // Five wrong attempts: pause for 30 seconds before accepting input again.
        setLockedUntil(Date.now() + 30_000);
        setAttempts(0);
      }
      window.setTimeout(() => setError(false), 900);
      return;
    }
    if (selected !== '' && selected !== currentUser) {
      void shell.switchUser(selected);
      return;
    }
    setLeaving(true);
    window.setTimeout(() => shell.unlock(), 280);
  };

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (lockedUntil === 0) return;
    const timer = window.setInterval(() => {
      if (Date.now() >= lockedUntil) setLockedUntil(0);
    }, 500);
    return () => window.clearInterval(timer);
  }, [lockedUntil]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        unlock();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shell, unlock]);

  const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  const date = new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(now);

  return (
    <div
      id="lock-screen"
      className={leaving ? 'is-leaving' : ''}
      style={
        wallpaper
          ? {
              backgroundImage: `linear-gradient(rgba(8, 10, 16, 0.55), rgba(8, 10, 16, 0.78)), url("${wallpaper}")`,
              backgroundSize: 'cover, cover',
              backgroundPosition: 'center, center',
            }
          : undefined
      }
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && selectedPin === null) unlock();
      }}
    >
      <div className="lock-clock">{time}</div>
      <div className="lock-date">{date}</div>
      <div className="lock-user">
        <div className="lock-avatar">{selected.slice(0, 2) || 'JS'}</div>
        <div className="lock-name">{selected || tr(language, 'lock.user')}</div>
      </div>
      {profiles.length > 1 ? (
        <div className="lock-users">
          {profiles.map((user) => (
            <button
              type="button"
              key={user.name}
              className={`lock-user-chip${user.name === selected ? ' is-active' : ''}`}
              onClick={() => {
                setSelected(user.name);
                setEntry('');
                setError(false);
              }}
            >
              {user.name}
            </button>
          ))}
        </div>
      ) : null}
      {selectedPin !== null ? (
        <div className={`lock-pin${error ? ' is-error' : ''}`}>
          <div className="lock-pin-dots" aria-hidden="true">
            {[0, 1, 2, 3].map((position) => (
              <span key={position} className={`lock-dot${entry.length > position ? ' is-on' : ''}`} />
            ))}
          </div>
          <input
            className="lock-pin-input"
            type="password"
            inputMode="numeric"
            autoFocus
            maxLength={4}
            aria-label={tr(language, 'lock.pin')}
            value={entry}
            disabled={Date.now() < lockedUntil}
            onChange={(event) => {
              const next = event.target.value.replace(/\D/g, '').slice(0, 4);
              setEntry(next);
              if (next.length === 4) window.setTimeout(() => unlock(next), 120);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                unlock();
              }
            }}
          />
          <button type="button" className="lock-unlock" disabled={Date.now() < lockedUntil} onClick={() => unlock()}>
            {tr(language, 'lock.unlock')}
          </button>
          <div className="lock-hint">
            {Date.now() < lockedUntil
              ? tr(language, 'lock.cooldown').replace('{n}', String(Math.ceil((lockedUntil - Date.now()) / 1000)))
              : error
                ? tr(language, 'lock.pinWrong')
                : tr(language, 'lock.pinHint')}
          </div>
        </div>
      ) : (
        <>
          <button type="button" className="lock-unlock" autoFocus onClick={() => unlock()}>
            {tr(language, 'lock.unlock')}
          </button>
          <div className="lock-hint">{tr(language, 'lock.noPassword')}</div>
        </>
      )}
    </div>
  );
}
