import type { Kernel } from '../kernel/kernel';

export interface TrashEntry {
  stored: string;
  original: string;
  at: number;
}

const INDEX = '/home/.trash/.index.json';

export const readTrashIndex = async (kernel: Kernel): Promise<TrashEntry[]> => {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(await kernel.vfs.readFile(INDEX))) as TrashEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/** Delete trashed files older than `retentionDays` (0 keeps everything). */
export async function cleanTrash(kernel: Kernel, retentionDays: number, now = Date.now()): Promise<number> {
  if (retentionDays <= 0) return 0;
  const list = await readTrashIndex(kernel);
  const cutoff = now - retentionDays * 24 * 60 * 60 * 1000;
  const kept: TrashEntry[] = [];
  let removed = 0;
  for (const entry of list) {
    if (entry.at > cutoff) {
      kept.push(entry);
      continue;
    }
    try {
      await kernel.vfs.unlink(null, `/home/.trash/${entry.stored}`);
    } catch {
      // The file may already be gone; drop the record anyway.
    }
    removed += 1;
  }
  if (removed > 0) {
    await kernel.vfs.writeFile(INDEX, new TextEncoder().encode(JSON.stringify(kept)));
  }
  return removed;
}
