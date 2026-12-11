import { useEffect, useState } from 'react';
import type { Shell } from './shell';

interface LockScreenProps {
  shell: Shell;
  wallpaper: string | null;
  pin: string | null;
}

/** The login screen: no password, click or press Enter to unlock. */
export function LockScreen({ shell, wallpaper, pin }: LockScreenProps) {
  const [now, setNow] = useState(() => new Date());
  const [leaving, setLeaving] = useState(false);
  const [entry, setEntry] = useState('');
  const [error, setError] = useState(false);

  const unlock = (): void => {
    if (leaving) return;
    if (pin !== null && entry !== pin) {
      setError(true);
      setEntry('');
      window.setTimeout(() => setError(false), 900);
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
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        unlock();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shell]);

  const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  const date = new Intl.DateTimeFormat('zh-CN', {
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
        if (event.target === event.currentTarget && pin === null) unlock();
      }}
    >
      <div className="lock-clock">{time}</div>
      <div className="lock-date">{date}</div>
      <div className="lock-user">
        <div className="lock-avatar">JS</div>
        <div className="lock-name">JS Anything</div>
      </div>
      {pin !== null ? (
        <div className={`lock-pin${error ? ' is-error' : ''}`}>
          <input
            className="lock-pin-input"
            type="password"
            inputMode="numeric"
            autoFocus
            maxLength={4}
            placeholder="4 位 PIN"
            value={entry}
            onChange={(event) => setEntry(event.target.value.replace(/\D/g, '').slice(0, 4))}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                unlock();
              }
            }}
          />
          <button type="button" className="lock-unlock" onClick={() => unlock()}>
            解锁
          </button>
          <div className="lock-hint">{error ? 'PIN 不正确' : '输入 4 位 PIN 后按回车'}</div>
        </div>
      ) : (
        <>
          <button type="button" className="lock-unlock" autoFocus onClick={() => unlock()}>
            解锁
          </button>
          <div className="lock-hint">无需密码 · 点击空白处或按回车</div>
        </>
      )}
    </div>
  );
}
