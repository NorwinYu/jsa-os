export interface DisplaySnapshot {
  cols: number;
  rows: number;
  cursor: { row: number; col: number };
  cells: string[];
}

/** Bytes charged to a process per cell (char + attribute slots). */
export const CELL_BYTES = 4;

/**
 * A character framebuffer owned by the kernel. Console programs write text to
 * their TTY; the kernel emulates the VT sequences and keeps the cell grid, and
 * the terminal renders `snapshot()` instead of its own copy of the screen.
 */
export class DisplayBuffer {
  cols: number;
  rows: number;
  private cells: string[];
  private row = 0;
  private col = 0;

  constructor(cols = 80, rows = 24) {
    this.cols = Math.max(1, cols);
    this.rows = Math.max(1, rows);
    this.cells = new Array<string>(this.cols * this.rows).fill(' ');
  }

  reset(cols: number, rows: number): void {
    this.cols = Math.max(1, cols);
    this.rows = Math.max(1, rows);
    this.cells = new Array<string>(this.cols * this.rows).fill(' ');
    this.row = 0;
    this.col = 0;
  }

  clear(): void {
    this.cells.fill(' ');
    this.row = 0;
    this.col = 0;
  }

  write(text: string): void {
    let index = 0;
    while (index < text.length) {
      const char = text[index] as string;
      if (char === '\u001b') {
        index = this.escape(text, index);
        continue;
      }
      if (char === '\n') {
        this.row += 1;
        this.col = 0;
        this.scrollIfNeeded();
      } else if (char === '\r') {
        this.col = 0;
      } else if (char === '\b') {
        this.col = Math.max(0, this.col - 1);
      } else if (char === '\t') {
        this.col = Math.min(this.cols - 1, (Math.floor(this.col / 8) + 1) * 8);
      } else if (char >= ' ') {
        this.put(char);
      }
      index += 1;
    }
  }

  private put(char: string): void {
    if (this.col >= this.cols) {
      this.col = 0;
      this.row += 1;
      this.scrollIfNeeded();
    }
    this.cells[this.row * this.cols + this.col] = char;
    this.col += 1;
  }

  private scrollIfNeeded(): void {
    while (this.row >= this.rows) {
      this.cells.copyWithin(0, this.cols, this.cols * this.rows);
      this.cells.fill(' ', this.cols * (this.rows - 1));
      this.row -= 1;
    }
  }

  /** Parse one CSI/ESC sequence; returns the index just past it. */
  private escape(text: string, start: number): number {
    let index = start + 1;
    if (text[index] === '[') {
      index += 1;
      let params = '';
      while (index < text.length) {
        const char = text[index] as string;
        if (char >= '\u0040' && char <= '\u007e') {
          this.applyCsi(params, char);
          return index + 1;
        }
        params += char;
        index += 1;
      }
      return index;
    }
    return index + 1;
  }

  private applyCsi(params: string, final: string): void {
    const numbers = params.split(';').map((part) => Number(part) || 0);
    if (final === 'J') {
      const mode = numbers[0] ?? 0;
      if (mode === 2 || mode === 3) this.clear();
      return;
    }
    if (final === 'K') {
      for (let col = this.col; col < this.cols; col += 1) this.cells[this.row * this.cols + col] = ' ';
      return;
    }
    if (final === 'H' || final === 'f') {
      const row = Math.max(0, (numbers[0] ?? 1) - 1);
      const col = Math.max(0, (numbers[1] ?? 1) - 1);
      this.row = Math.min(this.rows - 1, row);
      this.col = Math.min(this.cols - 1, col);
    }
  }

  snapshot(): DisplaySnapshot {
    const cells: string[] = [];
    for (let row = 0; row < this.rows; row += 1) {
      cells.push(this.cells.slice(row * this.cols, (row + 1) * this.cols).join(''));
    }
    return { cols: this.cols, rows: this.rows, cursor: { row: this.row, col: this.col }, cells };
  }

  get bytes(): number {
    return this.cols * this.rows * CELL_BYTES;
  }
}
