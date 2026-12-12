import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../src/shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);
const FOCUS_OPTIONS = [15, 20, 25, 30, 45, 50];
const BREAK_OPTIONS = [5, 10, 15];

const playChime = (kind: 'focus' | 'break'): void => {
  const notes =
    kind === 'focus'
      ? [
          { frequency: 660, durationMs: 180, gain: 0.25, atMs: 0 },
          { frequency: 880, durationMs: 220, gain: 0.25, atMs: 220 },
          { frequency: 1174, durationMs: 300, gain: 0.22, atMs: 520 },
        ]
      : [
          { frequency: 660, durationMs: 200, gain: 0.22, atMs: 0 },
          { frequency: 523, durationMs: 260, gain: 0.2, atMs: 240 },
        ];
  void notes
    .reduce<Promise<unknown>>((chain, note) => chain.then(() => sys.audio.tone(note)), Promise.resolve())
    .catch(() => undefined);
};

function App(): React.ReactElement {
  const [muted, setMuted] = useState(false);
  const [focusMin, setFocusMin] = useState(25);
  const [breakMin, setBreakMin] = useState(5);
  const [seconds, setSeconds] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [breaking, setBreaking] = useState(false);
  const [rounds, setRounds] = useState(0);
  const timer = useRef<number | null>(null);
  const today = new Date();
  const dayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const [todayCount, setTodayCount] = useState(0);
  const [todayMinutes, setTodayMinutes] = useState(0);

  const store = useRef({ day: dayKey, count: 0, minutes: 0 });

  useEffect(() => {
    void (async () => {
      try {
        const raw = JSON.parse(await sys.fs.readText('/home/.pomodoro.json')) as {
          day?: string;
          count?: number;
          minutes?: number;
          focusMin?: number;
          breakMin?: number;
          muted?: boolean;
        };
        if (raw.muted === true) setMuted(true);
        if (typeof raw.focusMin === 'number' && FOCUS_OPTIONS.includes(raw.focusMin)) {
          setFocusMin(raw.focusMin);
          setSeconds(raw.focusMin * 60);
        }
        if (typeof raw.breakMin === 'number' && BREAK_OPTIONS.includes(raw.breakMin)) setBreakMin(raw.breakMin);
        if (raw.day === dayKey && typeof raw.count === 'number') {
          store.current = { day: dayKey, count: raw.count, minutes: typeof raw.minutes === 'number' ? raw.minutes : 0 };
          setTodayCount(store.current.count);
          setTodayMinutes(store.current.minutes);
        }
      } catch {
        // Starting fresh today.
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!running) return;
    timer.current = window.setInterval(() => {
      setSeconds((value) => Math.max(0, value - 1));
    }, 1000);
    return () => {
      if (timer.current !== null) window.clearInterval(timer.current);
    };
  }, [running]);

  useEffect(() => {
    if (seconds > 0) return;
    setRunning(false);
    if (!breaking) {
      if (!muted) playChime('focus');
      setRounds((value) => value + 1);
      store.current = { day: dayKey, count: store.current.count + 1, minutes: store.current.minutes + focusMin };
      setTodayCount(store.current.count);
      setTodayMinutes(store.current.minutes);
      void sys.fs.writeText('/home/.pomodoro.json', JSON.stringify(store.current, null, 2)).catch(() => undefined);
      void sys.notify(t('pomo.done'), t('pomo.breakHint')).catch(() => undefined);
      setBreaking(true);
      setSeconds(breakMin * 60);
    } else {
      if (!muted) playChime('break');
      void sys.notify(t('pomo.breakDone'), t('pomo.focusHint')).catch(() => undefined);
      setBreaking(false);
      setSeconds(focusMin * 60);
    }
  }, [seconds, breaking, focusMin, breakMin, muted]);

  const mmss = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const total = (breaking ? breakMin : focusMin) * 60;
  const progress = Math.round((1 - seconds / total) * 360);

  useEffect(() => {
    void (async () => {
      try {
        const raw = JSON.parse(await sys.fs.readText('/home/.pomodoro.json')) as Record<string, unknown>;
        await sys.fs.writeText('/home/.pomodoro.json', JSON.stringify({ ...raw, focusMin, breakMin, muted }, null, 2));
      } catch {
        await sys.fs.writeText('/home/.pomodoro.json', JSON.stringify({ day: dayKey, count: 0, minutes: 0, focusMin, breakMin, muted }, null, 2)).catch(() => undefined);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusMin, breakMin, muted]);

  const applyLengths = (nextFocus: number, nextBreak: number): void => {
    setFocusMin(nextFocus);
    setBreakMin(nextBreak);
    if (!running) {
      setBreaking(false);
      setSeconds(nextFocus * 60);
    }
  };

  return (
    <div className="pomo">
      <div
        className={`pomo-ring${breaking ? ' is-break' : ''}${running ? ' is-running' : ''}`}
        style={{ '--p': `${progress}deg` } as React.CSSProperties}
      >
        <div className="pomo-inner">
          <div className="pomo-mode">{breaking ? t('pomo.break') : t('pomo.focus')}</div>
          <div className="pomo-time">{mmss}</div>
          <div className="pomo-rounds">{t('pomo.rounds').replace('{count}', String(rounds))}</div>
        </div>
      </div>
      <div className="pomo-dots" aria-hidden="true">
        {[0, 1, 2, 3].map((dot) => (
          <span key={dot} className={`pomo-dot${dot < rounds % 4 ? ' is-done' : ''}`} />
        ))}
      </div>
      <div className="pomo-lengths">
        <label>
          {t('pomo.focusLabel')}
          <select
            value={focusMin}
            onChange={(event) => applyLengths(Number(event.target.value), breakMin)}
          >
            {FOCUS_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="pomo-mute">
          <input type="checkbox" checked={muted} onChange={(event) => setMuted(event.target.checked)} />
          {t('pomo.mute')}
        </label>
        <button type="button" className="pomo-chime" onClick={() => playChime('focus')}>
          {t('pomo.trySound')}
        </button>
        <label>
          {t('pomo.breakLabel')}
          <select
            value={breakMin}
            onChange={(event) => applyLengths(focusMin, Number(event.target.value))}
          >
            {BREAK_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="pomo-stats">
        {t('pomo.stats').replace('{count}', String(todayCount)).replace('{minutes}', String(todayMinutes))}
      </div>
      <div className="pomo-actions">
        <button type="button" className="pomo-button is-primary" onClick={() => setRunning((value) => !value)}>
          {running ? t('pomo.pause') : t('pomo.start')}
        </button>
        <button
          type="button"
          className="pomo-button"
          onClick={() => {
            setRunning(false);
            setBreaking(false);
            setSeconds(focusMin * 60);
          }}
        >
          {t('pomo.reset')}
        </button>
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
