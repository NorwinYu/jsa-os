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
  repeat?: 'daily' | 'weekly';
  color?: 'red' | 'orange' | 'green' | 'blue';
}

const TAG_COLORS = ['red', 'orange', 'green', 'blue'] as const;
const TAG_HEX: Record<string, string> = {
  red: '#ff453a',
  orange: '#ff9f0a',
  green: '#30d158',
  blue: '#0a84ff',
};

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
  const [minutes, setMinutes] = useState<string>('1');
  const [custom, setCustom] = useState<string>('');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<'time' | 'name'>('time');
  const [repeat, setRepeat] = useState<'none' | 'daily' | 'weekly'>('none');
  const [editing, setEditing] = useState<{ id: number; text: string; when: string; repeat: 'none' | 'daily' | 'weekly' } | null>(null);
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
    const at =
      minutes === 'custom'
        ? new Date(custom).getTime()
        : Date.now() + Number(minutes) * 60_000;
    if (!Number.isFinite(at) || at <= Date.now()) return;
    const reminder: Reminder = {
      id: Date.now(),
      text: value,
      at,
      done: false,
      ...(repeat === 'none' ? {} : { repeat }),
    };
    const next = [...items, reminder].sort((a, b) => a.at - b.at);
    setItems(next);
    await write(next);
    setText('');
    schedule(next);
  };

  const saveEdit = async (): Promise<void> => {
    if (!editing) return;
    const text = editing.text.trim();
    if (text === '') return;
    const at = new Date(editing.when).getTime();
    const next = items
      .map((item) =>
        item.id === editing.id
          ? {
              ...item,
              text,
              ...(Number.isFinite(at) ? { at } : {}),
              ...(editing.repeat === 'none' ? { repeat: undefined } : { repeat: editing.repeat }),
            }
          : item,
      )
      .sort((a, b) => a.at - b.at);
    setItems(next);
    await write(next);
    schedule(next);
    setEditing(null);
  };

  const toggleDone = async (id: number): Promise<void> => {
    const next = items.map((item) => (item.id === id ? { ...item, done: !item.done } : item));
    setItems(next);
    await write(next);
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
        <select className="rm-select" value={minutes} onChange={(event) => setMinutes(event.target.value)}>
          {[1, 5, 15, 30, 60].map((value) => (
            <option key={value} value={String(value)}>
              {t('rm.inMinutes').replace('{n}', String(value))}
            </option>
          ))}
          <option value="custom">{t('rm.custom')}</option>
        </select>
        {minutes === 'custom' ? (
          <input
            className="rm-when"
            type="datetime-local"
            value={custom}
            onChange={(event) => setCustom(event.target.value)}
          />
        ) : null}
        <select
          className="rm-select rm-repeat"
          value={repeat}
          onChange={(event) => setRepeat(event.target.value as 'none' | 'daily' | 'weekly')}
          title={t('rm.repeat')}
        >
          <option value="none">{t('rm.repeatNone')}</option>
          <option value="daily">{t('rm.repeatDaily')}</option>
          <option value="weekly">{t('rm.repeatWeekly')}</option>
        </select>
        <button type="button" className="rm-button" onClick={() => void add()}>
          {t('rm.add')}
        </button>
      </header>

      <div className="rm-tools">
        <input
          className="rm-search"
          value={query}
          placeholder={t('rm.search')}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button
          type="button"
          className="rm-sort"
          onClick={() => setSortKey((key) => (key === 'time' ? 'name' : 'time'))}
          title={t('rm.sortHint')}
        >
          {sortKey === 'time' ? t('rm.sortTime') : t('rm.sortName')}
        </button>
        <span className="rm-count">{t('rm.count').replace('{n}', String(items.filter((item) => !item.done).length))}</span>
      </div>

      {editing ? (
        <div className="rm-edit-bar">
          <input
            className="rm-input"
            value={editing.text}
            onChange={(event) => setEditing({ ...editing, text: event.target.value })}
            autoFocus
          />
          <input
            className="rm-when"
            type="datetime-local"
            value={editing.when}
            onChange={(event) => setEditing({ ...editing, when: event.target.value })}
          />
          <select
            className="rm-select rm-repeat"
            value={editing.repeat}
            onChange={(event) => setEditing({ ...editing, repeat: event.target.value as 'none' | 'daily' | 'weekly' })}
          >
            <option value="none">{t('rm.repeatNone')}</option>
            <option value="daily">{t('rm.repeatDaily')}</option>
            <option value="weekly">{t('rm.repeatWeekly')}</option>
          </select>
          <button type="button" className="rm-button" onClick={() => void saveEdit()}>
            {t('rm.save')}
          </button>
          <button type="button" className="rm-button" onClick={() => setEditing(null)}>
            {t('rm.cancel')}
          </button>
        </div>
      ) : null}

      <div className="rm-list">
        {items.filter((item) => !item.done).length === 0 && items.length === 0 ? (
          <div className="rm-empty">{t('rm.empty')}</div>
        ) : null}
        {items
          .filter((item) => !item.done)
          .filter((item) => query.trim() === '' || item.text.toLowerCase().includes(query.trim().toLowerCase()))
          .sort((a, b) => (sortKey === 'time' ? a.at - b.at : a.text.localeCompare(b.text, 'zh-Hans-CN')))
          .map((item) => {
            const overdue = item.at < Date.now();
            const delta = Math.round((item.at - Date.now()) / 60_000);
            return (
              <div key={item.id} className={`rm-item${overdue ? ' is-overdue' : ''}`}>
                <button type="button" className="rm-check" onClick={() => void toggleDone(item.id)} title={t('rm.markDone')}>
                  ○
                </button>
                <button
                  type="button"
                  className={`rm-tag${item.color ? ' is-set' : ''}`}
                  style={item.color ? { background: TAG_HEX[item.color] } : undefined}
                  title={t('rm.tag')}
                  aria-label={t('rm.tag')}
                  onClick={() => {
                    void (async () => {
                      const at = item.color ? TAG_COLORS.indexOf(item.color) : -1;
                      const nextColor = TAG_COLORS[(at + 1) % (TAG_COLORS.length + 1)];
                      const next = items.map((entry) =>
                        entry.id === item.id ? { ...entry, color: nextColor ?? undefined } : entry,
                      );
                      setItems(next);
                      await write(next);
                      schedule(next);
                    })();
                  }}
                />
                <div className="rm-body">
                  <div className="rm-text">{item.text}</div>
                  <div className="rm-meta">
                    {item.repeat ? (
                      <span className="rm-repeat-tag">
                        {item.repeat === 'daily' ? t('rm.repeatDaily') : t('rm.repeatWeekly')}
                      </span>
                    ) : null}
                    {overdue
                      ? `${t('rm.overdue')} · ${new Date(item.at).toLocaleString(documentLanguage() === 'en' ? 'en-US' : 'zh-CN', { hour12: false })}`
                      : delta <= 1
                        ? t('rm.soon')
                        : `${t('rm.remaining')} ${delta} ${t('rm.minutes')}`}
                  </div>
                </div>
                <button
                  type="button"
                  className="rm-edit"
                  aria-label={t('rm.edit')}
                  title={t('rm.edit')}
                  onClick={() =>
                    setEditing({
                      id: item.id,
                      text: item.text,
                      when: new Date(item.at - new Date(item.at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16),
                      repeat: item.repeat ?? 'none',
                    })
                  }
                >
                  ✎
                </button>
                <button type="button" className="rm-remove" onClick={() => void remove(item.id)}>
                  ×
                </button>
              </div>
            );
          })}
        {items.filter((item) => item.done).length > 0 ? (
          <div className="rm-done-head">{t('rm.completed')}</div>
        ) : null}
        {items
          .filter((item) => item.done)
          .map((item) => (
            <div key={item.id} className="rm-item is-done">
              <button type="button" className="rm-check" onClick={() => void toggleDone(item.id)} title={t('rm.undo')}>
                ✓
              </button>
              <div className="rm-body">
                <div className="rm-text">{item.text}</div>
                <div className="rm-meta">{t('rm.done')}</div>
              </div>
              <button type="button" className="rm-remove" onClick={() => void remove(item.id)}>
                ×
              </button>
            </div>
          ))}
      </div>

      <footer className="rm-foot">{t('rm.hint')}</footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
