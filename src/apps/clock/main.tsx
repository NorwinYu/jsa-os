import { useEffect, useRef, useState } from 'react';
import { documentLanguage, tr } from '../../shared/i18n';
import { sys } from '@js-anything/sdk';
import { createRoot } from 'react-dom/client';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

const TIMERS = '/home/.timers.json';

const writeTimer = (at: number | null, length = ''): void => {
  const body =
    at === null
      ? '[]'
      : JSON.stringify([{ id: Date.now(), label: t('clock.timerDone'), body: t('clock.timerBody').replace('{n}', length), at }]);
  void sys.fs.writeText(TIMERS, body).catch(() => undefined);
};

const lengthText = (minutes: number, seconds: number): string => {
  if (minutes > 0 && seconds > 0) return `${minutes} ${tr(documentLanguage(), 'clock.minutes')} ${seconds} ${tr(documentLanguage(), 'clock.seconds')}`;
  return minutes > 0 ? `${minutes} ${tr(documentLanguage(), 'clock.minutes')}` : `${seconds} ${tr(documentLanguage(), 'clock.seconds')}`;
};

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

function countdownText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

const ZONES = [
  { label: '上海', labelEn: 'Shanghai', zone: 'Asia/Shanghai' },
  { label: '东京', labelEn: 'Tokyo', zone: 'Asia/Tokyo' },
  { label: '伦敦', labelEn: 'London', zone: 'Europe/London' },
  { label: '纽约', labelEn: 'New York', zone: 'America/New_York' },
  { label: '洛杉矶', labelEn: 'Los Angeles', zone: 'America/Los_Angeles' },
  { label: '悉尼', labelEn: 'Sydney', zone: 'Australia/Sydney' },
];

type Tab = 'clock' | 'stopwatch' | 'timer' | 'world' | 'alarm';

interface Alarm {
  id: number;
  label: string;
  time: string;
  enabled: boolean;
  lastFired: string;
}

const ALARMS = '/home/.alarms.json';

