import { useEffect, useMemo, useRef, useState } from 'react';
import type { Kernel } from '../kernel/kernel';
import type { Manifest } from '../shared/protocol';
import type { Shell } from './shell';
import { tr, type Language } from '../shared/i18n';

interface SpotlightProps {
  kernel: Kernel;
  shell: Shell;
  apps: Manifest[];
  language: Language;
  onClose: () => void;
}

interface Hit {
  kind: 'app' | 'file' | 'content';
  id: string;
  title: string;
  subtitle: string;
  open: () => void;
}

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

export function Spotlight({ kernel, shell, apps, language, onClose }: SpotlightProps) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [files, setFiles] = useState<string[]>([]);
  const [contents, setContents] = useState<{ title: string; detail: string; appId: string }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const list: string[] = [];
    const root = kernel.currentHome();
    void walk(kernel, root, 3, list).then(() =>
      setFiles(list.map((path) => (root === '/home' ? path : '/home' + path.slice(root.length)))),
    );
    const appLabel = (id: string): string => {
      const manifest = apps.find((item) => item.id === id);
      if (!manifest) return id;
      return language === 'en' && manifest.nameEn ? manifest.nameEn : manifest.name;
    };
    const readJson = async (path: string): Promise<unknown> => {
      try {
        return JSON.parse(new TextDecoder().decode(await kernel.vfs.readFile(path)));
      } catch {
        return null;
      }
    };
    void (async () => {
      const items: { title: string; detail: string; appId: string }[] = [];
      const reminders = (await readJson('/home/.reminders.json')) as { text?: string; at?: number }[] | null;
      for (const reminder of reminders ?? []) {
        if (typeof reminder.text === 'string') {
          items.push({ title: reminder.text, detail: appLabel('reminders'), appId: 'reminders' });
        }
      }
      const events = (await readJson('/home/日程.json')) as Record<string, string[]> | null;
      for (const texts of Object.values(events ?? {})) {
        for (const text of texts ?? []) items.push({ title: text, detail: appLabel('calendar'), appId: 'calendar' });
      }
      const mails = [['/home/邮件/收件箱', 'mail'], ['/home/邮件/已发送', 'mail']] as const;
      for (const [dir, appId] of mails) {
        try {
          for (const entry of await kernel.vfs.readdir(null, dir)) {
            if (!entry.name.endsWith('.json')) continue;
            const mail = (await readJson(`${dir}/${entry.name}`)) as { subject?: string } | null;
            if (mail?.subject) items.push({ title: mail.subject, detail: appLabel(appId), appId });
          }
        } catch {
          // No mail folder yet.
        }
      }
      try {
        for (const entry of await kernel.vfs.readdir(null, '/home/备忘录')) {
          if (!entry.name.endsWith('.txt')) continue;
          items.push({ title: entry.name.replace(/\.txt$/, ''), detail: appLabel('notes'), appId: 'notes' });
        }
      } catch {
        // No notes folder yet.
      }
      setContents(items.slice(0, 60));
    })();
    inputRef.current?.focus();
  }, [kernel]);

  const hits = useMemo<Hit[]>(() => {
    const needle = query.trim().toLowerCase();
    const appHits = apps
      .filter((app) =>
        needle === ''
          ? true
          : app.name.toLowerCase().includes(needle) || (app.nameEn ?? '').toLowerCase().includes(needle) || app.id.includes(needle),
      )
      .slice(0, 5)
      .map((app) => ({
        kind: 'app' as const,
        id: `app-${app.id}`,
        title: language === 'en' && app.nameEn ? app.nameEn : app.name,
        subtitle: tr(language, 'spot.apps'),
        open: () => {
          shell.launch(app.id);
          onClose();
        },
      }));
    const contentHits = contents
      .filter((item) => needle !== '' && (item.title.toLowerCase().includes(needle) || item.detail.toLowerCase().includes(needle)))
      .slice(0, 8)
      .map((item) => ({
        kind: 'content' as const,
        id: `content-${item.appId}-${item.title}`,
        title: item.title,
        subtitle: item.detail,
        open: () => {
          shell.launch(item.appId);
          onClose();
        },
      }));
    const fileHits = files
      .filter((path) => path.toLowerCase().includes(needle))
      .slice(0, 8)
      .map((path) => ({
        kind: 'file' as const,
        id: `file-${path}`,
        title: path.slice(path.lastIndexOf('/') + 1),
        subtitle: path,
        open: () => {
          void kernel.openPathAsShell(path).catch(() => undefined);
          onClose();
        },
      }));
    return [...appHits, ...contentHits, ...fileHits];
  }, [apps, files, contents, language, query, kernel, onClose, shell]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  const run = (hit: Hit | undefined): void => {
    if (hit) hit.open();
  };

  return (
    <div className="spotlight-backdrop" onPointerDown={onClose}>
      <div className="spotlight" onPointerDown={(event) => event.stopPropagation()}>
        <input
          ref={inputRef}
          className="spotlight-input"
          value={query}
          placeholder={tr(language, 'spot.placeholder')}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              onClose();
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              setCursor((value) => Math.min(hits.length - 1, value + 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setCursor((value) => Math.max(0, value - 1));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              run(hits[cursor]);
            }
          }}
        />
        <div className="spotlight-results">
          {hits.length === 0 ? (
            <div className="spotlight-empty">{tr(language, 'spot.empty')}</div>
          ) : (
            hits.map((hit, index) => (
              <button
                type="button"
                key={hit.id}
                className={`spotlight-hit${index === cursor ? ' is-active' : ''}`}
                onMouseEnter={() => setCursor(index)}
                onClick={() => run(hit)}
              >
                <span className="spotlight-kind">{hit.kind === 'app' ? 'APP' : hit.kind === 'file' ? 'FILE' : 'ITEM'}</span>
                <span className="spotlight-title">{hit.title}</span>
                <span className="spotlight-subtitle">{hit.subtitle}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
