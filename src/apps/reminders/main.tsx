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

  // The shell fires due reminders (even with this window closed), so the app only
  // reloads the list periodically.
  const schedule = useCallback((_list: Reminder[]): void => {
    // no-op: scheduling lives in the shell
  }, []);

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
    const poll = window.setInterval(() => {
      void read().then((list) => setItems(list)).catch(() => undefined);
    }, 3000);
    return () => {
      window.clearInterval(poll);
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
