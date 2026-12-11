import type { Kernel } from '../kernel/kernel';

export interface Automation {
  id: number;
  name: string;
  enabled: boolean;
  schedule: { type: 'interval'; minutes: number } | { type: 'daily'; at: string };
  action: { type: 'notify'; text: string } | { type: 'app'; appId: string };
  lastRun: number;
}

const FILE = '/home/.automations.json';

export const readAutomations = async (kernel: Kernel): Promise<Automation[]> => {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(await kernel.vfs.readFile(FILE))) as Automation[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const writeAutomations = async (kernel: Kernel, list: Automation[]): Promise<void> => {
  await kernel.vfs.writeFile(FILE, new TextEncoder().encode(JSON.stringify(list, null, 2)));
};

/** Whether the automation should fire at `now`, given when it last ran. */
export const isDue = (automation: Automation, now: number): boolean => {
  if (!automation.enabled) return false;
  if (automation.schedule.type === 'interval') {
    const interval = Math.max(1, automation.schedule.minutes) * 60_000;
    return now - automation.lastRun >= interval;
  }
  const [hour = 0, minute = 0] = automation.schedule.at.split(':').map(Number);
  const target = new Date(now);
  target.setHours(hour, minute, 0, 0);
  return now >= target.getTime() && automation.lastRun < target.getTime();
};

/** Run every due automation once and record the run time. */
export async function runDueAutomations(kernel: Kernel, now = Date.now()): Promise<number> {
  const list = await readAutomations(kernel);
  let ran = 0;
  let changed = false;
  for (const automation of list) {
    if (!isDue(automation, now)) continue;
    automation.lastRun = now;
    changed = true;
    ran += 1;
    try {
      if (automation.action.type === 'notify') {
        kernel.notify(0, automation.name, automation.action.text);
      } else {
        await kernel.spawn(automation.action.appId, [], 0);
      }
    } catch (err) {
      console.error('automation failed', err);
    }
  }
  if (changed) await writeAutomations(kernel, list);
  return ran;
}
