import { useEffect, useRef, useState } from 'react';
import type { BusEvent } from '../shared/bus';
import type { Kernel } from '../kernel/kernel';
import { DiskMap } from './DiskMap';
import type { WindowManager } from './window-manager';

export interface InspectorProps {
  kernel: Kernel;
  wm: WindowManager;
  visible: boolean;
}

const formatBytes = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
};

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

/** Thumbnail of the window layout (spec-ui 12.3). */
function WindowMap({ wm }: { wm: WindowManager }) {
  const state = wm.getState();
  const screen = wm.size;
  const width = 328;
  const scale = width / screen.width;

  return (
    <div className="insp-windows" style={{ width, height: Math.round(screen.height * scale) }}>
      {state.windows
        .filter((win) => win.state !== 'minimized')
        .map((win) => {
          const rect = wm.displayRect(win.pid);
          if (!rect) return null;
          return (
            <div
              key={win.pid}
              className={`insp-window-box${state.activePid === win.pid ? ' is-active' : ''}`}
              style={{
                left: Math.round(rect.x * scale),
                top: Math.round(rect.y * scale),
                width: Math.round(rect.width * scale),
                height: Math.round(rect.height * scale),
              }}
            >
              {win.pid}
            </div>
          );
        })}
    </div>
  );
}

type Job = { kind: string; label: string; at: number };

const readJson = async <T,>(kernel: Kernel, path: string): Promise<T | null> => {
  try {
    return JSON.parse(new TextDecoder().decode(await kernel.vfs.readFile(path))) as T;
  } catch {
    return null;
  }
};

