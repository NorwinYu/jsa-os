import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import type { Manifest } from '../../shared/protocol';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);
const FILE = '/home/.automations.json';

interface Automation {
  id: number;
  name: string;
  enabled: boolean;
  schedule: { type: 'interval'; minutes: number } | { type: 'daily'; at: string };
  action:
    | { type: 'notify'; text: string }
    | { type: 'app'; appId: string }
    | { type: 'backup' }
    | { type: 'emptyTrash' }
    | { type: 'lock' };
  lastRun: number;
}

const read = async (): Promise<Automation[]> => {
  try {
    const parsed = JSON.parse(await sys.fs.readText(FILE)) as Automation[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const write = (list: Automation[]): Promise<void> => sys.fs.writeText(FILE, JSON.stringify(list, null, 2));

function App(): React.ReactElement {
  const [items, setItems] = useState<Automation[]>([]);
  const [apps, setApps] = useState<Manifest[]>([]);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'interval' | 'daily'>('interval');
  const [minutes, setMinutes] = useState(10);
  const [at, setAt] = useState('09:00');
  const [action, setAction] = useState<'notify' | 'app' | 'backup' | 'emptyTrash' | 'lock'>('notify');
  const [text, setText] = useState('');
  const [appId, setAppId] = useState('files');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<number | null>(null);

  useEffect(() => {
    void (async () => {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        try {
          setItems(await read());
          setApps((await sys.images.list()) as Manifest[]);
          return;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
    })();
  }, []);

  const add = async (): Promise<void> => {
    if (name.trim() === '') return;
    if (editing !== null) {
      const next = items.map((item) =>
        item.id === editing
          ? {
              ...item,
              name: name.trim(),
              schedule: kind === 'interval' ? { type: 'interval' as const, minutes } : { type: 'daily' as const, at },
              action:
                action === 'notify'
                  ? { type: 'notify' as const, text: text.trim() || name.trim() }
                  : action === 'app'
                    ? { type: 'app' as const, appId }
                    : { type: action },
            }
          : item,
      );
      setItems(next);
      await write(next);
      setEditing(null);
      setName('');
      setText('');
      setNotice(t('auto.saved'));
      return;
    }
    const automation: Automation = {
      id: Date.now(),
      name: name.trim(),
      enabled: true,
      schedule: kind === 'interval' ? { type: 'interval', minutes } : { type: 'daily', at },
      action:
        action === 'notify'
          ? { type: 'notify', text: text.trim() || name.trim() }
          : action === 'app'
            ? { type: 'app', appId }
            : { type: action },
      lastRun: 0,
    };
    const next = [...items, automation];
    setItems(next);
    await write(next);
    setName('');
    setText('');
    setNotice(t('auto.added'));
  };

  const toggle = async (id: number): Promise<void> => {
    const next = items.map((item) => (item.id === id ? { ...item, enabled: !item.enabled } : item));
    setItems(next);
    await write(next);
  };

  const startEdit = (automation: Automation): void => {
    setEditing(automation.id);
    setName(automation.name);
    setKind(automation.schedule.type);
    if (automation.schedule.type === 'interval') setMinutes(automation.schedule.minutes);
    else setAt(automation.schedule.at);
    setAction(automation.action.type);
    if (automation.action.type === 'notify') setText(automation.action.text);
    if (automation.action.type === 'app') setAppId(automation.action.appId);
    setNotice('');
  };

  const nextRun = (automation: Automation): number | null => {
    if (!automation.enabled) return null;
    const now = Date.now();
    if (automation.schedule.type === 'interval') {
      return automation.lastRun > 0 ? automation.lastRun + automation.schedule.minutes * 60_000 : now;
    }
    const [hours, minutes] = automation.schedule.at.split(':').map(Number) as [number, number];
    const at = new Date();
    at.setHours(hours, minutes, 0, 0);
    if (at.getTime() <= now) at.setDate(at.getDate() + 1);
    return at.getTime();
  };

  const remove = async (id: number): Promise<void> => {
    const next = items.filter((item) => item.id !== id);
    setItems(next);
    await write(next);
  };

  const scheduleText = (automation: Automation): string =>
    automation.schedule.type === 'interval'
      ? t('auto.everyMinutes').replace('{n}', String(automation.schedule.minutes))
      : t('auto.dailyAt').replace('{time}', automation.schedule.at);

  const actionText = (automation: Automation): string => {
    switch (automation.action.type) {
      case 'notify':
        return `${t('auto.notify')}: ${automation.action.text}`;
      case 'app':
        return `${t('auto.openApp')}: ${automation.action.appId}`;
      case 'backup':
        return t('auto.backup');
      case 'emptyTrash':
        return t('auto.emptyTrash');
      default:
        return t('auto.lock');
    }
  };

  return (
    <div className="auto">
      <header className="auto-head">
        <span className="auto-title">{t('auto.title')}</span>
        <span className="auto-hint">{t('auto.hint')}</span>
      </header>

      <div className="auto-form">
        <input className="auto-input" value={name} placeholder={t('auto.name')} onChange={(event) => setName(event.target.value)} />
        <select className="auto-select" value={kind} onChange={(event) => setKind(event.target.value as 'interval' | 'daily')}>
          <option value="interval">{t('auto.interval')}</option>
          <option value="daily">{t('auto.daily')}</option>
        </select>
        {kind === 'interval' ? (
          <input
            className="auto-number"
            type="number"
            min={1}
            max={1440}
            value={minutes}
            onChange={(event) => setMinutes(Number(event.target.value) || 1)}
          />
        ) : (
          <input className="auto-number" type="time" value={at} onChange={(event) => setAt(event.target.value)} />
        )}
        <select
          className="auto-select"
          value={action}
          onChange={(event) => setAction(event.target.value as typeof action)}
        >
          <option value="notify">{t('auto.notify')}</option>
          <option value="app">{t('auto.openApp')}</option>
          <option value="backup">{t('auto.backup')}</option>
          <option value="emptyTrash">{t('auto.emptyTrash')}</option>
          <option value="lock">{t('auto.lock')}</option>
        </select>
        {action === 'notify' ? (
          <input className="auto-input" value={text} placeholder={t('auto.message')} onChange={(event) => setText(event.target.value)} />
        ) : action === 'app' ? (
          <select className="auto-select" value={appId} onChange={(event) => setAppId(event.target.value)}>
            {apps.map((app) => (
              <option key={app.id} value={app.id}>
                {documentLanguage() === 'en' && app.nameEn ? app.nameEn : app.name}
              </option>
            ))}
          </select>
        ) : null}
        <button type="button" className="auto-button" onClick={() => void add()}>
          {editing === null ? t('auto.add') : t('auto.save')}
        </button>
        {editing !== null ? (
          <button
            type="button"
            className="auto-button"
            onClick={() => {
              setEditing(null);
              setName('');
              setText('');
            }}
          >
            {t('auto.cancel')}
          </button>
        ) : null}
      </div>

      <div className="auto-list">
        {items.length === 0 ? (
          <div className="auto-empty">{t('auto.empty')}</div>
        ) : (
          items.map((automation) => (
            <div key={automation.id} className={`auto-item${automation.enabled ? '' : ' is-off'}`}>
              <div className="auto-info">
                <div className="auto-name">{automation.name}</div>
                <div className="auto-meta">
                  {scheduleText(automation)} · {actionText(automation)}
                  {automation.lastRun > 0 ? ` · ${t('auto.lastRun')} ${new Date(automation.lastRun).toLocaleTimeString()}` : ''}
                  {(() => {
                    const at = nextRun(automation);
                    if (at === null) return '';
                    const label =
                      at <= Date.now()
                        ? t('auto.dueNow')
                        : at - Date.now() < 3_600_000
                          ? `${Math.max(1, Math.round((at - Date.now()) / 60_000))} ${t('auto.minutesShort')}`
                          : new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
                    return ` · ${t('auto.next')} ${label}`;
                  })()}
                </div>
              </div>
              <button type="button" className="auto-toggle" onClick={() => startEdit(automation)}>
                {t('auto.edit')}
              </button>
              <button type="button" className="auto-toggle" onClick={() => void toggle(automation.id)}>
                {automation.enabled ? t('auto.on') : t('auto.off')}
              </button>
              <button type="button" className="auto-remove" onClick={() => void remove(automation.id)}>
                ×
              </button>
            </div>
          ))
        )}
      </div>

      <footer className="auto-foot">{notice || t('auto.footHint')}</footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
