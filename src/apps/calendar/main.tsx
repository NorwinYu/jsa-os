import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const MONTHS = ['1 月', '2 月', '3 月', '4 月', '5 月', '6 月', '7 月', '8 月', '9 月', '10 月', '11 月', '12 月'];

const sameDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

function App() {
  const now = new Date();
  const [view, setView] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const [selected, setSelected] = useState(() => new Date(now.getFullYear(), now.getMonth(), now.getDate()));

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

  const shiftMonth = (delta: number): void => {
    setView(new Date(view.getFullYear(), view.getMonth() + delta, 1));
  };

  const goToday = (): void => {
    const today = new Date();
    setView(new Date(today.getFullYear(), today.getMonth(), 1));
    setSelected(today);
  };

  const label = `${view.getFullYear()} 年 ${MONTHS[view.getMonth()]}`;
  const selectedLabel = `${selected.getFullYear()} 年 ${selected.getMonth() + 1} 月 ${selected.getDate()} 日 星期${WEEKDAYS[selected.getDay()]}`;

  return (
    <div className="cal">
      <div className="cal-header">
        <button type="button" className="cal-nav" onClick={() => shiftMonth(-1)} aria-label="上个月">
          ‹
        </button>
        <span className="cal-month">{label}</span>
        <button type="button" className="cal-nav" onClick={() => shiftMonth(1)} aria-label="下个月">
          ›
        </button>
        <button type="button" className="cal-today" onClick={goToday}>
          今天
        </button>
      </div>

      <div className="cal-weekdays">
        {WEEKDAYS.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>

      <div className="cal-grid">
        {days.map(({ date, other, today, selected: isSelected }) => (
          <button
            key={date.toISOString()}
            type="button"
            className={`cal-day${other ? ' is-other' : ''}${today ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
            onClick={() => setSelected(date)}
          >
            {date.getDate()}
          </button>
        ))}
      </div>

      <div className="cal-footer">{selectedLabel}</div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
