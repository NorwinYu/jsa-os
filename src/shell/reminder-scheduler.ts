import type { Kernel } from '../kernel/kernel';

interface Reminder {
  id: number;
  text: string;
  at: number;
  done: boolean;
  /** `daily` / `weekly` reminders reschedule instead of completing. */
  repeat?: 'daily' | 'weekly';
}

const DAY = 24 * 60 * 60 * 1000;

const FILE = '/home/.reminders.json';

export const readReminders = async (kernel: Kernel): Promise<Reminder[]> => {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(await kernel.vfs.readFile(FILE))) as Reminder[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/** Fire due reminders from the shell so they work with the app closed. */
export async function fireDueReminders(kernel: Kernel, now = Date.now()): Promise<number> {
  const list = await readReminders(kernel);
  const due = list.filter((reminder) => !reminder.done && reminder.at <= now);
  if (due.length === 0) return 0;
  for (const reminder of due) {
    kernel.notify(0, '提醒事项', reminder.text);
  }
  const dueIds = new Set(due.map((reminder) => reminder.id));
  const next = list.map((item) => {
    if (!dueIds.has(item.id)) return item;
    const step = item.repeat === 'daily' ? DAY : item.repeat === 'weekly' ? DAY * 7 : 0;
    if (step === 0) return { ...item, done: true };
    // Advance to the next future occurrence so a suspended tab catches up once.
    let at = item.at + step;
    while (at <= now) at += step;
    return { ...item, at, done: false };
  });
  await kernel.vfs.writeFile(FILE, new TextEncoder().encode(JSON.stringify(next)));
  return due.length;
}
