import { SysError } from '../shared/errors';

const MAX_BUFFER = 64 * 1024;

/**
 * A minimal terminal device: one output ring buffer plus a resize-aware size.
 * The shell's terminal app owns a TTY and a program spawned for it writes and
 * reads it through the `tty.*` syscalls, the way a real OS wires a process to
 * its controlling terminal.
 */
export class Tty {
  readonly id: number;
  private buffer = '';
  private input = '';
  private cols = 80;
  private rows = 24;
  private closed = false;

  constructor(id: number) {
    this.id = id;
  }

  write(text: string): void {
    if (this.closed) throw new SysError('EBADF', 'tty is closed');
    this.buffer += text;
    if (this.buffer.length > MAX_BUFFER) this.buffer = this.buffer.slice(-MAX_BUFFER);
  }

  /** Terminal writes user keystrokes here; the program drains them. */
  feedInput(text: string): void {
    if (this.closed) throw new SysError('EBADF', 'tty is closed');
    this.input += text;
    if (this.input.length > MAX_BUFFER) this.input = this.input.slice(-MAX_BUFFER);
  }

  readInput(): string {
    if (this.closed) throw new SysError('EBADF', 'tty is closed');
    const text = this.input;
    this.input = '';
    return text;
  }

  read(): string {
    if (this.closed) throw new SysError('EBADF', 'tty is closed');
    const text = this.buffer;
    this.buffer = '';
    return text;
  }

  resize(cols: number, rows: number): void {
    if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1) {
      throw new SysError('EINVAL', 'bad tty size');
    }
    this.cols = cols;
    this.rows = rows;
  }

  size(): { cols: number; rows: number } {
    return { cols: this.cols, rows: this.rows };
  }

  pending(): number {
    return this.buffer.length;
  }

  close(): void {
    this.closed = true;
    this.buffer = '';
    this.input = '';
  }

  get isClosed(): boolean {
    return this.closed;
  }
}

export class TtyTable {
  private readonly ttys = new Map<number, Tty>();
  private nextId = 1;

  alloc(): Tty {
    const tty = new Tty(this.nextId++);
    this.ttys.set(tty.id, tty);
    return tty;
  }

  get(id: number): Tty {
    const tty = this.ttys.get(id);
    if (!tty) throw new SysError('EBADF', 'no such tty');
    return tty;
  }

  free(id: number): void {
    const tty = this.ttys.get(id);
    if (!tty) return;
    tty.close();
    this.ttys.delete(id);
  }

  freeOwnedBy(ownerPid: number): void {
    for (const [id, tty] of this.ttys) {
      if (id === ownerPid || (tty as Tty & { owner?: number }).owner === ownerPid) {
        tty.close();
        this.ttys.delete(id);
      }
    }
  }
}
