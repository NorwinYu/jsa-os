import type { Kernel } from '../kernel/kernel';

export interface PendingTimer {
  id: number;
  label: string;
  body: string;
  at: number;
}

const FILE = '/home/.timers.json';


/** Scheduler files live in the current user's home (virtual /home maps there). */
const filePath = (kernel: Kernel): string => {
  const mapper = (kernel as unknown as { homePath?: (path: string) => string }).homePath;
  return mapper ? mapper.call(kernel, FILE) : FILE;
};

export const readTimers = async (kernel: Kernel): Promise<PendingTimer[]> => {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(await kernel.vfs.readFile(filePath(kernel)))) as PendingTimer[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const writeTimers = async (kernel: Kernel, list: PendingTimer[]): Promise<void> => {
  await kernel.vfs.writeFile(filePath(kernel), new TextEncoder().encode(JSON.stringify(list)));
};

/** Fire every timer whose deadline passed, even if the app that set it is closed. */
export async function fireDueTimers(kernel: Kernel, now = Date.now()): Promise<number> {
  const list = await readTimers(kernel);
  const due = list.filter((timer) => timer.at <= now);
  if (due.length === 0) return 0;
  for (const timer of due) {
    kernel.notify(0, timer.label, timer.body);
  }
  await writeTimers(
    kernel,
    list.filter((timer) => timer.at > now),
  );
  return due.length;
}
