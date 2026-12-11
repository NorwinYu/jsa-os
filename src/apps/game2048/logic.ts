export type Board = number[][];
export type Direction = 'left' | 'right' | 'up' | 'down';

export const SIZE = 4;

export const emptyBoard = (): Board => Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => 0));

export const cloneBoard = (board: Board): Board => board.map((row) => [...row]);

/** Slide and merge one line to the left; returns the new line and the score gained. */
export const mergeLine = (line: number[]): { line: number[]; gained: number } => {
  const values = line.filter((value) => value !== 0);
  const result: number[] = [];
  let gained = 0;
  for (let index = 0; index < values.length; index += 1) {
    const current = values[index] ?? 0;
    if (current === values[index + 1]) {
      const merged = current * 2;
      result.push(merged);
      gained += merged;
      index += 1;
    } else {
      result.push(current);
    }
  }
  while (result.length < SIZE) result.push(0);
  return { line: result, gained };
};

const transpose = (board: Board): Board => board[0]?.map((_, column) => board.map((row) => row[column] ?? 0)) ?? [];

export const move = (board: Board, direction: Direction): { board: Board; gained: number; moved: boolean } => {
  const source = direction === 'up' || direction === 'down' ? transpose(board) : cloneBoard(board);
  let gained = 0;
  let moved = false;
  const next = source.map((row) => {
    const reversed = direction === 'right' || direction === 'down';
    const input = reversed ? [...row].reverse() : row;
    const merged = mergeLine(input);
    gained += merged.gained;
    const output = reversed ? merged.line.reverse() : merged.line;
    if (output.some((value, index) => value !== row[index])) moved = true;
    return output;
  });
  return { board: direction === 'up' || direction === 'down' ? transpose(next) : next, gained, moved };
};

export const spawn = (board: Board, random: () => number = Math.random): Board => {
  const empty: [number, number][] = [];
  for (let row = 0; row < SIZE; row += 1) {
    for (let column = 0; column < SIZE; column += 1) {
      if (board[row]?.[column] === 0) empty.push([row, column]);
    }
  }
  if (empty.length === 0) return board;
  const [row, column] = empty[Math.floor(random() * empty.length)] ?? empty[0] ?? [0, 0];
  const next = cloneBoard(board);
  next[row]![column] = random() < 0.9 ? 2 : 4;
  return next;
};

export const hasMoves = (board: Board): boolean => {
  for (let row = 0; row < SIZE; row += 1) {
    for (let column = 0; column < SIZE; column += 1) {
      const value = board[row]?.[column] ?? 0;
      if (value === 0) return true;
      if (board[row]?.[column + 1] === value || board[row + 1]?.[column] === value) return true;
    }
  }
  return false;
};

export const newGame = (random: () => number = Math.random): Board => spawn(spawn(emptyBoard(), random), random);
