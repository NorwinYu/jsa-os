import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

/** Note name to frequency, one octave starting at C4. */
const FREQ: Record<string, number> = {
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0,
};

interface Track {
  id: string;
  titleZh: string;
  titleEn: string;
  tempo: number;
  notes: string[];
}

const TRACKS: Track[] = [
  {
    id: 'ode',
    titleZh: '欢乐颂（片段）',
    titleEn: 'Ode to Joy (excerpt)',
    tempo: 120,
    notes: ['E4', 'E4', 'F4', 'G4', 'G4', 'F4', 'E4', 'D4', 'C4', 'C4', 'D4', 'E4', 'E4', 'D4', 'D4'],
  },
  {
    id: 'twinkle',
    titleZh: '小星星',
    titleEn: 'Twinkle Twinkle',
    tempo: 110,
    notes: ['C4', 'C4', 'G4', 'G4', 'A4', 'A4', 'G4', 'F4', 'F4', 'E4', 'E4', 'D4', 'D4', 'C4'],
  },
  {
    id: 'scale',
    titleZh: '上行音阶',
    titleEn: 'Ascending scale',
    tempo: 140,
    notes: ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F5', 'G5', 'A5'],
  },
];

function App(): React.ReactElement {
  const en = documentLanguage() === 'en';
  const [trackId, setTrackId] = useState(TRACKS[0]!.id);
  const [playing, setPlaying] = useState(false);
  const [trackQuery, setTrackQuery] = useState('');
  const [position, setPosition] = useState(0);
  const positionRef = useRef(0);
  positionRef.current = position;
  const [volume, setVolume] = useState(0.35);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<'off' | 'all' | 'one'>('off');
  const prefsLoaded = useRef(false);

  useEffect(() => {
    void (async () => {
      try {
        const raw = JSON.parse(await sys.fs.readText('/home/.music.json')) as Partial<{
          volume: number;
          shuffle: boolean;
          repeat: 'off' | 'all' | 'one';
          trackId: string;
          position?: number;
        }>;
        if (typeof raw.volume === 'number' && Number.isFinite(raw.volume)) setVolume(Math.min(1, Math.max(0, raw.volume)));
        if (typeof raw.shuffle === 'boolean') setShuffle(raw.shuffle);
        if (raw.repeat === 'off' || raw.repeat === 'all' || raw.repeat === 'one') setRepeat(raw.repeat);
        if (typeof raw.trackId === 'string' && TRACKS.some((track) => track.id === raw.trackId)) setTrackId(raw.trackId);
        if (typeof raw.position === 'number' && Number.isFinite(raw.position)) {
          const active = TRACKS.find((track) => track.id === (typeof raw.trackId === 'string' ? raw.trackId : TRACKS[0]!.id)) ?? TRACKS[0]!;
          setPosition(Math.max(0, Math.min(Math.round(raw.position), active.notes.length - 1)));
        }
      } catch {
        // First run: defaults are fine.
      } finally {
        prefsLoaded.current = true;
      }
    })();
  }, []);

  const persistPrefs = (): void => {
    if (!prefsLoaded.current) return;
    void sys.fs
      .writeText('/home/.music.json', JSON.stringify({ volume, shuffle, repeat, trackId, position: positionRef.current }, null, 2))
      .catch(() => undefined);
  };

  useEffect(() => {
    persistPrefs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume, shuffle, repeat, trackId]);

  useEffect(() => {
    const timer = window.setInterval(() => persistPrefs(), 5000);
    return () => {
      window.clearInterval(timer);
      persistPrefs();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume, shuffle, repeat, trackId]);
  const timerRef = useRef<number | null>(null);

  const track = TRACKS.find((item) => item.id === trackId) ?? TRACKS[0]!;

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      void sys.audio.stop().catch(() => undefined);
    };
  }, []);

  const clearTimer = (): void => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
  };

  const pause = (): void => {
    clearTimer();
    void sys.audio.stop().catch(() => undefined);
    setPlaying(false);
    persistPrefs();
  };

  const stop = (): void => {
    pause();
    setPosition(0);
  };

  const startFrom = (target: Track, from: number, autoNext: boolean): void => {
    clearTimer();
    void sys.audio.stop().catch(() => undefined);
    const beat = 60 / target.tempo;
    const start = Math.max(0, Math.min(from, target.notes.length - 1));
    // Notes are scheduled through the kernel audio device, not WebAudio directly.
    target.notes.slice(start).forEach((note, offset) => {
      void sys.audio
        .tone({
          frequency: FREQ[note] ?? 440,
          durationMs: Math.max(60, beat * 900),
          gain: 0.85,
          type: 'triangle',
          atMs: Math.round(offset * beat * 1000),
        })
        .catch(() => undefined);
    });
    setPlaying(true);
    setPosition(start);
    const total = target.notes.length;
    let step = start;
    timerRef.current = window.setInterval(() => {
      step += 1;
      if (step >= total) {
        if (autoNext && repeat === 'one') {
          startFrom(target, 0, true);
          return;
        }
        const position = TRACKS.findIndex((item) => item.id === target.id);
        const isLast = position === TRACKS.length - 1;
        const randomNext = (): Track => {
          const others = TRACKS.filter((item) => item.id !== target.id);
          return others[Math.floor(Math.random() * others.length)] as Track;
        };
        if (autoNext && shuffle) {
          const nextTrack = randomNext();
          setTrackId(nextTrack.id);
          startFrom(nextTrack, 0, true);
          return;
        }
        if (autoNext && (!isLast || repeat === 'all')) {
          const nextTrack = TRACKS[(position + 1) % TRACKS.length] as Track;
          setTrackId(nextTrack.id);
          startFrom(nextTrack, 0, true);
          return;
        }
        pause();
        setPosition(0);
        return;
      }
      setPosition(step);
    }, beat * 1000);
  };

  const toggle = (): void => {
    if (playing) {
      pause();
      return;
    }
    const from = position >= track.notes.length - 1 ? 0 : position;
    startFrom(track, from, true);
  };

  const stepTrack = (delta: number): void => {
    if (shuffle && delta > 0) {
      const others = TRACKS.filter((item) => item.id !== trackId);
      const next = others[Math.floor(Math.random() * others.length)] as Track;
      setTrackId(next.id);
      if (playing) startFrom(next, 0, true);
      else setPosition(0);
      return;
    }
    const position = TRACKS.findIndex((item) => item.id === trackId);
    const next = TRACKS[(position + delta + TRACKS.length) % TRACKS.length] as Track;
    setTrackId(next.id);
    if (playing) startFrom(next, 0, true);
    else setPosition(0);
  };

  const seek = (beat: number): void => {
    const next = Math.max(0, Math.min(beat, track.notes.length - 1));
    if (playing) startFrom(track, next, true);
    else setPosition(next);
    positionRef.current = next;
    persistPrefs();
  };

  const seconds = position * (60 / track.tempo);
  const mmss = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  const durationOf = (item: Track): string => {
    const total = Math.round(item.notes.length * (60 / item.tempo));
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  };
  const index = TRACKS.findIndex((item) => item.id === track.id);

  return (
    <div className="music">
      <div className="music-head">
        <span className="music-title">{t('music.title')}</span>
        <span className={`music-state${playing ? ' is-playing' : ''}`}>
          {playing ? t('music.playing') : t('music.paused')}
        </span>
      </div>

      <div className={`music-now cover-${index}${playing ? ' is-playing' : ''}`}>
        <div className="music-cover" aria-hidden="true">
          {playing ? (
            <span className="music-eq">
              <span />
              <span />
              <span />
            </span>
          ) : (
            <span>♪</span>
          )}
        </div>
        <div className="music-now-text">
          <div className="music-now-title">{en ? track.titleEn : track.titleZh}</div>
          <div className="music-now-meta">
            {track.tempo} BPM · {durationOf(track)}
          </div>
          <div className="music-progress">
            <div className="music-bar">
              <div className="music-fill" style={{ width: `${(position / Math.max(1, track.notes.length)) * 100}%` }} />
              <input
                className="music-seek"
                type="range"
                min={0}
                max={Math.max(0, track.notes.length - 1)}
                step={1}
                value={position}
                aria-label={t('music.seek')}
                onChange={(event) => seek(Number(event.target.value))}
              />
            </div>
            <span className="music-time">{mmss}</span>
          </div>
        </div>
      </div>

      <div className="music-search-row">
        <input
          className="music-search"
          value={trackQuery}
          placeholder={t('music.search')}
          spellCheck={false}
          onChange={(event) => setTrackQuery(event.target.value)}
        />
      </div>
      <ul className="music-list">
        {TRACKS.filter((item) => {
          const needle = trackQuery.trim().toLowerCase();
          if (needle === '') return true;
          return `${item.titleZh} ${item.titleEn}`.toLowerCase().includes(needle);
        }).map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={`music-track${item.id === track.id ? ' is-active' : ''}`}
              onClick={() => {
                pause();
                setPosition(0);
                positionRef.current = 0;
                setTrackId(item.id);
              }}
            >
              <span className="music-index">{item.id === track.id && playing ? '▶' : TRACKS.indexOf(item) + 1}</span>
              <span className="music-track-name">{en ? item.titleEn : item.titleZh}</span>
              <span className="music-track-time">{durationOf(item)}</span>
            </button>
          </li>
        ))}
        {TRACKS.filter((item) => {
          const needle = trackQuery.trim().toLowerCase();
          if (needle === '') return true;
          return `${item.titleZh} ${item.titleEn}`.toLowerCase().includes(needle);
        }).length === 0 ? (
          <li className="music-no-match">{t('music.noMatch')}</li>
        ) : null}
      </ul>

      <div className="music-controls">
        <button type="button" className="music-button" onClick={() => stepTrack(-1)} title={t('music.prev')}>
          ‹
        </button>
        <button
          type="button"
          className={`music-button is-main${playing ? ' is-playing' : ''}`}
          onClick={toggle}
        >
          {playing ? t('music.pause') : t('music.play')}
        </button>
        <button type="button" className="music-button" onClick={() => stepTrack(1)} title={t('music.next')}>
          ›
        </button>
        <button type="button" className="music-button" onClick={stop} disabled={!playing}>
          {t('music.stop')}
        </button>
        <button
          type="button"
          className={`music-button${shuffle ? ' is-on' : ''}`}
          onClick={() => setShuffle((value) => !value)}
          title={t('music.shuffle')}
          aria-pressed={shuffle}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 4h3l6 8h3" />
            <path d="M2 12h3l6-8h3" />
            <path d="M12 2l2 2-2 2" />
            <path d="M12 10l2 2-2 2" />
          </svg>
        </button>
        <button
          type="button"
          className={`music-button${repeat !== 'off' ? ' is-on' : ''}`}
          onClick={() => setRepeat((mode) => (mode === 'off' ? 'all' : mode === 'all' ? 'one' : 'off'))}
          title={t(`music.repeat.${repeat}`)}
          aria-pressed={repeat !== 'off'}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 8a5 5 0 0 1 8.5-3.5L13 6" />
            <path d="M13 3v3h-3" />
            <path d="M13 8a5 5 0 0 1-8.5 3.5L3 10" />
            <path d="M3 13v-3h3" />
            {repeat === 'one' ? <path d="M8 6.6v2.8" strokeWidth="1.3" /> : null}
          </svg>
        </button>
        <label className="music-volume">
          {t('music.volume')}
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(event) => {
              const next = Number(event.target.value);
              setVolume(next);
              void sys.audio.gain(next).catch(() => undefined);
            }}
          />
        </label>
      </div>

      <div className="music-hint">{t('music.hint')}</div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
