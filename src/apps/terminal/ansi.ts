export interface Cell {
  char: string;
  color?: string;
}

const COLORS: Record<number, string> = {
  30: '#8e8e93',
  31: '#ff453a',
  32: '#30d158',
  33: '#ffd60a',
  34: '#0a84ff',
  35: '#bf5af2',
  36: '#64d2ff',
  37: '#f2f2f7',
  90: '#636366',
  91: '#ff6961',
  92: '#4cd964',
  93: '#ffe066',
  94: '#5ac8fa',
  95: '#da8fff',
  96: '#8be9fd',
  97: '#ffffff',
};

/**
 * A tiny VT screen: enough of the ANSI protocol for console programs to redraw
 * a status area or a prompt in place (SGR colours, CSI H/f, J, K).
 */
export class Screen {
  readonly cols: number;
  readonly rows: number;
  private grid: Cell[][];
  private cursor = { row: 0, col: 0 };
  private saved = { row: 0, col: 0 };
  private color: string | undefined;
  /** Scroll region, 0-based and inclusive. */
  private top = 0;
  private bottom: number;

  constructor(cols = 80, rows = 24) {
    this.cols = cols;
    this.rows = rows;
    this.grid = Array.from({ length: rows }, () => this.blankRow());
    this.bottom = rows - 1;
  }

  private blankRow(): Cell[] {
    return Array.from({ length: this.cols }, () => ({ char: ' ' }));
  }

  resize(cols: number, rows: number): void {
    const next: Cell[][] = Array.from({ length: rows }, () => Array.from({ length: cols }, () => ({ char: ' ' })));
    for (let row = 0; row < Math.min(rows, this.rows); row += 1) {
      for (let col = 0; col < Math.min(cols, this.cols); col += 1) {
        (next[row] as Cell[])[col] = (this.grid[row] as Cell[])[col] as Cell;
      }
    }
    this.grid = next;
    (this as unknown as { cols: number }).cols = cols;
    (this as unknown as { rows: number }).rows = rows;
    this.top = 0;
    this.bottom = rows - 1;
    this.cursor = { row: Math.min(this.cursor.row, rows - 1), col: Math.min(this.cursor.col, cols - 1) };
  }

  clear(): void {
    this.grid = Array.from({ length: this.rows }, () => this.blankRow());
    this.cursor = { row: 0, col: 0 };
  }

  private scrollUp(): void {
    this.grid.splice(this.top, 1);
    this.grid.splice(this.bottom, 0, this.blankRow());
  }

  private newline(): void {
    this.cursor.col = 0;
    this.cursor.row += 1;
    if (this.cursor.row > this.bottom) {
      this.scrollUp();
      this.cursor.row = this.bottom;
    }
  }

  private put(char: string): void {
    if (this.cursor.col >= this.cols) {
      this.cursor.col = 0;
      this.cursor.row += 1;
      if (this.cursor.row > this.bottom) {
        this.scrollUp();
        this.cursor.row = this.bottom;
      }
    }
    const row = this.grid[this.cursor.row] as Cell[];
    const cell = row[this.cursor.col] as Cell;
    cell.char = char;
    cell.color = this.color;
    this.cursor.col += 1;
  }

  private sgr(codes: string): void {
    const value = Number(codes === '' ? '0' : codes);
    if (value === 0 || value === 39) this.color = undefined;
    else if (COLORS[value]) this.color = COLORS[value];
  }

  private csi(kind: string, params: string): void {
    const parts = params.split(';').filter((part) => part !== '');
    const first = Number(parts[0] ?? '1');
    if (kind === 'H' || kind === 'f') {
      const row = Math.max(1, Number(parts[0] ?? '1') || 1) - 1;
      const col = Math.max(1, Number(parts[1] ?? '1') || 1) - 1;
      this.cursor = { row: Math.min(row, this.rows - 1), col: Math.min(col, this.cols - 1) };
      return;
    }
    if (kind === 'r') {
      const top = Math.max(1, Number(parts[0] ?? '1') || 1) - 1;
      const bottom = Math.min(this.rows, Number(parts[1] ?? String(this.rows)) || this.rows) - 1;
      if (top < bottom) {
        this.top = top;
        this.bottom = bottom;
        this.cursor = { row: top, col: 0 };
      }
      return;
    }
    if (kind === 's') {
      this.saved = { ...this.cursor };
      return;
    }
    if (kind === 'u') {
      this.cursor = { ...this.saved };
      return;
    }
    if (kind === 'J') {
      if (first === 2 || parts.length === 0) this.clear();
      return;
    }
    if (kind === 'K') {
      const row = this.grid[this.cursor.row] as Cell[];
      for (let col = this.cursor.col; col < this.cols; col += 1) row[col] = { char: ' ' };
      return;
    }
  }

  write(text: string): void {
    let index = 0;
    while (index < text.length) {
      const char = text[index] as string;
      if (char === '\u001b') {
        const next = text[index + 1];
        if (next === '[') {
          const match = /^([0-9;]*)([A-Za-z@`~])/.exec(text.slice(index + 2));
          if (!match) {
            index = text.length;
            break;
          }
          const params = match[1] ?? '';
          const kind = match[2] as string;
          index += 2 + match[0].length;
          if (kind === 'm') this.sgr(params);
          else this.csi(kind, params);
          continue;
        }
        index += 2;
        continue;
      }
      if (char === '\n') {
        this.newline();
        index += 1;
        continue;
      }
      if (char === '\r') {
        this.cursor.col = 0;
        index += 1;
        continue;
      }
      this.put(char);
      index += 1;
    }
  }

  /** Rows as runs of same-colour text, trailing blanks trimmed. */
  lines(): { text: string; segments: { text: string; color?: string }[] }[] {
    return this.grid.map((row) => {
      let end = row.length;
      while (end > 0 && (row[end - 1] as Cell).char === ' ') end -= 1;
      const trimmed = row.slice(0, end);
      const segments: { text: string; color?: string }[] = [];
      for (const cell of trimmed) {
        const last = segments[segments.length - 1];
        if (last && last.color === cell.color) last.text += cell.char;
        else segments.push({ text: cell.char, color: cell.color });
      }
      return { text: trimmed.map((cell) => cell.char).join(''), segments };
    });
  }

  cursorPosition(): { row: number; col: number } {
    return { ...this.cursor };
  }
}
