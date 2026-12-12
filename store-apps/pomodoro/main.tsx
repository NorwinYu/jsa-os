import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../src/shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);
const FOCUS = 25 * 60;
const BREAK = 5 * 60;

function App(): React.ReactElement {
  const [seconds, setSeconds] = useState(FOCUS);
  const [running, setRunning] = useState(false);
  const [breaking, setBreaking] = useState(false);
  const [rounds, setRounds] = useState(0);
  const timer = useRef<number | null>(null);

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
      setRounds((value) => value + 1);
      void sys.notify(t('pomo.done'), t('pomo.breakHint')).catch(() => undefined);
      setBreaking(true);
      setSeconds(BREAK);
    } else {
      void sys.notify(t('pomo.breakDone'), t('pomo.focusHint')).catch(() => undefined);
      setBreaking(false);
      setSeconds(FOCUS);
    }
  }, [seconds, breaking]);

  const mmss = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const total = breaking ? BREAK : FOCUS;
  const progress = Math.round((1 - seconds / total) * 360);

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
            setSeconds(FOCUS);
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
