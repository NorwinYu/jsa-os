import { useEffect, useRef, useState } from 'react';
import { documentLanguage, tr } from '../../shared/i18n';
import { createRoot } from 'react-dom/client';
import { path, sys } from '@js-anything/sdk';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

const DIR = '/home/备忘录';

interface Note {
  name: string;
  size: number;
}

function App() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<{ original: string; value: string } | null>(null);
  const renameRef = useRef<HTMLInputElement>(null);
  const [matches, setMatches] = useState<Set<string>>(new Set());
  const [pinned, setPinned] = useState<string[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [fontSize, setFontSize] = useState(13);
  const prefsLoaded = useRef(false);

  useEffect(() => {
    void (async () => {
      try {
        const raw = JSON.parse(await sys.fs.readText('/home/.notes.json')) as Partial<{ fontSize: number }>;
        if (typeof raw.fontSize === 'number' && Number.isFinite(raw.fontSize)) {
          setFontSize(Math.min(20, Math.max(11, Math.round(raw.fontSize))));
        }
      } catch {
        // First run: default size.
      } finally {
        prefsLoaded.current = true;
      }
    })();
  }, []);

  useEffect(() => {
    if (!prefsLoaded.current) return;
    void sys.fs.writeText('/home/.notes.json', JSON.stringify({ fontSize }, null, 2)).catch(() => undefined);
  }, [fontSize]);
  const searchRef = useRef<HTMLInputElement>(null);

  const currentRef = useRef(current);
  currentRef.current = current;
  const textRef = useRef(text);
  textRef.current = text;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const notesRef = useRef<Note[]>([]);
  notesRef.current = notes;

  useEffect(() => {
    const needle = query.trim().toLowerCase();
    if (needle === '') {
      setMatches(new Set());
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        const found = new Set<string>();
        for (const note of notesRef.current) {
          if (note.name.toLowerCase().includes(needle)) {
            found.add(note.name);
            continue;
          }
          try {
            const text = await sys.fs.readText(path.join(DIR, note.name));
            if (text.toLowerCase().includes(needle)) found.add(note.name);
          } catch {
            // An unreadable note simply does not match.
          }
        }
        if (!cancelled) setMatches(found);
      })();
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const refresh = async (): Promise<void> => {
    try {
      const entries = await sys.fs.readdir(DIR);
      const list = entries
        .filter((entry) => entry.type === 'file')
        .map((entry) => ({ name: entry.name, size: entry.size }))
        .sort((a, b) => {
          const aPinned = pinned.includes(a.name);
          const bPinned = pinned.includes(b.name);
          if (aPinned !== bPinned) return aPinned ? -1 : 1;
          return a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true });
        });
      setNotes(list);
      const sample = list.slice(0, 20);
      const loaded = await Promise.all(
        sample.map(async (entry) => {
          if (entry.size > 100_000) return [entry.name, ''] as const;
          try {
            const content = await sys.fs.readText(path.join(DIR, entry.name));
            const first = content.split('\n').map((line) => line.trim()).find((line) => line !== '') ?? '';
            return [entry.name, first.slice(0, 64)] as const;
          } catch {
            return [entry.name, ''] as const;
          }
        }),
      );
      setPreviews(Object.fromEntries(loaded));
    } catch {
      setNotes([]);
    }
  };

  useEffect(() => {
    void (async () => {
      try {
        const raw = JSON.parse(await sys.fs.readText('/home/.notes-pinned.json')) as string[];
        if (Array.isArray(raw)) setPinned(raw.filter((item) => typeof item === 'string'));
      } catch {
        // No pins yet.
      }
    })();
  }, []);

  const togglePin = (name: string): void => {
    setPinned((previous) => {
      const next = previous.includes(name) ? previous.filter((item) => item !== name) : [...previous, name];
      void sys.fs.writeText('/home/.notes-pinned.json', JSON.stringify(next, null, 2)).catch(() => undefined);
      return next;
    });
  };

  const updateTitle = (): void => {
    const name = currentRef.current;
    void sys.win.setTitle(name ? `${name}${dirtyRef.current ? '（已编辑）' : ''}` : '备忘录');
  };

  const open = async (name: string): Promise<void> => {
    try {
      const content = await sys.fs.readText(path.join(DIR, name));
      setCurrent(name);
      setText(content);
      setDirty(false);
      setStatus('');
      currentRef.current = name;
      dirtyRef.current = false;
      updateTitle();
      requestAnimationFrame(() => textareaRef.current?.focus());
    } catch {
      setStatus(t('notes.openFailed'));
    }
  };

  const save = async (): Promise<void> => {
    const name = currentRef.current;
    if (!name) return;
    try {
      await sys.fs.writeText(path.join(DIR, name), textRef.current);
      setDirty(false);
      dirtyRef.current = false;
      setStatus(t('notes.saved'));
      updateTitle();
      await refresh();
    } catch {
      setStatus(t('notes.saveFailed'));
    }
  };

  const exportNote = async (): Promise<void> => {
    const name = currentRef.current;
    if (!name) return;
    try {
      const base = name.replace(/\.txt$/i, '');
      const chosen = await sys.dialog.saveFile({
        defaultName: `${base}.md`,
        extensions: ['.md'],
        startDir: '/home/文档',
      });
      if (!chosen) return;
      await sys.fs.writeText(chosen, `# ${base}\n\n${textRef.current}`);
      setStatus(`${t('notes.exported')} ${chosen}`);
    } catch {
      setStatus(t('notes.exportFailed'));
    }
  };

  const startRename = (): void => {
    const name = currentRef.current;
    if (!name) return;
    setRenaming({ original: name, value: name });
    requestAnimationFrame(() => {
      renameRef.current?.focus();
      renameRef.current?.select();
    });
  };

  const commitRename = async (): Promise<void> => {
    const editor = renaming;
    setRenaming(null);
    if (!editor) return;
    const name = editor.value.trim();
    if (name === '' || name.includes('/') || name === editor.original) return;
    try {
      await sys.fs.rename(path.join(DIR, editor.original), path.join(DIR, name));
      setCurrent(name);
      currentRef.current = name;
      await refresh();
      void sys.win.setTitle(name);
    } catch {
      setStatus(t('notes.renameFailed'));
    }
  };

  const create = async (): Promise<void> => {
    let index = 1;
    let name = t('notes.newNote');
    while (notes.some((note) => note.name === name)) {
      index += 1;
      name = `${t('notes.newBase')} ${index}.txt`;
    }
    try {
      await sys.fs.writeText(path.join(DIR, name), '');
      await refresh();
      await open(name);
    } catch {
      setStatus(t('notes.createFailed'));
    }
  };

  const remove = async (): Promise<void> => {
    const name = currentRef.current;
    if (!name) return;
    const answer = await sys.dialog.message({
      title: t('notes.delete'),
      message: t('fm.deleteOne').replace('{name}', name),
      buttons: [t('fm.cancel'), t('fm.delete')],
    });
    if (answer !== 1) return;
    try {
      await sys.fs.unlink(path.join(DIR, name));
      setCurrent(null);
      setText('');
      setDirty(false);
      setStatus('');
      void sys.win.setTitle('备忘录');
      await refresh();
    } catch {
      setStatus(t('notes.deleteFailed'));
    }
  };

  useEffect(() => {
    void (async () => {
      try {
        await sys.fs.mkdir(DIR);
      } catch {
        // Already there.
      }
      await refresh();
    })();
    void sys.win.setTitle('备忘录');
    void sys.fs.watch(DIR);
    const stop = sys.on('fs.change', (data) => {
      if ((data as { dir?: string } | undefined)?.dir === DIR) void refresh();
    });
    return () => {
      stop();
      void sys.fs.unwatch(DIR);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    updateTitle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, dirty]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing) return;
      if ((event.ctrlKey || event.metaKey) && event.code === 'KeyS') {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="notes">
      <div className="notes-sidebar">
        <div className="notes-toolbar">
          <button type="button" onClick={() => void create()}>
            {t('notes.new')}
          </button>
          <button type="button" onClick={startRename} disabled={!current}>
            {t('fm.rename')}
          </button>
          <button type="button" onClick={() => void remove()} disabled={!current}>
            {t('fm.delete')}
          </button>
        </div>
        <div className="notes-search">
          <input
            ref={searchRef}
            className="notes-search-input"
            placeholder={t('notes.search')}
            value={query}
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                setQuery('');
                event.currentTarget.blur();
              }
            }}
          />
        </div>
        <div className="notes-list">
          {(query.trim() === '' ? notes : notes.filter((note) => note.name.toLowerCase().includes(query.trim().toLowerCase()) || matches.has(note.name))).length === 0 ? (
            <div className="notes-empty">{query.trim() === '' ? t('notes.empty') : t('notes.noMatch')}</div>
          ) : (
            (query.trim() === '' ? notes : notes.filter((note) => note.name.toLowerCase().includes(query.trim().toLowerCase()) || matches.has(note.name))).map((note) => (
              <div key={note.name} className={`notes-row${pinned.includes(note.name) ? ' is-pinned' : ''}`}>
              <button
                type="button"
                className={`notes-item${note.name === current ? ' is-active' : ''}`}
                onClick={() => void open(note.name)}
              >
                {renaming?.original === note.name ? (
                  <input
                    ref={renameRef}
                    className="notes-rename"
                    value={renaming.value}
                    onChange={(event) => setRenaming({ ...renaming, value: event.target.value })}
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing) return;
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void commitRename();
                      } else if (event.key === 'Escape') {
                        event.preventDefault();
                        setRenaming(null);
                      }
                    }}
                    onBlur={() => void commitRename()}
                  />
                ) : (
                  <span className="notes-name">{note.name}</span>
                )}
                {previews[note.name] ? <span className="notes-preview">{previews[note.name]}</span> : null}
                <span className="notes-size">{note.size} B</span>
              </button>
              <button
                type="button"
                className={`notes-pin${pinned.includes(note.name) ? ' is-on' : ''}`}
                title={t('notes.pin')}
                aria-pressed={pinned.includes(note.name)}
                onClick={(event) => {
                  event.stopPropagation();
                  togglePin(note.name);
                }}
              >
                {pinned.includes(note.name) ? '★' : '☆'}
              </button>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="notes-editor">
        {current ? (
          <>
            <div className="notes-header">
              <span className="notes-title">{current}</span>
              <span className="notes-font">
                <button
                  type="button"
                  className="notes-font-button"
                  onClick={() => setFontSize((value) => Math.max(11, value - 1))}
                  title={t('notes.fontSmaller')}
                  disabled={fontSize <= 11}
                >
                  A−
                </button>
                <span className="notes-font-value">{fontSize}</span>
                <button
                  type="button"
                  className="notes-font-button"
                  onClick={() => setFontSize((value) => Math.min(20, value + 1))}
                  title={t('notes.fontLarger')}
                  disabled={fontSize >= 20}
                >
                  A+
                </button>
              </span>
              <span className="notes-status">{status || (dirty ? t('notes.unsaved') : t('notes.saved'))}</span>
              <button
                type="button"
                className={`notes-save${pinned.includes(current) ? ' notes-pinned-on' : ''}`}
                onClick={() => togglePin(current)}
                title={t('notes.pin')}
              >
                {pinned.includes(current) ? '★' : '☆'}
              </button>
              <button type="button" className="notes-save notes-export" onClick={() => void exportNote()}>
                {t('notes.export')}
              </button>
              <button type="button" className="notes-save" onClick={() => void save()} disabled={!dirty}>
                {t('agent.save')}
              </button>
            </div>
            <textarea
              ref={textareaRef}
              className="notes-text"
              style={{ fontSize }}
              value={text}
              spellCheck={false}
              onChange={(event) => {
                setText(event.target.value);
                setDirty(true);
                setStatus('');
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if ((event.ctrlKey || event.metaKey) && event.code === 'KeyS') {
                  event.preventDefault();
                  void save();
                }
              }}
            />
          </>
        ) : (
          <div className="notes-placeholder">
            <div>{t('notes.pick')}</div>
            <button type="button" onClick={() => void create()}>
              {t('notes.newNote')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
