import { describe, expect, it } from 'vitest';
import type { Kernel } from '../kernel/kernel';
import { fireDueReminders } from './reminder-scheduler';

const makeKernel = (file: string) => {
  const written: string[] = [];
  const notified: { title: string; body: string }[] = [];
  const kernel = {
    vfs: {
      readFile: async () => new TextEncoder().encode(file),
      writeFile: async (_path: string, data: Uint8Array) => {
        written.push(new TextDecoder().decode(data));
      },
    },
    notify: (_pid: number, title: string, body: string) => {
      notified.push({ title, body });
    },
  } as unknown as Kernel;
  return { kernel, written, notified };
};

describe('fireDueReminders', () => {
  it('notifies due reminders and marks them done', async () => {
    const now = 1_000_000;
    const list = [
      { id: 1, text: '喝水', at: now - 1, done: false },
      { id: 2, text: '未到期', at: now + 60_000, done: false },
      { id: 3, text: '已完成', at: now - 1, done: true },
    ];
    const { kernel, written, notified } = makeKernel(JSON.stringify(list));
    expect(await fireDueReminders(kernel, now)).toBe(1);
    expect(notified).toEqual([{ title: '提醒事项', body: '喝水' }]);
    const saved = JSON.parse(written[0] ?? '[]') as { id: number; done: boolean }[];
    expect(saved.find((item) => item.id === 1)?.done).toBe(true);
    expect(saved.find((item) => item.id === 2)?.done).toBe(false);
  });

  it('reschedules daily and weekly reminders instead of completing them', async () => {
    const now = 10 * 86_400_000;
    const list = [
      { id: 1, text: '每天喝水', at: now - 1000, done: false, repeat: 'daily' },
      { id: 2, text: '每周复盘', at: now - 1000, done: false, repeat: 'weekly' },
    ];
    const { kernel, written, notified } = makeKernel(JSON.stringify(list));
    expect(await fireDueReminders(kernel, now)).toBe(2);
    expect(notified).toHaveLength(2);
    const saved = JSON.parse(written[0] ?? '[]') as { id: number; at: number; done: boolean }[];
    const daily = saved.find((item) => item.id === 1);
    const weekly = saved.find((item) => item.id === 2);
    expect(daily?.done).toBe(false);
    expect(daily?.at).toBeGreaterThan(now);
    expect(weekly?.done).toBe(false);
    expect(weekly?.at).toBeGreaterThan(now);
    // A suspended tab catching up multiple missed days lands in the future.
    const late = 30 * 86_400_000;
    const catchUp = makeKernel(JSON.stringify([{ id: 3, text: 'x', at: 1, done: false, repeat: 'daily' }]));
    await fireDueReminders(catchUp.kernel, late);
    const later = JSON.parse(catchUp.written[0] ?? '[]') as { at: number }[];
    expect(later[0]?.at).toBeGreaterThan(late);
  });

  it('ignores reminders that are already done', async () => {
    const { kernel, notified } = makeKernel(JSON.stringify([{ id: 1, text: 'x', at: 0, done: true }]));
    expect(await fireDueReminders(kernel, 10_000)).toBe(0);
    expect(notified).toHaveLength(0);
  });
});
