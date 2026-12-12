import { describe, expect, it } from 'vitest';
import { createBoard, flagCount, isWin, reveal, toggleFlag } from './logic';

const seeded = (values: number[]): (() => number) => {
  let index = 0;
  return () => values[index++ % values.length] ?? 0;
};

describe('createBoard', () => {
  it('places the requested number of mines and counts neighbours', () => {
    // Deterministic positions: (0,0) and (0,1).
    const board = createBoard(3, 3, 2, seeded([0, 0, 0, 0]));
    const mines = board.flat().filter((cell) => cell.mine);
    expect(mines).toHaveLength(2);
    const total = board.flat().reduce((sum, cell) => sum + cell.count, 0);
    // Each mine contributes one neighbour count per adjacent cell.
    expect(total).toBeGreaterThan(0);
  });
});

describe('reveal', () => {
  it('floods open empty areas but stops at numbered cells', () => {
    const board = createBoard(3, 3, 1, seeded([0, 0])); // mine at (0,0)
    const result = reveal(board, 2, 2);
    expect(result.mine).toBe(false);
    // The whole board except the mine should open (all cells are adjacent to it).
    expect(result.board.flat().filter((cell) => cell.revealed)).toHaveLength(8);
  });

  it('reports hitting a mine', () => {
    const board = createBoard(3, 3, 1, seeded([0, 0]));
    expect(reveal(board, 0, 0).mine).toBe(true);
  });
});

describe('flags and win', () => {
  it('toggles flags on hidden cells', () => {
    const board = createBoard(3, 3, 1, seeded([0, 0]));
    const flagged = toggleFlag(board, 2, 2);
    expect(flagCount(flagged)).toBe(1);
    expect(flagCount(toggleFlag(flagged, 2, 2))).toBe(0);
  });

  it('wins when every non-mine cell is revealed', () => {
    let board = createBoard(2, 2, 1, seeded([0, 0]));
    for (let row = 0; row < 2; row += 1) {
      for (let column = 0; column < 2; column += 1) {
        if (!board[row]?.[column]?.mine) board = reveal(board, row, column).board;
      }
    }
    expect(isWin(board)).toBe(true);
  });
});
