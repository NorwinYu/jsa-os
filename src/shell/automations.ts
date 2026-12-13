import type { Kernel } from '../kernel/kernel';

export interface Automation {
  id: number;
  name: string;
  enabled: boolean;
  schedule: { type: 'interval'; minutes: number } | { type: 'daily'; at: string };
  action:
    | { type: 'notify'; text: string }
    | { type: 'app'; appId: string }
    | { type: 'backup' }
    | { type: 'emptyTrash' }
    | { type: 'lock' };
  lastRun: number;
}

const FILE = '/home/.automations.json';


/** Scheduler files live in the current user's home (virtual /home maps there). */
const filePath = (kernel: Kernel): string => {
  const mapper = (kernel as unknown as { homePath?: (path: string) => string }).homePath;
  return mapper ? mapper.call(kernel, FILE) : FILE;
};

export const readAutomations = async (kernel: Kernel): Promise<Automation[]> => {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(await kernel.vfs.readFile(filePath(kernel)))) as Automation[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const writeAutomations = async (kernel: Kernel, list: Automation[]): Promise<void> => {
  await kernel.vfs.writeFile(filePath(kernel), new TextEncoder().encode(JSON.stringify(list, null, 2)));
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
      } else if (automation.action.type === 'app') {
        await kernel.spawn(automation.action.appId, [], 0);
      } else if (automation.action.type === 'backup') {
        const files: { path: string; type: 'file' | 'dir'; data?: string }[] = [];
        const collect = async (path: string): Promise<void> => {
          const stat = await kernel.vfs.stat(null, path);
          if (stat.type === 'dir') {
            files.push({ path, type: 'dir' });
            for (const entry of await kernel.vfs.readdir(null, path)) await collect(`${path}/${entry.name}`);
            return;
          }
          const bytes = await kernel.vfs.readFile(path);
          let binary = '';
          for (const byte of bytes) binary += String.fromCharCode(byte);
          files.push({ path, type: 'file', data: btoa(binary) });
        };
        await collect(kernel.currentHome());
        const snapshot = JSON.stringify({ version: 1, at: now, files });
        await kernel.vfs.writeFile(kernel.homePath('/home/.backup-last.json'), new TextEncoder().encode(snapshot));
        kernel.notify(0, automation.name, `已备份 ${files.filter((file) => file.type === 'file').length} 个文件`);
      } else if (automation.action.type === 'emptyTrash') {
        let removed = 0;
        try {
          for (const entry of await kernel.vfs.readdir(null, '/home/.trash')) {
            if (entry.name === '.index.json') continue;
            const path = `/home/.trash/${entry.name}`;
            const stat = await kernel.vfs.stat(null, path);
            if (stat.type === 'dir') continue;
            await kernel.vfs.unlink(null, path);
            removed += 1;
          }
          await kernel.vfs.writeFile('/home/.trash/.index.json', new TextEncoder().encode('[]'));
        } catch {
          // No trash yet.
        }
        kernel.notify(0, automation.name, `已清空回收站（${removed} 个文件）`);
      } else if (automation.action.type === 'lock') {
        kernel.bus.emit('system.lock', 0, {});
      }
    } catch (err) {
      console.error('automation failed', err);
    }
  }
  if (changed) await writeAutomations(kernel, list);
  return ran;
}
