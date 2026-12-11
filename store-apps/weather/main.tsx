import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { documentLanguage, tr } from '../../src/shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);
const cities = [
  { id: 'beijing', zh: '北京', en: 'Beijing' },
  { id: 'shanghai', zh: '上海', en: 'Shanghai' },
  { id: 'guangzhou', zh: '广州', en: 'Guangzhou' },
  { id: 'shenzhen', zh: '深圳', en: 'Shenzhen' },
];
const conditions = ['sun', 'cloud', 'rain', 'snow', 'overcast'] as const;
type Condition = (typeof conditions)[number];
const ICON: Record<Condition, string> = { sun: '☀️', cloud: '⛅', rain: '🌧️', snow: '❄️', overcast: '☁️' };

/** Deterministic per day and city, so the forecast does not change on re-render. */
const hash = (seed: string): number => {
  let value = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    value ^= seed.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }
  return Math.abs(value);
};

interface Day {
  offset: number;
  high: number;
  low: number;
  condition: Condition;
}

const forecastFor = (city: string): Day[] => {
  const today = new Date().toISOString().slice(0, 10);
  return Array.from({ length: 5 }, (_, offset) => {
    const seed = hash(`${city}:${today}:${offset}`);
    const high = 12 + (seed % 18);
    return {
      offset,
      high,
      low: high - 5 - (seed % 5),
      condition: conditions[seed % conditions.length] ?? 'sun',
    };
  });
};

const conditionLabel = (condition: Condition): string => t(`weather.${condition}`);

function App(): React.ReactElement {
  const [city, setCity] = useState(cities[0]!);
  const language = documentLanguage();
  const days = useMemo(() => forecastFor(city.id), [city.id]);
  const today = days[0]!;
  const seed = hash(`${city.id}:${new Date().toISOString().slice(0, 10)}`);

  return (
    <div className="weather">
      <header className="weather-head">
        <span className="weather-title">{t('weather.title')}</span>
        <select
          className="weather-city"
          value={city.id}
          onChange={(event) => setCity(cities.find((item) => item.id === event.target.value) ?? cities[0]!)}
        >
          {cities.map((item) => (
            <option key={item.id} value={item.id}>
              {language === 'en' ? item.en : item.zh}
            </option>
          ))}
        </select>
        <span className="weather-demo">{t('weather.demo')}</span>
      </header>

      <section className="weather-now">
        <div className="weather-icon" aria-hidden="true">
          {ICON[today.condition]}
        </div>
        <div>
          <div className="weather-temp">{today.high}°</div>
          <div className="weather-cond">
            {conditionLabel(today.condition)} · {today.low}° ~ {today.high}°
          </div>
        </div>
        <div className="weather-stats">
          <div>
            {t('weather.humidity')}: {30 + (seed % 50)}%
          </div>
          <div>
            {t('weather.wind')}: {(1 + (seed % 6)).toFixed(0)} m/s
          </div>
        </div>
      </section>

      <section className="weather-forecast">
        <div className="weather-section">{t('weather.forecast')}</div>
        <div className="weather-days">
          {days.map((day) => {
            const date = new Date();
            date.setDate(date.getDate() + day.offset);
            const label =
              day.offset === 0
                ? t('weather.today')
                : date.toLocaleDateString(language === 'en' ? 'en-US' : 'zh-CN', { weekday: 'short' });
            return (
              <div key={day.offset} className="weather-day">
                <div className="weather-day-label">{label}</div>
                <div className="weather-day-icon" aria-hidden="true">
                  {ICON[day.condition]}
                </div>
                <div className="weather-day-temp">{day.high}°</div>
                <div className="weather-day-low">{day.low}°</div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
