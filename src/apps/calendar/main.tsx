import { useEffect, useRef, useState } from 'react';
import { documentLanguage, tr } from '../../shared/i18n';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import './style.css';

const locale = (): string => (documentLanguage() === 'en' ? 'en-US' : 'zh-CN');
const t = (key: string): string => tr(documentLanguage(), key);
const WEEKDAYS = Array.from({ length: 7 }, (_, index) =>
  new Intl.DateTimeFormat(locale(), { weekday: 'short' }).format(new Date(2024, 0, 7 + index)),
);
const MONTHS = Array.from({ length: 12 }, (_, index) =>
  new Intl.DateTimeFormat(locale(), { month: 'long' }).format(new Date(2024, index, 1)),
);

const EVENTS_FILE = '/home/日程.json';

const dateKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const sameDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

function App() {
  const now = new Date();
  const [view, setView] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const [selected, setSelected] = useState(() => new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  const [events, setEvents] = useState<Record<string, string[]>>({});
  const [reminders, setReminders] = useState<{ text: string; at: number }[]>([]);
  const [draft, setDraft] = useState('');
  const [time, setTime] = useState('');
  const [remind, setRemind] = useState(true);
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [weekDrop, setWeekDrop] = useState<string | null>(null);
  const [editingEvent, setEditingEvent] = useState<{ key: string; index: number; time: string; text: string } | null>(null);
  const [calQuery, setCalQuery] = useState('');
  const weekDrag = useRef<{ from: string; index: number; text: string } | null>(null);

  const first = new Date(view.getFullYear(), view.getMonth(), 1);
  const gridStart = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
  const days = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index);
    return {
      date,
      other: date.getMonth() !== view.getMonth(),
      today: sameDay(date, now),
      selected: sameDay(date, selected),
    };
  });

  useEffect(() => {
    void (async () => {
      try {
        const raw = await sys.fs.readText('/home/.reminders.json');
        const parsed = JSON.parse(raw) as { text: string; at: number }[];
        if (Array.isArray(parsed)) setReminders(parsed);
      } catch {
        setReminders([]);
      }
    })();
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const text = await sys.fs.readText(EVENTS_FILE);
        const parsed = JSON.parse(text) as unknown;
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          const clean: Record<string, string[]> = {};
          for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
            if (Array.isArray(value)) clean[key] = value.filter((item): item is string => typeof item === 'string');
          }
          setEvents(clean);
        }
      } catch {
        // No schedule file yet.
      }
    })();
  }, []);

  const persist = (next: Record<string, string[]>): void => {
    setEvents(next);
    void sys.fs.writeText(EVENTS_FILE, JSON.stringify(next, null, 2)).catch(() => {});
  };

  const addEvent = async (): Promise<void> => {
    const text = draft.trim();
    if (text === '') return;
    const key = dateKey(selected);
    const label = time === '' ? text : `${time} ${text}`;
    const next = [...(events[key] ?? []), label].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    persist({ ...events, [key]: next });
    setDraft('');
    if (remind && time !== '') {
      const at = new Date(`${key}T${time}:00`).getTime();
      if (Number.isFinite(at) && at > Date.now()) {
        try {
          const raw = JSON.parse(await sys.fs.readText('/home/.reminders.json')) as { id: number; text: string; at: number; done: boolean }[];
          const list = Array.isArray(raw) ? raw : [];
          list.push({ id: Date.now(), text: `${key} ${label}`, at, done: false });
          await sys.fs.writeText('/home/.reminders.json', JSON.stringify(list, null, 2));
          setReminders(
            list
              .filter((item) => typeof item.at === 'number' && typeof item.text === 'string')
              .map((item) => ({ text: item.text, at: item.at })),
          );
        } catch {
          const list = [{ id: Date.now(), text: `${key} ${label}`, at, done: false }];
          await sys.fs.writeText('/home/.reminders.json', JSON.stringify(list, null, 2)).catch(() => undefined);
          setReminders([{ text: list[0]!.text, at }]);
        }
      }
    }
  };

  const removeReminder = (reminder: { text: string; at: number }): void => {
    void (async () => {
      setReminders((previous) => previous.filter((item) => !(item.at === reminder.at && item.text === reminder.text)));
      try {
        const raw = JSON.parse(await sys.fs.readText('/home/.reminders.json')) as {
          text?: string;
          at?: number;
          [key: string]: unknown;
        }[];
        const list = Array.isArray(raw) ? raw : [];
        const next = list.filter((item) => !(item.at === reminder.at && item.text === reminder.text));
        await sys.fs.writeText('/home/.reminders.json', JSON.stringify(next, null, 2));
        setNotice(t('cal.removed'));
      } catch {
        setNotice(t('cal.removeFailed'));
      }
    })();
  };

  const saveEvent = (): void => {
    if (!editingEvent) return;
    const text = editingEvent.text.trim();
    if (text === '') return;
    const next = { ...events };
    const list = [...(next[editingEvent.key] ?? [])];
    list[editingEvent.index] = `${editingEvent.time} ${text}`;
    next[editingEvent.key] = list.sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    persist(next);
    setEditingEvent(null);
  };

  const removeEvent = (index: number): void => {
    const key = dateKey(selected);
    const list = [...(events[key] ?? [])];
    list.splice(index, 1);
    const next = { ...events };
    if (list.length === 0) delete next[key];
    else next[key] = list;
    persist(next);
  };

  const exportSchedule = async (): Promise<void> => {
    const keys = Object.keys(events).sort();
    if (keys.length === 0) {
      setNotice(t('cal.nothingToExport'));
      return;
    }
    const pad = (value: number): string => String(value).padStart(2, '0');
    const icsDate = (key: string): string => key.replace(/-/g, '');
    const nextDay = (key: string): string => {
      const date = new Date(`${key}T00:00:00`);
      date.setDate(date.getDate() + 1);
      return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
    };
    const escape = (value: string): string =>
      value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const now = new Date();
    const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;

    const lines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//JS Anything//Calendar//CN',
      'CALSCALE:GREGORIAN',
    ];
    for (const key of keys) {
      (events[key] ?? []).forEach((text, index) => {
        lines.push(
          'BEGIN:VEVENT',
          `UID:${key}-${index}@js-anything`,
          `DTSTAMP:${stamp}`,
          `DTSTART;VALUE=DATE:${icsDate(key)}`,
          `DTEND;VALUE=DATE:${nextDay(key)}`,
          `SUMMARY:${escape(text)}`,
          'END:VEVENT',
        );
      });
    }
    lines.push('END:VCALENDAR');

    try {
      const chosen = await sys.dialog.saveFile({
        defaultName: t('cal.scheduleFile'),
        extensions: ['.ics'],
        startDir: '/home/文档',
      });
      if (!chosen) return;
      await sys.fs.writeText(chosen, `${lines.join('\r\n')}\r\n`);
      setNotice(`${t('cal.exported')} ${chosen}`);
    } catch {
      setNotice(t('cal.exportFailed'));
    }
  };

  const exportCsv = async (): Promise<void> => {
    const rows: { date: string; time: string; text: string; kind: string }[] = [];
    for (const [key, list] of Object.entries(events)) {
      for (const item of list) {
        const match = /^(\d{1,2}:\d{2})\s+(.*)$/.exec(item);
        rows.push({ date: key, time: match ? match[1]! : '', text: match ? match[2]! : item, kind: t('cal.eventKind') });
      }
    }
    for (const reminder of reminders) {
      const at = new Date(reminder.at);
      const key = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
      const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
      rows.push({ date: key, time, text: reminder.text, kind: t('cal.reminderKind') });
    }
    if (rows.length === 0) {
      setNotice(t('cal.nothingToExport'));
      return;
    }
    rows.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    const cell = (value: string): string => {
      const guarded = /^[=+\-@]/.test(value) ? `'${value}` : value;
      return `"${guarded.replace(/"/g, '""')}"`;
    };
    const lines = [
      [t('cal.csvDate'), t('cal.csvTime'), t('cal.csvTitle'), t('cal.csvKind')].map(cell).join(','),
      ...rows.map((row) => [row.date, row.time, row.text, row.kind].map(cell).join(',')),
    ];
    try {
      const chosen = await sys.dialog.saveFile({
        defaultName: t('cal.csvFile'),
        extensions: ['.csv'],
        startDir: '/home/文档',
      });
      if (!chosen) return;
      await sys.fs.writeText(chosen, `\ufeff${lines.join('\r\n')}\r\n`);
      setNotice(`${t('cal.exported')} ${chosen}`);
    } catch {
      setNotice(t('cal.exportFailed'));
    }
  };

  const shiftMonth = (delta: number): void => {
    setView(new Date(view.getFullYear(), view.getMonth() + delta, 1));
  };

  const shiftWeek = (delta: number): void => {
    const next = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() + delta * 7);
    setSelected(next);
    setView(new Date(next.getFullYear(), next.getMonth(), 1));
  };

  const goToday = (): void => {
    const today = new Date();
    setView(new Date(today.getFullYear(), today.getMonth(), 1));
    setSelected(today);
  };

  const moveWeekEvent = (targetKey: string, moved: { from: string; index: number; text: string }): void => {
    if (moved.from === targetKey) return;
    const source = [...(events[moved.from] ?? [])];
    const [item] = source.splice(moved.index, 1);
    if (item === undefined) return;
    const next: Record<string, string[]> = {
      ...events,
      [moved.from]: source,
      [targetKey]: [...(events[targetKey] ?? []), item].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN')),
    };
    if ((next[moved.from] ?? []).length === 0) delete next[moved.from];
    persist(next);
    const [year, month, day] = targetKey.split('-').map(Number);
    if (year && month && day) setSelected(new Date(year, month - 1, day));
  };

  useEffect(() => {
    const columnAt = (x: number, y: number): string | null => {
      const element = document.elementFromPoint(x, y) as HTMLElement | null;
      return element?.closest<HTMLElement>('.cal-week-col')?.dataset.date ?? null;
    };
    const onMove = (event: PointerEvent): void => {
      if (!weekDrag.current) return;
      setWeekDrop(columnAt(event.clientX, event.clientY));
    };
    const onUp = (event: PointerEvent): void => {
      const moved = weekDrag.current;
      weekDrag.current = null;
      setWeekDrop(null);
      if (!moved) return;
      const target = columnAt(event.clientX, event.clientY);
      if (target) moveWeekEvent(target, moved);
    };
    const onCancel = (): void => {
      weekDrag.current = null;
      setWeekDrop(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

  const weekStart = new Date(
    selected.getFullYear(),
    selected.getMonth(),
    selected.getDate() - selected.getDay(),
  );
  const weekDays = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + index);
    return {
      date,
      today: sameDay(date, now),
      selected: sameDay(date, selected),
      events: events[dateKey(date)] ?? [],
    };
  });
  const weekEnd = weekDays[6]?.date ?? selected;

  const label =
    mode === 'month'
      ? new Intl.DateTimeFormat(locale(), { year: 'numeric', month: 'long' }).format(view)
      : `${new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric' }).format(weekStart)} – ${new Intl.DateTimeFormat(
          locale(),
          { month: 'short', day: 'numeric' },
        ).format(weekEnd)}`;
  const selectedLabel = new Intl.DateTimeFormat(locale(), { dateStyle: 'full' }).format(selected);

  return (
    <div className="cal">
      <div className="cal-header">
        <button
          type="button"
          className="cal-nav"
          onClick={() => (mode === 'month' ? shiftMonth(-1) : shiftWeek(-1))}
          aria-label={mode === 'month' ? t('cal.prevMonth') : t('cal.prevWeek')}
        >
          ‹
        </button>
        <span className="cal-month">{label}</span>
        <button
          type="button"
          className="cal-nav"
          onClick={() => (mode === 'month' ? shiftMonth(1) : shiftWeek(1))}
          aria-label={mode === 'month' ? t('cal.nextMonth') : t('cal.nextWeek')}
        >
          ›
        </button>
        <span className="cal-mode">
          <button
            type="button"
            className={`cal-mode-button${mode === 'month' ? ' is-active' : ''}`}
            onClick={() => setMode('month')}
          >
            {t('cal.monthView')}
          </button>
          <button
            type="button"
            className={`cal-mode-button${mode === 'week' ? ' is-active' : ''}`}
            onClick={() => setMode('week')}
          >
            {t('cal.weekView')}
          </button>
        </span>
        <button type="button" className="cal-today" onClick={goToday}>
          {t('cal.today')}
        </button>
        <button type="button" className="cal-today cal-export" onClick={() => void exportSchedule()}>
          {t('cal.export')}
        </button>
        <button
          type="button"
          className="cal-today cal-export"
          onClick={() => void exportCsv()}
          title={t('cal.exportCsv')}
        >
          CSV
        </button>
      </div>

      {mode === 'month' ? (
        <div className="cal-weekdays">
          {WEEKDAYS.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
      ) : null}

      {mode === 'week' ? (
        <div className="cal-week">
          {weekDays.map(({ date, today, selected: isSelected, events: dayEvents }) => (
            <div
              key={date.toISOString()}
              className={`cal-week-col${today ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}${weekDrop === dateKey(date) ? ' is-drop' : ''}`}
              data-date={dateKey(date)}
            >
              <button type="button" className="cal-week-head" onClick={() => setSelected(date)}>
                <span className="cal-week-name">{WEEKDAYS[date.getDay()]}</span>
                <span className={`cal-week-date${today ? ' is-today' : ''}`}>{date.getDate()}</span>
                {today ? <span className="cal-week-today">{t('cal.todayShort')}</span> : null}
              </button>
              <div className="cal-week-events">
                {dayEvents.map((text, index) => (
                  <button
                    key={`${text}-${index}`}
                    type="button"
                    className="cal-week-chip"
                    onClick={() => setSelected(date)}
                    title={text}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      weekDrag.current = { from: dateKey(date), index, text };
                      setWeekDrop(dateKey(date));
                    }}

                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
      <div className="cal-grid">
        {days.map(({ date, other, today, selected: isSelected }) => {
          const key = dateKey(date);
          const count =
            (events[key] ?? []).length + reminders.filter((reminder) => dateKey(new Date(reminder.at)) === key).length;
          return (
            <button
              key={date.toISOString()}
              type="button"
              className={`cal-day${other ? ' is-other' : ''}${today ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}${count >= 4 ? ' is-busy' : ''}`}
              onClick={() => setSelected(date)}
              title={count > 0 ? `${count} ${t('cal.items')}` : undefined}
            >
              {date.getDate()}
              {count > 0 ? (
                <span className="cal-dots">
                  {Array.from({ length: Math.min(count, 3) }, (_, index) => (
                    <span key={index} className="cal-dot" />
                  ))}
                  {count > 3 ? <span className="cal-more">+{count - 3}</span> : null}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      )}

      <div className="cal-filter-row">
        <input
          className="cal-search"
          value={calQuery}
          placeholder={t('cal.search')}
          spellCheck={false}
          onChange={(event) => setCalQuery(event.target.value)}
        />
        {calQuery.trim() !== '' ? (
          <button type="button" className="cal-search-clear" onClick={() => setCalQuery('')}>
            ×
          </button>
        ) : null}
      </div>

      <div className="cal-footer">
        {calQuery.trim() === ''
          ? selectedLabel
          : `${t('cal.searchResults').replace('{n}', String(
              Object.values(events).flat().filter((text) => text.toLowerCase().includes(calQuery.trim().toLowerCase())).length +
                reminders.filter((reminder) => reminder.text.toLowerCase().includes(calQuery.trim().toLowerCase())).length,
            ))}`}
      </div>

      {notice ? <div className="cal-notice">{notice}</div> : null}

      {calQuery.trim() !== '' ? (
        <div className="cal-events cal-search-results">
          {(() => {
            const needle = calQuery.trim().toLowerCase();
            const rows: { key: string; label: string; text: string }[] = [];
            for (const [key, list] of Object.entries(events)) {
              for (const text of list) {
                if (text.toLowerCase().includes(needle)) rows.push({ key, label: key, text });
              }
            }
            for (const reminder of reminders) {
              if (!reminder.text.toLowerCase().includes(needle)) continue;
              const at = new Date(reminder.at);
              rows.push({
                key: dateKey(at),
                label: `${dateKey(at)} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`,
                text: reminder.text,
              });
            }
            rows.sort((a, b) => a.label.localeCompare(b.label));
            if (rows.length === 0) return <div className="cal-events-empty">{t('cal.noMatches')}</div>;
            return rows.map((row, index) => (
              <button
                key={`${row.label}-${index}`}
                type="button"
                className="cal-search-row"
                onClick={() => {
                  const [year, month, day] = row.key.split('-').map(Number);
                  if (year && month && day) setSelected(new Date(year, month - 1, day));
                  setCalQuery('');
                }}
              >
                <span className="cal-search-date">{row.label}</span>
                <span className="cal-search-text">{row.text}</span>
              </button>
            ));
          })()}
        </div>
      ) : (
      <div className="cal-events">
        {reminders
          .filter((reminder) => dateKey(new Date(reminder.at)) === dateKey(selected))
          .map((reminder, index) => (
            <div key={`reminder-${index}`} className="cal-event is-reminder">
              <span className="cal-event-text">
                ⏰ {new Date(reminder.at).toLocaleTimeString(documentLanguage() === 'en' ? 'en-US' : 'zh-CN', {
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                })}{' '}
                {reminder.text}
              </span>
              <button
                type="button"
                className="cal-event-remove"
                onClick={() => removeReminder(reminder)}
                aria-label={t('cal.remove')}
              >
                ×
              </button>
            </div>
          ))}
        {(events[dateKey(selected)] ?? []).length === 0 &&
        reminders.filter((reminder) => dateKey(new Date(reminder.at)) === dateKey(selected)).length === 0 ? (
          <div className="cal-events-empty">{t('cal.noEvents')}</div>
        ) : (
          <div className="cal-events-list">
            {(events[dateKey(selected)] ?? []).map((text, index) => {
              const parsed = /^(\d{1,2}:\d{2})\s+(.*)$/.exec(text);
              const editing =
                editingEvent !== null && editingEvent.key === dateKey(selected) && editingEvent.index === index;
              if (editing) {
                return (
                  <div key={`edit-${index}`} className="cal-event is-editing">
                    <input
                      className="cal-time cal-event-time-edit"
                      type="time"
                      value={editingEvent.time}
                      onChange={(event) => setEditingEvent({ ...editingEvent, time: event.target.value })}
                    />
                    <input
                      className="cal-event-input"
                      value={editingEvent.text}
                      autoFocus
                      onChange={(event) => setEditingEvent({ ...editingEvent, text: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing) return;
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          saveEvent();
                        } else if (event.key === 'Escape') {
                          event.preventDefault();
                          setEditingEvent(null);
                        }
                      }}
                    />
                    <button type="button" className="cal-event-save" onClick={saveEvent}>
                      {t('cal.save')}
                    </button>
                    <button type="button" className="cal-event-remove" onClick={() => setEditingEvent(null)} aria-label={t('cal.cancel')}>
                      ×
                    </button>
                  </div>
                );
              }
              return (
                <div key={`${text}-${index}`} className="cal-event">
                  <button
                    type="button"
                    className="cal-event-text cal-event-open"
                    title={t('cal.edit')}
                    onClick={() =>
                      setEditingEvent({
                        key: dateKey(selected),
                        index,
                        time: parsed ? parsed[1]! : '09:00',
                        text: parsed ? parsed[2]! : text,
                      })
                    }
                  >
                    {text}
                  </button>
                  <button type="button" className="cal-event-remove" onClick={() => removeEvent(index)} aria-label={t('cal.remove')}>
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      <div className="cal-events">
        <div className="cal-event-add">
          <input
            className="cal-event-input"
            placeholder={t('cal.addPlaceholder')}
            value={draft}
            spellCheck={false}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter') {
                event.preventDefault();
                void addEvent();
              }
            }}
          />
          <input
            className="cal-time"
            type="time"
            value={time}
            aria-label={t('cal.time')}
            onChange={(event) => setTime(event.target.value)}
          />
          <label className="cal-remind" title={t('cal.remindHint')}>
            <input type="checkbox" checked={remind} onChange={(event) => setRemind(event.target.checked)} />
            {t('cal.remind')}
          </label>
          <button type="button" className="cal-event-button" onClick={() => void addEvent()}>
            {t('cal.add')}
          </button>
        </div>
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
