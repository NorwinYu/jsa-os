import { describe, expect, it } from 'vitest';
import type { Kernel } from '../kernel/kernel';
import { fireDueAlarms } from './alarms';

const makeKernel = (file: string) => {
  const written: string[] = [];
  const notified: string[] = [];
  const kernel = {
    vfs: {
      readFile: async () => new TextEncoder().encode(file),
      writeFile: async (_path: string, data: Uint8Array) => {
        written.push(new TextDecoder().decode(data));
      },
    },
    notify: (_pid: number, title: string) => {
      notified.push(title);
    },
  } as unknown as Kernel;
  return { kernel, written, notified };
};

describe('fireDueAlarms', () => {
  it('fires an alarm once it is past its time', async () => {
    const at = new Date(2026, 0, 15, 8, 30, 0, 0);
    const alarm = { id: 1, label: '起床', time: '08:00', enabled: true, lastFired: '' };
    const { kernel, notified, written } = makeKernel(JSON.stringify([alarm]));
    expect(await fireDueAlarms(kernel, at.getTime())).toBe(1);
    expect(notified).toEqual(['起床']);
    const saved = JSON.parse(written[0] ?? '[]') as { lastFired: string }[];
    expect(saved[0]?.lastFired).toBe('2026-01-15');
  });

  it('does not fire twice on the same day', async () => {
    const at = new Date(2026, 0, 15, 8, 30, 0, 0);
    const alarm = { id: 1, label: '起床', time: '08:00', enabled: true, lastFired: '2026-01-15' };
    const { kernel, notified } = makeKernel(JSON.stringify([alarm]));
    expect(await fireDueAlarms(kernel, at.getTime())).toBe(0);
    expect(notified).toHaveLength(0);
  });

  it('waits until the alarm time and ignores disabled alarms', async () => {
    const at = new Date(2026, 0, 15, 7, 0, 0, 0);
    const list = [
      { id: 1, label: '起床', time: '08:00', enabled: true, lastFired: '' },
      { id: 2, label: '关掉', time: '06:00', enabled: false, lastFired: '' },
    ];
    const { kernel, notified } = makeKernel(JSON.stringify(list));
    expect(await fireDueAlarms(kernel, at.getTime())).toBe(0);
    expect(notified).toHaveLength(0);
  });
});
