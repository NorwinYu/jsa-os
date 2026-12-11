import { useEffect, useState } from 'react';
import type { BusEvent } from '../shared/bus';
import type { Kernel } from '../kernel/kernel';
import type { WindowManager } from './window-manager';

export interface InspectorProps {
  kernel: Kernel;
  wm: WindowManager;
  visible: boolean;
}

function timeOf(t: number): string {
  const date = new Date(performance.timeOrigin + t);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

type SyscallRow = {
  key: string;
  seq: number;
  pid: number;
  time: number;
  call: string;
  args: string;
  status: 'pending' | 'ok' | 'error';
  code?: string;
  ms?: number;
};

function collectSyscalls(history: readonly BusEvent[]): SyscallRow[] {
  const rows: SyscallRow[] = [];
  const byKey = new Map<string, SyscallRow>();

  for (const event of history) {
    const data = event.data as Record<string, unknown> | undefined;
    if (event.type === 'sys.enter') {
      const key = `${event.pid}:${String(data?.['id'])}`;
      const row: SyscallRow = {
        key,
        seq: event.seq,
        pid: event.pid,
        time: event.t,
        call: String(data?.['call'] ?? '?'),
        args: String(data?.['args'] ?? ''),
        status: 'pending',
      };
      byKey.set(key, row);
      rows.push(row);
    } else if (event.type === 'sys.exit') {
      const key = `${event.pid}:${String(data?.['id'])}`;
      const row = byKey.get(key);
      if (!row) continue;
      row.status = data?.['ok'] ? 'ok' : 'error';
      row.ms = Number(data?.['ms'] ?? 0);
      row.code = typeof data?.['code'] === 'string' ? data['code'] : undefined;
    }
  }

  return rows.slice(-200);
}

export function Inspector({ kernel, wm, visible }: InspectorProps) {
  const [, redraw] = useState(0);

  useEffect(() => {
    if (!visible) return;
    let raf = 0;
    let last = 0;
    const loop = (time: number): void => {
      if (time - last > 120) {
        last = time;
        redraw((n) => n + 1);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [visible]);

  const history = kernel.bus.history();
  const now = performance.now();
  const procs = kernel.procs.list();
  const windows = wm.getState().windows;

  const irq = (type: BusEvent['type'], windowMs: number): number =>
    history.filter((event) => event.type === type && now - event.t < windowMs).length;

  const rows = collectSyscalls(history);
  const counts = kernel.bus.counts();

  return (
    <div className="inspector">
      <section className="insp-section">
        <h3 className="insp-title">中断</h3>
        <div className="insp-irq">
          {[
            { label: '键盘', type: 'irq.key' as const },
            { label: '指针', type: 'irq.pointer' as const },
            { label: '时钟', type: 'irq.clock' as const },
          ].map(({ label, type }) => {
            const lit = irq(type, 150) > 0;
            return (
              <div key={type} className="insp-irq-item">
                <span className={`insp-led${lit ? ' is-on' : ''}`} />
                <span className="insp-irq-label">{label}</span>
                <span className="insp-irq-count">{irq(type, 1000)}/s</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="insp-section">
        <h3 className="insp-title">进程</h3>
        <table className="insp-table">
          <thead>
            <tr>
              <th>进程</th>
              <th>应用</th>
              <th>状态</th>
              <th>调用</th>
              <th>文件</th>
            </tr>
          </thead>
          <tbody>
            {procs.length === 0 ? (
              <tr>
                <td colSpan={5} className="insp-empty">
                  没有进程
                </td>
              </tr>
            ) : (
              procs.map((proc) => (
                <tr key={proc.pid}>
                  <td>{proc.pid}</td>
                  <td>{proc.manifest.name}</td>
                  <td>{proc.state}</td>
                  <td>{proc.syscallCount}</td>
                  <td>{proc.fds.size}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <div className="insp-note">窗口 {windows.length} 个</div>
      </section>

      <section className="insp-section insp-section-log">
        <h3 className="insp-title">系统调用</h3>
        <div className="insp-log">
          {rows.length === 0 ? (
            <div className="insp-empty">还没有系统调用</div>
          ) : (
            rows.map((row) => (
              <div key={row.key} className={`insp-log-row${row.status === 'error' ? ' is-error' : ''}`}>
                <span className="insp-log-time">{timeOf(row.time)}</span>
                <span className="insp-log-pid">{row.pid}</span>
                <span className="insp-log-call">
                  {row.call}({row.args})
                </span>
                <span className="insp-log-result">
                  {row.status === 'pending'
                    ? '…'
                    : row.status === 'ok'
                      ? `ok ${row.ms}ms`
                      : `${row.code ?? 'EIO'} ${row.ms}ms`}
                </span>
              </div>
            ))
          )}
        </div>
        <div className="insp-note">
          sys.enter {counts['sys.enter'] ?? 0} · sys.exit {counts['sys.exit'] ?? 0}
        </div>
      </section>
    </div>
  );
}
