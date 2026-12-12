import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { documentLanguage, tr } from '../../shared/i18n';
import { createBoard, flagCount, isWin, reveal, toggleFlag, type Board } from './logic';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

const ROWS = 10;
const COLUMNS = 10;
const MINES = 12;

function App(): React.ReactElement {
  const [board, setBoard] = useState<Board>(() => createBoard(ROWS, COLUMNS, MINES));
  const [state, setState] = useState<'playing' | 'lost' | 'won'>('playing');
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (state !== 'playing') return;
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [state]);

  const restart = useCallback((): void => {
    setBoard(createBoard(ROWS, COLUMNS, MINES));
    setState('playing');
    setSeconds(0);
  }, []);

  const open = (row: number, column: number): void => {
    if (state !== 'playing') return;
    const result = reveal(board, row, column);
    if (result.mine) {
      setBoard(result.board);
      setState('lost');
      return;
    }
    setBoard(result.board);
    if (isWin(result.board)) setState('won');
  };

  const flag = (row: number, column: number): void => {
    if (state !== 'playing') return;
    setBoard((current) => toggleFlag(current, row, column));
  };

  const remaining = MINES - flagCount(board);

  return (
    <div className="ms">
      <header className="ms-head">
        <span className={`ms-status ms-${state}`}>
          {state === 'playing' ? '🙂' : state === 'won' ? '😎' : '💥'}
        </span>
        <span className="ms-count">💣 {remaining}</span>
        <span className="ms-timer">⏱ {seconds}s</span>
        <button type="button" className="ms-new" onClick={restart}>
          {t('ms.new')}
        </button>
      </header>

      <div className="ms-board" onContextMenu={(event) => event.preventDefault()}>
        {board.flatMap((line, row) =>
          line.map((cell, column) => (
            <button
              type="button"
              key={`${row}-${column}`}
              className={`ms-cell${cell.revealed ? ' is-open' : ''}${cell.flagged ? ' is-flag' : ''}${
                cell.revealed && cell.mine ? ' is-mine' : ''
              }`}
              onClick={() => open(row, column)}
              onContextMenu={(event) => {
                event.preventDefault();
                flag(row, column);
              }}
            >
              {cell.flagged ? '🚩' : cell.revealed ? (cell.mine ? '💥' : cell.count > 0 ? cell.count : '') : ''}
            </button>
          )),
        )}
      </div>

      <footer className="ms-foot">
        {state === 'playing' ? t('ms.hint') : state === 'won' ? t('ms.won') : t('ms.lost')}
      </footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