function nextAlarmTime(time: string, now: Date): number | null {
  const [hours, minutes] = time.split(':').map(Number) as [number, number];
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  const at = new Date(now);
  at.setHours(hours, minutes, 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return at.getTime();
}

function nextDailyTime(time: string, now: Date): number | null {
  return nextAlarmTime(time, now);
}

const formatDelay = (ms: number): string => {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
  return `${Math.floor(seconds / 3600)} 小时 ${Math.floor((seconds % 3600) / 60)} 分`;
};

export function Inspector({ kernel, wm, visible }: InspectorProps) {
  const [, redraw] = useState(0);
  const [paused, setPaused] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [filterPid, setFilterPid] = useState<number | null>(null);
  const frozen = useRef<SyscallRow[]>([]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    const load = async (): Promise<void> => {
      const now = new Date();
      const [timers, alarms, reminders, automations] = await Promise.all([
        readJson<{ id: number; label: string; at: number }[]>(kernel, '/home/.timers.json'),
        readJson<{ id: number; label: string; time: string; enabled: boolean }[]>(kernel, '/home/.alarms.json'),
        readJson<{ id: number; text: string; at: number; done: boolean }[]>(kernel, '/home/.reminders.json'),
        readJson<{ id: number; name: string; enabled: boolean; schedule: { type: string; minutes?: number; at?: string }; lastRun: number }[]>(
          kernel,
          '/home/.automations.json',
        ),
      ]);
      if (!alive) return;
      const list: Job[] = [];
      for (const timer of timers ?? []) list.push({ kind: '计时', label: timer.label, at: timer.at });
      for (const alarm of alarms ?? []) {
        if (!alarm.enabled) continue;
        const at = nextAlarmTime(alarm.time, now);
        if (at !== null) list.push({ kind: '闹钟', label: alarm.label || alarm.time, at });
      }
      for (const reminder of reminders ?? []) {
        if (!reminder.done) list.push({ kind: '提醒', label: reminder.text, at: reminder.at });
      }
      for (const automation of automations ?? []) {
        if (!automation.enabled) continue;
        if (automation.schedule.type === 'interval') {
          const minutes = automation.schedule.minutes ?? 0;
          list.push({
            kind: '自动化',
            label: automation.name,
            at: automation.lastRun + minutes * 60_000,
          });
        } else if (automation.schedule.type === 'daily' && automation.schedule.at) {
          const at = nextDailyTime(automation.schedule.at, now);
          if (at !== null) list.push({ kind: '自动化', label: automation.name, at });
        }
      }
      setJobs(list.sort((a, b) => a.at - b.at).slice(0, 8));
    };
    void load();
    const timer = window.setInterval(() => void load(), 2000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [visible, kernel]);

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

  const liveRows = collectSyscalls(history);
  const rows = (paused ? frozen.current : liveRows).filter(
    (row) => filterPid === null || row.pid === filterPid,
  );
  const counts = kernel.bus.counts();

  let disk: { total: number; used: number; free: number; inodesUsed: number; inodeTotal: number } | null = null;
  let cache: ReturnType<Kernel['cache']['stats']> | null = null;
  try {
    const layout = kernel.fs.layout();
    const freeBlocks = kernel.fs.freeBlockCount;
    disk = {
      total: layout.blockCount,
      used: layout.blockCount - freeBlocks,
      free: freeBlocks,
      inodesUsed: kernel.fs.usedInodes,
      inodeTotal: 1024,
    };
    cache = kernel.cache.stats();
  } catch {
    disk = null;
    cache = null;
  }

  const togglePause = (): void => {
    if (!paused) frozen.current = liveRows;
    setPaused((value) => !value);
  };

  return (
    <div className="inspector">
      {disk ? (
        <section className="insp-section">
          <h3 className="insp-title">磁盘</h3>
          <DiskMap kernel={kernel} />
          <div className="insp-legend">
            <span className="insp-legend-item"><i style={{ background: '#bf5af2' }} />超级块</span>
            <span className="insp-legend-item"><i style={{ background: '#0a84ff' }} />位图</span>
            <span className="insp-legend-item"><i style={{ background: '#64d2ff' }} />索引节点</span>
            <span className="insp-legend-item"><i style={{ background: '#636366' }} />数据</span>
            <span className="insp-legend-item"><i style={{ background: 'rgba(255, 159, 10, 0.85)' }} />访问热度</span>
          </div>
          <div className="insp-note">
            已用 {disk.used} · 空闲 {disk.free} · 索引节点 {disk.inodesUsed}/{disk.inodeTotal}
          </div>
        </section>
      ) : null}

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
        <h3 className="insp-title">定时任务</h3>
        {jobs.length === 0 ? (
          <div className="insp-note">没有排定的任务</div>
        ) : (
          <div className="insp-jobs">
            {jobs.map((job, position) => {
              const delay = job.at - Date.now();
              return (
                <div className="insp-job" key={`${job.kind}-${position}`}>
                  <span className={`insp-job-kind kind-${job.kind}`}>{job.kind}</span>
                  <span className="insp-job-label">{job.label}</span>
                  <span className={`insp-job-time${delay < 0 ? ' is-due' : ''}`}>
                    {delay < 0 ? '已到期' : formatDelay(delay)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="insp-section">
        <h3 className="insp-title">设备</h3>
        <div className="insp-kv">
          <span>网络</span>
          <b>
            {kernel.netStats.requests} 次 · {formatBytes(kernel.netStats.bytes)} · 失败 {kernel.netStats.errors} · 被拒{' '}
            {kernel.netStats.blocked}
          </b>
        </div>
        <div className="insp-kv">
          <span>最近响应</span>
          <b>
            {kernel.netStats.lastStatus || '—'} {hostOf(kernel.netStats.lastUrl)}
          </b>
        </div>
        <div className="insp-kv">
          <span>音频</span>
          <b>
            {kernel.audioStats.tones} 音符 · 活跃 {kernel.audio.pending} · 增益 {Math.round(kernel.audioStats.gain * 100)}%
          </b>
        </div>
        <div className="insp-kv">
          <span>块缓存</span>
          <b>
            {cache ? `${cache.hits} 命中 / ${cache.misses} 未命中 · 脏块 ${cache.dirty}` : '—'}
          </b>
        </div>
        <div className="insp-wave" title="最近播放的音符频率">
          {kernel.audioStats.recent.length === 0 ? (
            <span className="insp-note">还没有音频</span>
          ) : (
            kernel.audioStats.recent.map((frequency, position) => (
              <i
                key={`${position}-${frequency}`}
                style={{ height: `${Math.max(8, Math.min(100, ((frequency - 200) / 900) * 100))}%` }}
              />
            ))
          )}
        </div>
        <table className="insp-table insp-net">
          <thead>
            <tr>
              <th>时间</th>
              <th>应用</th>
              <th>主机</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>
            {kernel.netLog.length === 0 ? (
              <tr>
                <td colSpan={4} className="insp-empty">还没有网络请求</td>
              </tr>
            ) : (
              kernel.netLog.slice(-5).map((entry, position) => (
                <tr key={`${entry.at}-${position}`}>
                  <td>{new Date(entry.at).toLocaleTimeString('zh-CN', { hour12: false })}</td>
                  <td>{entry.appId}</td>
                  <td className="insp-host">{hostOf(entry.url)}</td>
                  <td className={entry.error ? 'insp-bad' : ''}>
                    {entry.error ? entry.error.slice(0, 12) : `${entry.status} · ${formatBytes(entry.bytes)}`}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="insp-section">
        <h3 className="insp-title">权限</h3>
        <table className="insp-table insp-perm">
          <thead>
            <tr>
              <th>应用</th>
              <th>fs</th>
              <th>net</th>
              <th>spawn</th>
              <th>system</th>
              <th>被拒</th>
            </tr>
          </thead>
          <tbody>
            {procs.length === 0 ? (
              <tr>
                <td colSpan={6} className="insp-empty">没有进程</td>
              </tr>
            ) : (
              procs.map((proc) => {
                const perms = proc.manifest.permissions ?? {};
                const denial = kernel.denials.get(proc.pid);
                return (
                  <tr key={proc.pid}>
                    <td>{proc.manifest.name}</td>
                    <td>{perms.fs?.length ?? 0}</td>
                    <td>{(perms.net ?? []).length === 0 ? '—' : (perms.net ?? []).includes('*') ? '*' : (perms.net ?? []).length}</td>
                    <td>{perms.spawn === true ? '✓' : '—'}</td>
                    <td>{perms.system === true ? '✓' : '—'}</td>
                    <td className={denial ? 'insp-bad' : ''}>{denial ? denial.count : 0}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        <div className="insp-note">打开的文件描述符</div>
        <table className="insp-table">
          <thead>
            <tr>
              <th>进程</th>
              <th>fd</th>
              <th>文件</th>
              <th>模式</th>
            </tr>
          </thead>
          <tbody>
            {procs.flatMap((proc) =>
              [...proc.fds.entries()].map(([fd, file]) => (
                <tr key={`${proc.pid}-${fd}`}>
                  <td>{proc.pid}</td>
                  <td>{fd}</td>
                  <td className="insp-host">{file.path}</td>
                  <td>{file.readable && file.writable ? 'r+' : file.writable ? 'w' : 'r'}</td>
                </tr>
              )),
            )}
            {procs.every((proc) => proc.fds.size === 0) ? (
              <tr>
                <td colSpan={4} className="insp-empty">没有打开的文件</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>

      <section className="insp-section">
        <h3 className="insp-title">调度</h3>
        <div className="insp-kv">
          <span>时间片</span>
          <b>
            {kernel.scheduler.quantumMs} ms · 切换 {kernel.scheduler.switches} 次 · 内核 CPU {kernel.scheduler.cpuMs} ms
          </b>
        </div>
        <div className="insp-kv">
          <span>就绪队列</span>
          <b>{kernel.scheduler.readyQueue().join(' → ') || '空'}</b>
        </div>
        <div className="insp-timeline" title="最近 5 秒的内核 CPU 时间片">
          {(() => {
            const now = performance.now();
            const recent = kernel.scheduler.timeline().filter((slice) => slice.end >= now - 5000);
            // No activity in the last five seconds: fall back to the latest slices.
            const slices = recent.length > 0 ? recent : kernel.scheduler.timeline().slice(-20);
            if (slices.length === 0) return <span className="insp-note">还没有时间片</span>;
            // Scale to the actual slice range so short kernel bursts stay visible.
            const from = Math.min(...slices.map((slice) => slice.start));
            const span = Math.max(50, Math.max(...slices.map((slice) => slice.end)) - from);
            return slices.map((slice, position) => {
              const left = ((slice.start - from) / span) * 100;
              const width = Math.max(1, ((slice.end - slice.start) / span) * 100);
              return (
                <i
                  key={`${slice.start}-${position}`}
                  style={{
                    left: `${left}%`,
                    width: `${width}%`,
                    background: `hsl(${(slice.pid * 57) % 360} 72% 58%)`,
                  }}
                  title={`pid ${slice.pid} · ${Math.round(slice.end - slice.start)} ms`}
                />
              );
            });
          })()}
        </div>
        <table className="insp-table">
          <thead>
            <tr>
              <th>进程</th>
              <th>应用</th>
              <th>状态</th>
              <th>次数</th>
              <th>CPU</th>
            </tr>
          </thead>
          <tbody>
            {kernel.scheduler.list().length === 0 ? (
              <tr>
                <td colSpan={5} className="insp-empty">没有进程</td>
              </tr>
            ) : (
              kernel.scheduler.list().map((entry) => {
                const proc = procs.find((item) => item.pid === entry.pid);
                return (
                  <tr key={entry.pid}>
                    <td>{entry.pid}</td>
                    <td>{proc?.manifest.name ?? '?'}</td>
                    <td className={entry.state === 'running' ? 'insp-live' : ''}>{entry.state}</td>
                    <td>{entry.ticks}</td>
                    <td>{entry.cpuMs} ms</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </section>

      <section className="insp-section">
        <h3 className="insp-title">内存</h3>
        <div className="insp-kv">
          <span>已用</span>
          <b>
            {formatBytes(kernel.memory.total)} / {formatBytes(kernel.memory.totalLimit)} · 单进程上限{' '}
            {formatBytes(kernel.memory.perProcessLimit)}
          </b>
        </div>
        {kernel.memory.list().map((entry) => {
          const proc = procs.find((item) => item.pid === entry.pid);
          return (
            <div className="insp-kv" key={entry.pid}>
              <span>
                {entry.pid} {proc?.manifest.name ?? '?'}
              </span>
              <b>{formatBytes(entry.bytes)}</b>
            </div>
          );
        })}
      </section>

      <section className="insp-section">
        <h3 className="insp-title">显示</h3>
        {kernel.ttys.list().length === 0 ? (
          <div className="insp-note">没有控制台帧缓冲</div>
        ) : (
          kernel.ttys.list().map((tty) => {
            const snapshot = tty.snapshot();
            const preview = snapshot.cells.filter((line) => line.trim() !== '').slice(-3);
            return (
              <div key={tty.id} className="insp-fb">
                <div className="insp-kv">
                  <span>
                    帧缓冲 tty#{tty.id}
                  </span>
                  <b>
                    {snapshot.cols}×{snapshot.rows} · 光标 {snapshot.cursor.row + 1},{snapshot.cursor.col + 1}
                  </b>
                </div>
                <pre className="insp-fb-text">{preview.join('\n') || ' '}</pre>
              </div>
            );
          })
        )}
        <div className="insp-kv">
          <span>合成层</span>
          <b>
            {kernel.display.list().length} 层 · {formatBytes(kernel.display.pixels * 4)} · 脏区累计 {kernel.display.dirty}
          </b>
        </div>
        <div className="insp-layers">
          {kernel.display.list().map((layer) => {
            const proc = procs.find((item) => item.pid === layer.pid);
            return (
              <div key={layer.pid} className="insp-layer">
                <span>
                  {proc?.manifest.name ?? layer.appId} · {layer.width}×{layer.height} @{layer.x},{layer.y}
                </span>
                <span>
                  z{layer.z} · 遮挡 {layer.covered} · 脏 {layer.dirty}
                </span>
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
                <tr
                  key={proc.pid}
                  className={`insp-proc${filterPid === proc.pid ? ' is-selected' : ''}`}
                  onClick={() => setFilterPid((current) => (current === proc.pid ? null : proc.pid))}
                >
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
        <div className="insp-note">
          窗口 {windows.length} 个{filterPid === null ? '' : ` · 只看进程 ${filterPid}`}
        </div>
      </section>

      <section className="insp-section">
        <h3 className="insp-title">调用统计</h3>
        {(() => {
          const aggregate = new Map<string, { count: number; errors: number; durations: number[] }>();
          for (const event of history) {
            if (event.type !== 'sys.exit') continue;
            const data = event.data as { call?: unknown; ok?: unknown; ms?: unknown };
            const call = String(data.call ?? '?');
            const entry = aggregate.get(call) ?? { count: 0, errors: 0, durations: [] };
            entry.count += 1;
            if (!data.ok) entry.errors += 1;
            entry.durations.push(Number(data.ms ?? 0));
            aggregate.set(call, entry);
          }
          const rows = [...aggregate.entries()]
            .map(([call, entry]) => {
              const sorted = entry.durations.slice().sort((a, b) => a - b);
              const p95 = sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] ?? 0;
              const average = entry.durations.reduce((sum, ms) => sum + ms, 0) / Math.max(1, entry.count);
              return { call, count: entry.count, errors: entry.errors, average, p95 };
            })
            .sort((a, b) => b.count - a.count)
            .slice(0, 8);
          const total = [...aggregate.values()].reduce((sum, entry) => sum + entry.count, 0);
          const errors = [...aggregate.values()].reduce((sum, entry) => sum + entry.errors, 0);
          if (rows.length === 0) return <div className="insp-note">还没有系统调用</div>;
          const max = rows[0]?.count ?? 1;
          return (
            <>
              <div className="insp-kv">
                <span>合计</span>
                <b>
                  {total} 次 · 错误 {errors} 次（{total === 0 ? 0 : Math.round((errors / total) * 100)}%）
                </b>
              </div>
              <div className="insp-calls">
                {rows.map((row) => (
                  <div key={row.call} className="insp-call">
                    <span className="insp-call-name">{row.call}</span>
                    <span className="insp-call-bar">
                      <i style={{ width: `${(row.count / max) * 100}%` }} />
                    </span>
                    <span className="insp-call-count">{row.count}</span>
                    <span className="insp-call-ms">
                      {row.average.toFixed(1)}/{row.p95} ms
                    </span>
                    <span className={row.errors > 0 ? 'insp-call-err is-bad' : 'insp-call-err'}>{row.errors}</span>
                  </div>
                ))}
              </div>
            </>
          );
        })()}
      </section>

      <section className="insp-section insp-section-log">
        <h3 className="insp-title">
          系统调用
          <button type="button" className={`insp-toggle${paused ? ' is-on' : ''}`} onClick={togglePause}>
            {paused ? '继续' : '暂停'}
          </button>
        </h3>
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

      <section className="insp-section">
        <h3 className="insp-title">窗口</h3>
        <WindowMap wm={wm} />
      </section>

      {cache ? (
        <section className="insp-section">
          <h3 className="insp-title">缓存</h3>
          <div className="insp-cache">
            <span>缓存 {cache.cached}</span>
            <span>脏块 {cache.dirty}</span>
            <span>
              命中率 {cache.hits + cache.misses === 0 ? '—' : `${Math.round((cache.hits / (cache.hits + cache.misses)) * 100)}%`}
            </span>
            <span>上次落盘 {cache.lastFlushCount} 块</span>
          </div>
        </section>
      ) : null}

      <section className="insp-section">
        <h3 className="insp-title">控制</h3>
        <label className="insp-slow">
          <input
            type="checkbox"
            checked={kernel.slow.enabled}
            onChange={(event) => {
              kernel.slow.enabled = event.target.checked;
            }}
          />
          慢速模式
        </label>
        <div className="insp-slow-row">
          <input
            type="range"
            min={50}
            max={1000}
            step={50}
            value={kernel.slow.delayMs}
            onChange={(event) => {
              kernel.slow.delayMs = Number(event.target.value);
            }}
          />
          <span>{kernel.slow.delayMs} ms</span>
        </div>
      </section>
    </div>
  );
}