const readAlarms = async (): Promise<Alarm[]> => {
  try {
    const parsed = JSON.parse(await sys.fs.readText(ALARMS)) as Alarm[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeAlarms = (list: Alarm[]): void => {
  void sys.fs.writeText(ALARMS, JSON.stringify(list)).catch(() => undefined);
};

function App() {
  const [tab, setTab] = useState<Tab>('clock');
  const [now, setNow] = useState(() => new Date());

  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [laps, setLaps] = useState<number[]>([]);
  const elapsedRef = useRef(0);
  const startRef = useRef(0);

  const [minutes, setMinutes] = useState(5);
  const [seconds, setSeconds] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [timing, setTiming] = useState(false);
  const endRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const notifiedRef = useRef(false);
  const [finished, setFinished] = useState(false);
  const [alarms, setAlarms] = useState<Alarm[]>([]);
  const [alarmTime, setAlarmTime] = useState('07:30');
  const [alarmLabel, setAlarmLabel] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!running) return;
    startRef.current = Date.now() - elapsedRef.current;
    const timer = window.setInterval(() => {
      elapsedRef.current = Date.now() - startRef.current;
      setElapsed(elapsedRef.current);
    }, 50);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    void (async () => {
      setAlarms(await readAlarms());
    })();
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const parsed = JSON.parse(await sys.fs.readText(TIMERS)) as { at: number }[];
        const next = parsed.find((item) => item.at > Date.now());
        if (next) {
          endRef.current = next.at;
          notifiedRef.current = false;
          setRemaining(next.at - Date.now());
          setTiming(true);
        }
      } catch {
        // No pending timer.
      }
    })();
  }, []);

  useEffect(() => {
    if (!timing) return;
    const tick = (): void => {
      const left = Math.max(0, endRef.current - Date.now());
      setRemaining(left);
      if (left === 0) {
        setTiming(false);
        setFinished(true);
        // The shell fires the notification for due timers, so it also works after
        // this window is closed.
        if (!notifiedRef.current) {
          notifiedRef.current = true;
          writeTimer(null);
        }
      }
    };
    tick();
    timerRef.current = window.setInterval(tick, 250);
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      timerRef.current = null;
    };
  }, [timing, minutes, seconds]);

  const reset = (): void => {
    setRunning(false);
    elapsedRef.current = 0;
    setElapsed(0);
    setLaps([]);
  };

  const lap = (): void => {
    setLaps((previous) => [elapsedRef.current, ...previous].slice(0, 8));
  };

  const startTimer = (): void => {
    const total = Math.max(1, minutes * 60 + seconds);
    setFinished(false);
    endRef.current = Date.now() + total * 1000;
    notifiedRef.current = false;
    setRemaining(total * 1000);
    setTiming(true);
    writeTimer(endRef.current, lengthText(minutes, seconds));
  };

  const stopTimer = (): void => {
    setTiming(false);
    setFinished(false);
    setRemaining(0);
    writeTimer(null);
  };

  return (
    <div className="clock">
      <div className="clock-tabs">
        {(['clock', 'stopwatch', 'timer', 'world', 'alarm'] as const).map((item) => (
          <button
            key={item}
            type="button"
            className={tab === item ? 'is-active' : ''}
            onClick={() => setTab(item)}
          >
            {t(`clock.${item}`)}
          </button>
        ))}
      </div>

      {tab === 'clock' ? (
        <div className="clock-face">
          <div className="clock-time">{clockText(now)}</div>
          <div className="clock-date">{dateText(now)}</div>
        </div>
      ) : null}

      {tab === 'stopwatch' ? (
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
      ) : null}

      {tab === 'timer' ? (
        <div className="clock-face">
          <div className="clock-time clock-stopwatch">
            {countdownText(timing ? remaining : finished ? 0 : (minutes * 60 + seconds) * 1000)}
          </div>
          <div className="clock-buttons clock-timer-input">
            <input
              className="clock-number"
              type="number"
              min={0}
              max={180}
              value={minutes}
              disabled={timing}
              onChange={(event) => setMinutes(Math.max(0, Number(event.target.value) || 0))}
            />
            <span className="clock-unit">{t('clock.minutes')}</span>
            <input
              className="clock-number"
              type="number"
              min={0}
              max={59}
              value={seconds}
              disabled={timing}
              onChange={(event) => setSeconds(Math.max(0, Math.min(59, Number(event.target.value) || 0)))}
            />
            <span className="clock-unit">{t('clock.seconds')}</span>
          </div>
          <div className="clock-buttons">
            <button type="button" onClick={startTimer} disabled={timing}>
              {t('clock.start')}
            </button>
            <button type="button" onClick={stopTimer} disabled={!timing && remaining === 0}>
              {t('clock.reset')}
            </button>
          </div>
        </div>
      ) : null}

      {tab === 'alarm' ? (
        <div className="clock-face clock-alarm">
          <div className="clock-buttons clock-alarm-form">
            <input className="clock-number" type="time" value={alarmTime} onChange={(event) => setAlarmTime(event.target.value)} />
            <input
              className="clock-alarm-label"
              value={alarmLabel}
              placeholder={t('clock.alarmLabel')}
              onChange={(event) => setAlarmLabel(event.target.value)}
            />
            <button
              type="button"
              onClick={() => {
                const next = [
                  ...alarms,
                  { id: Date.now(), label: alarmLabel.trim() || t('clock.alarm'), time: alarmTime, enabled: true, lastFired: '' },
                ].sort((a, b) => a.time.localeCompare(b.time));
                setAlarms(next);
                writeAlarms(next);
                setAlarmLabel('');
              }}
            >
              {t('clock.addAlarm')}
            </button>
          </div>
          <div className="clock-alarms">
            {alarms.length === 0 ? <div className="clock-alarm-empty">{t('clock.noAlarms')}</div> : null}
            {alarms.map((alarm) => (
              <div key={alarm.id} className={`clock-alarm-row${alarm.enabled ? '' : ' is-off'}`}>
                <span className="clock-alarm-time">{alarm.time}</span>
                <span className="clock-alarm-name">{alarm.label}</span>
                <button
                  type="button"
                  className="clock-alarm-toggle"
                  onClick={() => {
                    const next = alarms.map((item) => (item.id === alarm.id ? { ...item, enabled: !item.enabled } : item));
                    setAlarms(next);
                    writeAlarms(next);
                  }}
                >
                  {alarm.enabled ? t('clock.on') : t('clock.off')}
                </button>
                <button
                  type="button"
                  className="clock-alarm-remove"
                  onClick={() => {
                    const next = alarms.filter((item) => item.id !== alarm.id);
                    setAlarms(next);
                    writeAlarms(next);
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {tab === 'world' ? (
        <div className="clock-world">
          {ZONES.map((city) => {
            const time = new Intl.DateTimeFormat(documentLanguage() === 'en' ? 'en-US' : 'zh-CN', {
              timeZone: city.zone,
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            }).format(now);
            const day = new Intl.DateTimeFormat('en-US', { timeZone: city.zone, day: 'numeric' }).format(now);
            const today = new Intl.DateTimeFormat('en-US', { timeZone: city.zone, day: 'numeric' }).format(now);
            const localDay = new Intl.DateTimeFormat('en-US', { day: 'numeric' }).format(now);
            const shift = Number(day) - Number(localDay);
            return (
              <div key={city.zone} className="clock-world-row">
                <span className="clock-world-city">{documentLanguage() === 'en' ? city.labelEn : city.label}</span>
                <span className="clock-world-time">{time}</span>
                <span className="clock-world-shift">
                  {shift === 0 ? t('clock.today') : shift > 0 ? `+${shift}` : `${shift}`}
                </span>
              </div>
            );
          })}
          <div className="clock-world-note">{t('clock.worldNote')}</div>
        </div>
      ) : null}
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
