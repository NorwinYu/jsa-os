import type { Kernel } from '../kernel/kernel';

export interface SearchItem {
  kind: 'file' | 'content';
  title: string;
  detail: string;
  appId?: string;
  /** First part of a small text file, used for content matching. */
  text?: string;
}

interface IndexFile {
  at: number;
  home: string;
  epoch: number;
  items: SearchItem[];
}

const FILE = '/home/.search-index.json';
const MAX_AGE_MS = 120_000;
const MAX_ITEMS = 400;
const TEXT_EXTENSIONS = ['.txt', '.md', '.json', '.css', '.js', '.log'];
const TEXT_LIMIT = 32 * 1024;

const readJson = async (kernel: Kernel, path: string): Promise<unknown> => {
  try {
    return JSON.parse(new TextDecoder().decode(await kernel.vfs.readFile(path)));
  } catch {
    return null;
  }
};

const walk = async (kernel: Kernel, dir: string, depth: number, out: string[]): Promise<void> => {
  if (depth < 0 || out.length > 400) return;
  let entries: { name: string; type: string }[] = [];
  try {
    entries = await kernel.vfs.readdir(null, dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const path = `${dir === '/' ? '' : dir}/${entry.name}`;
    if (entry.type === 'dir') await walk(kernel, path, depth - 1, out);
    else out.push(path);
  }
};

/** Build (or reuse) the Spotlight index: files plus a few app data files. */
export async function loadSearchIndex(
  kernel: Kernel,
  label: (appId: string) => string,
): Promise<SearchItem[]> {
  const epoch = kernel.fsVersion();
  const home = kernel.currentHome();
  const indexPath = home === '/home' ? FILE : `${home}/.search-index.json`;
  const cached = (await readJson(kernel, indexPath)) as IndexFile | null;
  if (
    cached &&
    cached.home === home &&
    cached.epoch === epoch &&
    Date.now() - cached.at < MAX_AGE_MS &&
    Array.isArray(cached.items)
  ) {
    return cached.items.slice(0, MAX_ITEMS);
  }

  const items: SearchItem[] = [];
  const files: string[] = [];
  await walk(kernel, home, 3, files);
  for (const real of files) {
    const virtual = home === '/home' ? real : '/home' + real.slice(home.length);
    const entry: SearchItem = { kind: 'file', title: virtual.slice(virtual.lastIndexOf('/') + 1), detail: virtual };
    if (TEXT_EXTENSIONS.some((extension) => virtual.toLowerCase().endsWith(extension))) {
      try {
        const stat = await kernel.vfs.stat(null, real);
        if (stat.size <= TEXT_LIMIT) {
          entry.text = new TextDecoder().decode(await kernel.vfs.readFile(real)).slice(0, 4000);
        }
      } catch {
        // Unreadable file: index it by name only.
      }
    }
    items.push(entry);
  }

  const reminders = (await readJson(kernel, '/home/.reminders.json')) as { text?: string }[] | null;
  for (const reminder of reminders ?? []) {
    if (typeof reminder.text === 'string') {
      items.push({ kind: 'content', title: reminder.text, detail: label('reminders'), appId: 'reminders' });
    }
  }
  const events = (await readJson(kernel, '/home/日程.json')) as Record<string, string[]> | null;
  for (const texts of Object.values(events ?? {})) {
    for (const text of texts ?? []) {
      items.push({ kind: 'content', title: text, detail: label('calendar'), appId: 'calendar' });
    }
  }
  for (const dir of ['/home/邮件/收件箱', '/home/邮件/已发送']) {
    let entries: { name: string }[] = [];
    try {
      entries = await kernel.vfs.readdir(null, dir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.name.endsWith('.json')) continue;
      const mail = (await readJson(kernel, `${dir}/${entry.name}`)) as { subject?: string } | null;
      if (mail?.subject) items.push({ kind: 'content', title: mail.subject, detail: label('mail'), appId: 'mail' });
    }
  }
  try {
    for (const entry of await kernel.vfs.readdir(null, '/home/备忘录')) {
      if (!entry.name.endsWith('.txt')) continue;
      items.push({ kind: 'content', title: entry.name.replace(/\.txt$/, ''), detail: label('notes'), appId: 'notes' });
    }
  } catch {
    // No notes yet.
  }

  const trimmed = items.slice(0, MAX_ITEMS);
  const index: IndexFile = { at: Date.now(), home, epoch, items: trimmed };
  void kernel.vfs
    .writeFile(indexPath, new TextEncoder().encode(JSON.stringify(index)))
    .catch(() => undefined);
  return trimmed;
}
