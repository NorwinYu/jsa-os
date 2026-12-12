export type Cell = {
  mine: boolean;
  revealed: boolean;
  flagged: boolean;
  /** Number of adjacent mines (0–8). */
  count: number;
};

export type Board = Cell[][];

const neighbours = (rows: number, columns: number, row: number, column: number): [number, number][] => {
  const result: [number, number][] = [];
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      const r = row + dr;
      const c = column + dc;
      if (r >= 0 && r < rows && c >= 0 && c < columns) result.push([r, c]);
    }
  }
  return result;
};

export const createBoard = (
  rows: number,
  columns: number,
  mines: number,
  random: () => number = Math.random,
): Board => {
  const board: Board = Array.from({ length: rows }, () =>
    Array.from({ length: columns }, () => ({ mine: false, revealed: false, flagged: false, count: 0 })),
  );
  const free: [number, number][] = [];
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < columns; c += 1) free.push([r, c]);
  let placed = 0;
  while (placed < mines && free.length > 0) {
    const index = Math.floor(random() * free.length);
    const [r, c] = free.splice(index, 1)[0] as [number, number];
    const cell = board[r]?.[c];
    if (!cell) continue;
    cell.mine = true;
    placed += 1;
  }
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < columns; c += 1) {
      const cell = board[r]?.[c];
      if (!cell) continue;
      cell.count = neighbours(rows, columns, r, c).filter(([nr, nc]) => board[nr]?.[nc]?.mine).length;
    }
  }
  return board;
};

export const reveal = (board: Board, row: number, column: number): { board: Board; mine: boolean } => {
  const rows = board.length;
  const columns = board[0]?.length ?? 0;
  const copy: Board = board.map((line) => line.map((cell) => ({ ...cell })));
  const cell = copy[row]?.[column];
  if (!cell || cell.revealed || cell.flagged) return { board: copy, mine: false };
  if (cell.mine) {
    cell.revealed = true;
    return { board: copy, mine: true };
  }
  const queue: [number, number][] = [[row, column]];
  while (queue.length > 0) {
    const [r, c] = queue.shift() as [number, number];
    const current = copy[r]?.[c];
    if (!current || current.revealed || current.flagged) continue;
    current.revealed = true;
    if (current.count === 0) {
      for (const [nr, nc] of neighbours(rows, columns, r, c)) {
        const next = copy[nr]?.[nc];
        if (next && !next.revealed && !next.flagged) queue.push([nr, nc]);
      }
    }
  }
  return { board: copy, mine: false };
};

export const toggleFlag = (board: Board, row: number, column: number): Board => {
  const copy = board.map((line) => line.map((cell) => ({ ...cell })));
  const cell = copy[row]?.[column];
  if (cell && !cell.revealed) cell.flagged = !cell.flagged;
  return copy;
};

export const isWin = (board: Board): boolean => board.every((line) => line.every((cell) => cell.mine || cell.revealed));

export const flagCount = (board: Board): number => board.flat().filter((cell) => cell.flagged).length;
