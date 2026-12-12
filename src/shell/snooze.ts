import type { Kernel } from '../kernel/kernel';

export interface SnoozedNotification {
  id: number;
  title: string;
  body: string;
  at: number;
}

const FILE = '/home/.snoozed.json';

export const readSnoozed = async (kernel: Kernel): Promise<SnoozedNotification[]> => {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(await kernel.vfs.readFile(FILE))) as SnoozedNotification[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const writeSnoozed = async (kernel: Kernel, list: SnoozedNotification[]): Promise<void> => {
  await kernel.vfs.writeFile(FILE, new TextEncoder().encode(JSON.stringify(list)));
};

/** Re-post notifications whose snooze deadline passed. */
export async function fireSnoozed(kernel: Kernel, now = Date.now()): Promise<number> {
  const list = await readSnoozed(kernel);
  const due = list.filter((item) => item.at <= now);
  if (due.length === 0) return 0;
  for (const item of due) kernel.notify(0, item.title, item.body);
  await writeSnoozed(
    kernel,
    list.filter((item) => item.at > now),
  );
  return due.length;
}
