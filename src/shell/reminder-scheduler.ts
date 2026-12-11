import type { Kernel } from '../kernel/kernel';

interface Reminder {
  id: number;
  text: string;
  at: number;
  done: boolean;
}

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
  await kernel.vfs.writeFile(
    FILE,
    new TextEncoder().encode(JSON.stringify(list.map((item) => (dueIds.has(item.id) ? { ...item, done: true } : item)))),
  );
  return due.length;
}
