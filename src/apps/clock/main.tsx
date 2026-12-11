import { useEffect, useRef, useState } from 'react';
import { documentLanguage, tr } from '../../shared/i18n';
import { createRoot } from 'react-dom/client';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);



const pad = (value: number, length = 2): string => String(value).padStart(length, '0');

function clockText(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function dateText(date: Date): string {
  return new Intl.DateTimeFormat(documentLanguage() === 'en' ? 'en-US' : 'zh-CN', { dateStyle: 'full' }).format(date);
}

function stopwatchText(ms: number): string {
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  const centis = Math.floor((ms % 1000) / 10);
  return `${pad(minutes)}:${pad(seconds)}.${pad(centis)}`;
}

function App() {
  const [tab, setTab] = useState<'clock' | 'stopwatch'>('clock');
  const [now, setNow] = useState(() => new Date());

  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [laps, setLaps] = useState<number[]>([]);
  const elapsedRef = useRef(0);
  const startRef = useRef(0);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 250);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!running) return;
    startRef.current = Date.now() - elapsedRef.current;
    const timer = setInterval(() => {
      elapsedRef.current = Date.now() - startRef.current;
      setElapsed(elapsedRef.current);
    }, 50);
    return () => clearInterval(timer);
  }, [running]);

  const reset = (): void => {
    setRunning(false);
    elapsedRef.current = 0;
    setElapsed(0);
    setLaps([]);
  };

  const lap = (): void => {
    setLaps((previous) => [elapsedRef.current, ...previous].slice(0, 8));
  };

  return (
    <div className="clock">
      <div className="clock-tabs">
        <button type="button" className={tab === 'clock' ? 'is-active' : ''} onClick={() => setTab('clock')}>
          {t('clock.clock')}
        </button>
        <button
          type="button"
          className={tab === 'stopwatch' ? 'is-active' : ''}
          onClick={() => setTab('stopwatch')}
        >
          {t('clock.stopwatch')}
        </button>
      </div>

      {tab === 'clock' ? (
        <div className="clock-face">
          <div className="clock-time">{clockText(now)}</div>
          <div className="clock-date">{dateText(now)}</div>
        </div>
      ) : (
        <div className="clock-face">
          <div className="clock-time clock-stopwatch">{stopwatchText(elapsed)}</div>
          <div className="clock-buttons">
            <button type="button" onClick={() => setRunning((value) => !value)}>
              {running ? t('clock.pause') : elapsed > 0 ? t('clock.resume') : t('clock.start')}
            </button>
            <button type="button" onClick={lap} disabled={!running}>
              {t('clock.lap')}
            </button>
            <button type="button" onClick={reset} disabled={running && elapsed === 0}>
              {t('clock.reset')}
            </button>
          </div>
          <div className="clock-laps">
            {laps.map((value, index) => (
              <div key={`${value}-${index}`} className="clock-lap">
                <span>{t('clock.lapNumber')} {laps.length - index}</span>
                <span>{stopwatchText(value)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
