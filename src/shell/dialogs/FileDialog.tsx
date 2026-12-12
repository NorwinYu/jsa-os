import { useEffect, useRef, useState } from 'react';
import { SysError } from '../../shared/errors';
import { basename, dirname, extname, join, normalize } from '../../shared/path';
import type { DirEntry, DialogRequest, OpenFileOptions, SaveFileOptions } from '../../shared/protocol';
import { tr, type Language } from '../../shared/i18n';
import type { Kernel } from '../../kernel/kernel';

type FileRequest = (
  | { kind: 'openFile'; options: OpenFileOptions }
  | { kind: 'saveFile'; options: SaveFileOptions }
) & { home?: string };

const SIDEBAR: { key: string; path: string }[] = [
  { key: 'dialog.home', path: '/home' },
  { key: 'dialog.documents', path: '/home/文档' },
  { key: 'dialog.pictures', path: '/home/图片' },
  { key: 'dialog.disk', path: '/' },
];

const DEFAULT_DIR = '/home/文档';

function formatDate(ms: number): string {
  const date = new Date(ms);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} ${hh}:${mm}`;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function sortEntries(entries: DirEntry[]): DirEntry[] {
  return [...entries].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true });
  });
}

export interface FileDialogProps {
  request: FileRequest;
  kernel: Kernel;
  language: Language;
  onResult: (result: string | null) => void;
}

/** The open/save dialog (spec-ui 7.3). It only returns a path; it never creates a file. */
export function FileDialog({ request, kernel, language, onResult }: FileDialogProps) {
  const save = request.kind === 'saveFile';
  const options = request.options;
  const extensions = options.extensions;
  const home = request.home ?? '/home';
  const realPath = (path: string): string =>
    home === '/home' ? path : path === '/home' ? home : path.startsWith('/home/') ? home + path.slice('/home'.length) : path;
  const defaultDir = realPath(DEFAULT_DIR);

  const [cwd, setCwd] = useState(defaultDir);
  const [entries, setEntries] = useState<DirEntry[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState(save ? (request.options as SaveFileOptions).defaultName ?? '' : '');
  const [error, setError] = useState<string | null>(null);
  const [replace, setReplace] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const reload = async (dir: string): Promise<void> => {
    try {
      setEntries(sortEntries(await kernel.vfs.readdir(null, dir)));
      setError(null);
    } catch (err) {
      setEntries([]);
      setError(err instanceof SysError ? tr(language, 'dialog.errorOpenFolder') : tr(language, 'dialog.errorRead'));
    }
  };

  // Honour startDir when it is a directory; otherwise stay in 文档.
  useEffect(() => {
    const start = options.startDir;
    if (!start) {
      void reload(defaultDir);
      return;
    }
    void (async () => {
      try {
        const stat = await kernel.vfs.stat(null, start);
        const dir = stat.type === 'dir' ? normalize(start) : DEFAULT_DIR;
        setCwd(dir);
        await reload(dir);
      } catch {
        await reload(DEFAULT_DIR);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (save) {
      const input = inputRef.current;
      if (input) {
        input.focus();
        const dot = input.value.lastIndexOf('.');
        input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = (dir: string): void => {
    setCwd(dir);
    setSelected(null);
    setReplace(null);
    void reload(dir);
  };

  const isAllowed = (entry: DirEntry): boolean => {
    if (entry.type === 'dir') return true;
    if (!extensions || extensions.length === 0) return true;
    return extensions.includes(extname(entry.name));
  };

  const choose = (entry: DirEntry): void => {
    if (!isAllowed(entry)) return;
    setSelected(entry.name);
    if (save) setName(entry.name);
    setReplace(null);
  };

  const enter = (entry: DirEntry): void => {
    if (entry.type === 'dir') {
      open(join(cwd, entry.name));
      return;
    }
    if (!isAllowed(entry)) return;
    onResult(join(cwd, entry.name));
  };

  const submit = async (): Promise<void> => {
    if (busy) return;
    if (!save) {
      if (selected) onResult(join(cwd, selected));
      return;
    }

    const trimmed = name.trim();
    if (trimmed === '' || trimmed.includes('/')) {
      setError(tr(language, 'dialog.needName'));
      return;
    }
    let filename = trimmed;
    if (extensions && extensions.length > 0 && !extensions.includes(extname(filename))) {
      filename += extensions[0];
    }
    const target = join(cwd, filename);

    setBusy(true);
    try {
      const stat = await kernel.vfs.stat(null, target);
      if (stat.type === 'dir') {
        setError(tr(language, 'dialog.folderExists'));
        return;
      }
      if (replace !== target) {
        setReplace(target);
        return;
      }
      onResult(target);
    } catch {
      onResult(target);
    } finally {
      setBusy(false);
    }
  };

  const createFolder = async (): Promise<void> => {
    let index = 1;
    for (;;) {
      const base = tr(language, 'dialog.untitledFolder');
      const candidate = index === 1 ? base : `${base} ${index}`;
      try {
        await kernel.vfs.mkdir(null, join(cwd, candidate));
        await reload(cwd);
        return;
      } catch (err) {
        if (err instanceof SysError && err.code === 'EEXIST') {
          index += 1;
          if (index > 99) return;
          continue;
        }
        setError(tr(language, 'dialog.errorNewFolder'));
        return;
      }
    }
  };

  const atRoot = cwd === '/';
  const title = options.title ?? tr(language, save ? 'dialog.save' : 'dialog.open');
  const items = entries;

  return (
    <div className="file-dialog" role="dialog" aria-modal="true" onKeyDown={(event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onResult(null);
      }
    }}>
      <div className="fd-title">{title}</div>

      {save ? (
        <div className="fd-name-row">
          <span>{tr(language, 'dialog.saveAs')}</span>
          <input
            ref={inputRef}
            className="fd-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void submit();
              }
            }}
          />
        </div>
      ) : null}

      <div className="fd-body">
        <div className="fd-sidebar">
          {SIDEBAR.map((item) => (
            <button
              key={item.path}
              type="button"
              className={`fd-side-item${cwd === realPath(item.path) ? ' is-active' : ''}`}
              onClick={() => open(realPath(item.path))}
            >
              {tr(language, item.key)}
            </button>
          ))}
        </div>

        <div className="fd-main">
          <div className="fd-path">
            <button type="button" className="fd-up" disabled={atRoot} onClick={() => open(dirname(cwd))}>
              ‹ {tr(language, 'dialog.up')}
            </button>
            <span className="fd-path-text">{cwd}</span>
          </div>

          <div className="fd-list">
            <div className="fd-row fd-row-head">
              <span className="fd-col-name">{tr(language, 'dialog.name')}</span>
              <span className="fd-col-date">{tr(language, 'dialog.modified')}</span>
              <span className="fd-col-size">{tr(language, 'dialog.size')}</span>
            </div>
            {items.length === 0 ? (
              <div className="fd-empty">{tr(language, 'dialog.emptyFolder')}</div>
            ) : (
              items.map((entry) => {
                const allowed = isAllowed(entry);
                return (
                  <div
                    key={entry.name}
                    className={`fd-row${selected === entry.name ? ' is-selected' : ''}${allowed ? '' : ' is-disabled'}`}
                    onDoubleClick={() => enter(entry)}
                    onClick={() => choose(entry)}
                  >
                    <span className="fd-col-name">
                      <span className={`fd-kind ${entry.type === 'dir' ? 'is-dir' : ''}`} />
                      {entry.name}
                    </span>
                    <span className="fd-col-date">{formatDate(entry.mtime)}</span>
                    <span className="fd-col-size">{entry.type === 'dir' ? '--' : formatSize(entry.size)}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {error ? <div className="fd-error">{error}</div> : null}
      {replace ? (
        <div className="fd-replace">
          <span>
            “{basename(replace)}” {tr(language, 'dialog.replace')}?
          </span>
          <button type="button" className="msgbox-button" onClick={() => setReplace(null)}>
            {tr(language, 'dialog.cancel')}
          </button>
          <button type="button" className="msgbox-button primary" onClick={() => void submit()}>
            替换
          </button>
        </div>
      ) : null}

      <div className="fd-footer">
        {save ? (
          <button type="button" className="msgbox-button" onClick={() => void createFolder()}>
            {tr(language, 'dialog.newFolder')}
          </button>
        ) : null}
        <span className="fd-spacer" />
        <button type="button" className="msgbox-button" onClick={() => onResult(null)}>
          {tr(language, 'dialog.cancel')}
        </button>
        <button
          type="button"
          className="msgbox-button primary"
          disabled={save ? false : selected === null || replace !== null}
          onClick={() => void submit()}
        >
          {save ? tr(language, 'dialog.save') : tr(language, 'dialog.open')}
        </button>
      </div>
    </div>
  );
}
