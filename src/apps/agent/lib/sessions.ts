import { sys } from '@js-anything/sdk';
import type { ChatMessage } from './types';

export const SESSION_DIR = '/home/.pi-sessions';

export interface Session {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
}

export const newSessionId = (): string => {
  const now = new Date();
  const pad = (value: number): string => String(value).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${stamp}-${Math.random().toString(36).slice(2, 6)}`;
};

export const saveSession = async (session: Session): Promise<void> => {
  try {
    await sys.fs.mkdir(SESSION_DIR);
  } catch {
    // Already there.
  }
  await sys.fs.writeText(`${SESSION_DIR}/${session.id}.json`, JSON.stringify(session, null, 2));
};

export const listSessions = async (): Promise<Session[]> => {
  let entries: { name: string; type: string }[] = [];
  try {
    entries = await sys.fs.readdir(SESSION_DIR);
  } catch {
    return [];
  }
  const sessions: Session[] = [];
  for (const entry of entries) {
    if (entry.type !== 'file' || !entry.name.endsWith('.json')) continue;
    try {
      const text = await sys.fs.readText(`${SESSION_DIR}/${entry.name}`);
      const parsed = JSON.parse(text) as Session;
      if (typeof parsed.id === 'string' && Array.isArray(parsed.messages)) sessions.push(parsed);
    } catch {
      // Skip broken files.
    }
  }
  return sessions.sort((a, b) => b.updatedAt - a.updatedAt);
};

export const latestSession = async (): Promise<Session | null> => {
  const sessions = await listSessions();
  return sessions[0] ?? null;
};
