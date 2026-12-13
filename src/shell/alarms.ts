import type { Kernel } from '../kernel/kernel';

export interface Alarm {
  id: number;
  label: string;
  time: string;
  enabled: boolean;
  /** YYYY-MM-DD of the last day it fired. */
  lastFired: string;
}

const FILE = '/home/.alarms.json';


/** Scheduler files live in the current user's home (virtual /home maps there). */
const filePath = (kernel: Kernel): string => {
  const mapper = (kernel as unknown as { homePath?: (path: string) => string }).homePath;
  return mapper ? mapper.call(kernel, FILE) : FILE;
};

export const readAlarms = async (kernel: Kernel): Promise<Alarm[]> => {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(await kernel.vfs.readFile(filePath(kernel)))) as Alarm[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const dayKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Fire each enabled alarm once per day, at or after its time. */
export async function fireDueAlarms(kernel: Kernel, now = Date.now()): Promise<number> {
  const list = await readAlarms(kernel);
  const date = new Date(now);
  const today = dayKey(date);
  const minutes = date.getHours() * 60 + date.getMinutes();
  let fired = 0;
  let changed = false;
  for (const alarm of list) {
    if (!alarm.enabled || alarm.lastFired === today) continue;
    const [hour = 0, minute = 0] = alarm.time.split(':').map(Number);
    if (minutes < hour * 60 + minute) continue;
    alarm.lastFired = today;
    fired += 1;
    changed = true;
    kernel.notify(0, alarm.label || '闹钟', `闹钟 ${alarm.time}`);
  }
  if (changed) await kernel.vfs.writeFile(filePath(kernel), new TextEncoder().encode(JSON.stringify(list)));
  return fired;
}
