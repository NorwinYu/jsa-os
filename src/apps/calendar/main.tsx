import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import './style.css';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const MONTHS = ['1 月', '2 月', '3 月', '4 月', '5 月', '6 月', '7 月', '8 月', '9 月', '10 月', '11 月', '12 月'];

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
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<'month' | 'week'>('month');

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

  const addEvent = (): void => {
    const text = draft.trim();
    if (text === '') return;
    const key = dateKey(selected);
    persist({ ...events, [key]: [...(events[key] ?? []), text] });
    setDraft('');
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
      setNotice('还没有日程可以导出');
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
        defaultName: '日程.ics',
        extensions: ['.ics'],
        startDir: '/home/文档',
      });
      if (!chosen) return;
      await sys.fs.writeText(chosen, `${lines.join('\r\n')}\r\n`);
      setNotice(`已导出到 ${chosen}`);
    } catch {
      setNotice('导出失败');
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
      ? `${view.getFullYear()} 年 ${MONTHS[view.getMonth()]}`
      : `${weekStart.getMonth() + 1} 月 ${weekStart.getDate()} 日 – ${weekEnd.getMonth() + 1} 月 ${weekEnd.getDate()} 日`;
  const selectedLabel = `${selected.getFullYear()} 年 ${selected.getMonth() + 1} 月 ${selected.getDate()} 日 星期${WEEKDAYS[selected.getDay()]}`;

  return (
    <div className="cal">
      <div className="cal-header">
        <button
          type="button"
          className="cal-nav"
          onClick={() => (mode === 'month' ? shiftMonth(-1) : shiftWeek(-1))}
          aria-label={mode === 'month' ? '上个月' : '上一周'}
        >
          ‹
        </button>
        <span className="cal-month">{label}</span>
        <button
          type="button"
          className="cal-nav"
          onClick={() => (mode === 'month' ? shiftMonth(1) : shiftWeek(1))}
          aria-label={mode === 'month' ? '下个月' : '下一周'}
        >
          ›
        </button>
        <span className="cal-mode">
          <button
            type="button"
            className={`cal-mode-button${mode === 'month' ? ' is-active' : ''}`}
            onClick={() => setMode('month')}
          >
            月
          </button>
          <button
            type="button"
            className={`cal-mode-button${mode === 'week' ? ' is-active' : ''}`}
            onClick={() => setMode('week')}
          >
            周
          </button>
        </span>
        <button type="button" className="cal-today" onClick={goToday}>
          今天
        </button>
        <button type="button" className="cal-today cal-export" onClick={() => void exportSchedule()}>
          导出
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
              className={`cal-week-col${today ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
            >
              <button type="button" className="cal-week-head" onClick={() => setSelected(date)}>
                <span className="cal-week-name">{WEEKDAYS[date.getDay()]}</span>
                <span className="cal-week-date">{date.getDate()}</span>
              </button>
              <div className="cal-week-events">
                {dayEvents.map((text, index) => (
                  <button
                    key={`${text}-${index}`}
                    type="button"
                    className="cal-week-chip"
                    onClick={() => setSelected(date)}
                    title={text}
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
        {days.map(({ date, other, today, selected: isSelected }) => (
          <button
            key={date.toISOString()}
            type="button"
            className={`cal-day${other ? ' is-other' : ''}${today ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
            onClick={() => setSelected(date)}
          >
            {date.getDate()}
            {(events[dateKey(date)] ?? []).length > 0 ? <span className="cal-dot" /> : null}
          </button>
        ))}
      </div>
      )}

      <div className="cal-footer">{selectedLabel}</div>

      {notice ? <div className="cal-notice">{notice}</div> : null}

      <div className="cal-events">
        {(events[dateKey(selected)] ?? []).length === 0 ? (
          <div className="cal-events-empty">这一天没有日程</div>
        ) : (
          <div className="cal-events-list">
            {(events[dateKey(selected)] ?? []).map((text, index) => (
              <div key={`${text}-${index}`} className="cal-event">
                <span className="cal-event-text">{text}</span>
                <button type="button" className="cal-event-remove" onClick={() => removeEvent(index)} aria-label="删除日程">
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="cal-event-add">
          <input
            className="cal-event-input"
            placeholder="添加日程，回车确认"
            value={draft}
            spellCheck={false}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter') {
                event.preventDefault();
                addEvent();
              }
            }}
          />
          <button type="button" className="cal-event-button" onClick={addEvent}>
            添加
          </button>
        </div>
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
