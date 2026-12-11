import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);
const FILE = '/home/.reminders.json';

interface Reminder {
  id: number;
  text: string;
  at: number;
  done: boolean;
}

const read = async (): Promise<Reminder[]> => {
  try {
    const parsed = JSON.parse(await sys.fs.readText(FILE)) as Reminder[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const write = (items: Reminder[]): Promise<void> => sys.fs.writeText(FILE, JSON.stringify(items, null, 2));

function App(): React.ReactElement {
  const [items, setItems] = useState<Reminder[]>([]);
  const [text, setText] = useState('');
  const [minutes, setMinutes] = useState(1);
  const timers = useRef<number[]>([]);

  const fire = useCallback(
    async (reminder: Reminder): Promise<void> => {
      void sys.notify(t('rm.due'), reminder.text).catch(() => undefined);
      const next = (await read()).map((item) => (item.id === reminder.id ? { ...item, done: true } : item));
      await write(next);
      setItems(next);
    },
    [],
  );

  const schedule = useCallback(
    (list: Reminder[]): void => {
      for (const timer of timers.current) window.clearTimeout(timer);
      timers.current = [];
      const now = Date.now();
      for (const reminder of list) {
        if (reminder.done) continue;
        const delay = reminder.at - now;
        if (delay <= 0) {
          void fire(reminder);
          continue;
        }
        timers.current.push(window.setTimeout(() => void fire(reminder), Math.min(delay, 2_147_483_000)));
      }
    },
    [fire],
  );

  useEffect(() => {
    void (async () => {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        try {
          const list = await read();
          setItems(list);
          schedule(list);
          return;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
    })();
    return () => {
      for (const timer of timers.current) window.clearTimeout(timer);
    };
  }, [schedule]);

  const add = async (): Promise<void> => {
    const value = text.trim();
    if (value === '') return;
    const reminder: Reminder = { id: Date.now(), text: value, at: Date.now() + minutes * 60_000, done: false };
    const next = [...items, reminder].sort((a, b) => a.at - b.at);
    setItems(next);
    await write(next);
    setText('');
    schedule(next);
  };

  const remove = async (id: number): Promise<void> => {
    const next = items.filter((item) => item.id !== id);
    setItems(next);
    await write(next);
    schedule(next);
  };

  return (
    <div className="rm">
      <header className="rm-head">
        <input
          className="rm-input"
          value={text}
          placeholder={t('rm.placeholder')}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void add();
          }}
        />
        <select className="rm-select" value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
          {[1, 5, 15, 30, 60].map((value) => (
            <option key={value} value={value}>
              {t('rm.inMinutes').replace('{n}', String(value))}
            </option>
          ))}
        </select>
        <button type="button" className="rm-button" onClick={() => void add()}>
          {t('rm.add')}
        </button>
      </header>

      <div className="rm-list">
        {items.length === 0 ? (
          <div className="rm-empty">{t('rm.empty')}</div>
        ) : (
          items.map((item) => (
            <div key={item.id} className={`rm-item${item.done ? ' is-done' : ''}`}>
              <div className="rm-text">{item.text}</div>
              <div className="rm-meta">
                {new Date(item.at).toLocaleString(documentLanguage() === 'en' ? 'en-US' : 'zh-CN', { hour12: false })}
                {item.done ? ` · ${t('rm.done')}` : ''}
              </div>
              <button type="button" className="rm-remove" onClick={() => void remove(item.id)}>
                ×
              </button>
            </div>
          ))
        )}
      </div>

      <footer className="rm-foot">{t('rm.hint')}</footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
