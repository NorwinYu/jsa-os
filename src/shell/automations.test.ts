import { describe, expect, it } from 'vitest';
import { isDue, type Automation } from './automations';

const base: Automation = {
  id: 1,
  name: 'test',
  enabled: true,
  schedule: { type: 'interval', minutes: 5 },
  action: { type: 'notify', text: 'hi' },
  lastRun: 0,
};

describe('isDue', () => {
  it('fires intervals once the period elapsed', () => {
    const now = 1_000_000_000;
    expect(isDue({ ...base, lastRun: now - 60_000 }, now)).toBe(false);
    expect(isDue({ ...base, lastRun: now - 5 * 60_000 }, now)).toBe(true);
  });

  it('never fires when disabled', () => {
    expect(isDue({ ...base, enabled: false, lastRun: 0 }, 10_000_000)).toBe(false);
  });

  it('fires daily tasks after their time, only once per day', () => {
    const day = new Date(2026, 0, 15, 8, 0, 0, 0);
    const target = new Date(2026, 0, 15, 9, 0, 0, 0).getTime();
    const automation: Automation = { ...base, schedule: { type: 'daily', at: '09:00' } };
    expect(isDue({ ...automation, lastRun: 0 }, day.getTime())).toBe(false);
    expect(isDue({ ...automation, lastRun: 0 }, target + 1000)).toBe(true);
    expect(isDue({ ...automation, lastRun: target + 1000 }, target + 2000)).toBe(false);
  });
});
