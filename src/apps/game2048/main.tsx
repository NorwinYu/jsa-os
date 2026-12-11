import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import { hasMoves, move, newGame, spawn, type Board, type Direction } from './logic';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);
const BEST_FILE = '/home/.2048-best.json';

const TILE_CLASS: Record<number, string> = {
  2: 't2',
  4: 't4',
  8: 't8',
  16: 't16',
  32: 't32',
  64: 't64',
  128: 't128',
  256: 't256',
  512: 't512',
  1024: 't1024',
  2048: 't2048',
};

function App(): React.ReactElement {
  const [board, setBoard] = useState<Board>(() => newGame());
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [over, setOver] = useState(false);
  const boardRef = useRef(board);
  boardRef.current = board;

  useEffect(() => {
    void (async () => {
      try {
        const parsed = JSON.parse(await sys.fs.readText(BEST_FILE)) as { best?: number };
        if (typeof parsed.best === 'number') setBest(parsed.best);
      } catch {
        // No saved score yet.
      }
    })();
  }, []);

  const restart = useCallback((): void => {
    setBoard(newGame());
    setScore(0);
    setOver(false);
  }, []);

  const step = useCallback(
    (direction: Direction): void => {
      const result = move(boardRef.current, direction);
      if (!result.moved) return;
      const next = spawn(result.board);
      setBoard(next);
      setScore((previous) => {
        const value = previous + result.gained;
        setBest((currentBest) => {
          if (value <= currentBest) return currentBest;
          void sys.fs.writeText(BEST_FILE, JSON.stringify({ best: value })).catch(() => undefined);
          return value;
        });
        return value;
      });
      if (!hasMoves(next)) setOver(true);
    },
    [],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const map: Record<string, Direction> = {
        ArrowLeft: 'left',
        ArrowRight: 'right',
        ArrowUp: 'up',
        ArrowDown: 'down',
        a: 'left',
        d: 'right',
        w: 'up',
        s: 'down',
      };
      const direction = map[event.key];
      if (!direction) return;
      event.preventDefault();
      step(direction);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step]);

  return (
    <div className="g2048">
      <header className="g2048-head">
        <span className="g2048-title">2048</span>
        <div className="g2048-score">
          <span>{t('g.score')}</span>
          <strong>{score}</strong>
        </div>
        <div className="g2048-score">
          <span>{t('g.best')}</span>
          <strong>{best}</strong>
        </div>
        <button type="button" className="g2048-new" onClick={restart}>
          {t('g.new')}
        </button>
      </header>

      <div className="g2048-board">
        {board.flatMap((row, rowIndex) =>
          row.map((value, columnIndex) => (
            <div
              key={`${rowIndex}-${columnIndex}`}
              className={`g2048-tile ${value === 0 ? 'empty' : (TILE_CLASS[value] ?? 't2048')}`}
            >
              {value === 0 ? '' : value}
            </div>
          )),
        )}
        {over ? (
          <div className="g2048-over">
            <div>{t('g.over')}</div>
            <button type="button" onClick={restart}>
              {t('g.again')}
            </button>
          </div>
        ) : null}
      </div>

      <footer className="g2048-hint">{t('g.hint')}</footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
