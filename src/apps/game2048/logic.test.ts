import { describe, expect, it } from 'vitest';
import { emptyBoard, hasMoves, mergeLine, move, newGame, spawn } from './logic';

describe('mergeLine', () => {
  it('merges equal neighbours and scores the result', () => {
    expect(mergeLine([2, 2, 0, 0])).toEqual({ line: [4, 0, 0, 0], gained: 4 });
    expect(mergeLine([2, 2, 2, 2])).toEqual({ line: [4, 4, 0, 0], gained: 8 });
  });

  it('merges each tile only once', () => {
    expect(mergeLine([2, 2, 4, 0])).toEqual({ line: [4, 4, 0, 0], gained: 4 });
    expect(mergeLine([4, 4, 8, 8])).toEqual({ line: [8, 16, 0, 0], gained: 24 });
  });
});

describe('move', () => {
  const board = [
    [2, 0, 0, 2],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];

  it('moves left and merges', () => {
    const result = move(board, 'left');
    expect(result.board[0]).toEqual([4, 0, 0, 0]);
    expect(result.gained).toBe(4);
    expect(result.moved).toBe(true);
  });

  it('moves right', () => {
    expect(move(board, 'right').board[0]).toEqual([0, 0, 0, 4]);
  });

  it('reports no movement when nothing changes', () => {
    const still = [
      [2, 4, 8, 16],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    expect(move(still, 'left').moved).toBe(false);
  });
});

describe('spawn and game over', () => {
  it('places a tile in an empty cell', () => {
    const board = spawn(emptyBoard(), () => 0.5);
    const filled = board.flat().filter((value) => value !== 0);
    expect(filled).toHaveLength(1);
    expect([2, 4]).toContain(filled[0]);
  });

  it('starts with two tiles', () => {
    expect(newGame(() => 0.99).flat().filter((value) => value !== 0)).toHaveLength(2);
  });

  it('detects when no moves remain', () => {
    expect(hasMoves([
      [2, 4, 2, 4],
      [4, 2, 4, 2],
      [2, 4, 2, 4],
      [4, 2, 4, 2],
    ])).toBe(false);
    expect(hasMoves(emptyBoard())).toBe(true);
  });
});
