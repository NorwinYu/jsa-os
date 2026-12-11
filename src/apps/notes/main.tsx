import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { path, sys } from '@js-anything/sdk';
import './style.css';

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
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }));
      setNotes(list);
    } catch {
      setNotes([]);
    }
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
      setStatus('无法打开这个备忘录');
    }
  };

  const save = async (): Promise<void> => {
    const name = currentRef.current;
    if (!name) return;
    try {
      await sys.fs.writeText(path.join(DIR, name), textRef.current);
      setDirty(false);
      dirtyRef.current = false;
      setStatus('已保存');
      updateTitle();
      await refresh();
    } catch {
      setStatus('保存失败');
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
      setStatus(`已导出到 ${chosen}`);
    } catch {
      setStatus('导出失败');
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
      setStatus('重命名失败（可能已存在同名备忘录）');
    }
  };

  const create = async (): Promise<void> => {
    let index = 1;
    let name = '新建备忘录.txt';
    while (notes.some((note) => note.name === name)) {
      index += 1;
      name = `新建备忘录 ${index}.txt`;
    }
    try {
      await sys.fs.writeText(path.join(DIR, name), '');
      await refresh();
      await open(name);
    } catch {
      setStatus('无法新建备忘录');
    }
  };

  const remove = async (): Promise<void> => {
    const name = currentRef.current;
    if (!name) return;
    const answer = await sys.dialog.message({
      title: '删除备忘录',
      message: `要删除“${name}”吗？`,
      buttons: ['取消', '删除'],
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
      setStatus('删除失败');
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
            新建
          </button>
          <button type="button" onClick={startRename} disabled={!current}>
            重命名
          </button>
          <button type="button" onClick={() => void remove()} disabled={!current}>
            删除
          </button>
        </div>
        <div className="notes-search">
          <input
            ref={searchRef}
            className="notes-search-input"
            placeholder="搜索备忘录（Ctrl+F）"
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
            <div className="notes-empty">{query.trim() === '' ? '还没有备忘录' : '没有匹配的备忘录'}</div>
          ) : (
            (query.trim() === '' ? notes : notes.filter((note) => note.name.toLowerCase().includes(query.trim().toLowerCase()) || matches.has(note.name))).map((note) => (
              <button
                key={note.name}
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
                <span className="notes-size">{note.size} B</span>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="notes-editor">
        {current ? (
          <>
            <div className="notes-header">
              <span className="notes-title">{current}</span>
              <span className="notes-status">{status || (dirty ? '未保存' : '已保存')}</span>
              <button type="button" className="notes-save notes-export" onClick={() => void exportNote()}>
                导出
              </button>
              <button type="button" className="notes-save" onClick={() => void save()} disabled={!dirty}>
                保存
              </button>
            </div>
            <textarea
              ref={textareaRef}
              className="notes-text"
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
            <div>选择左边的备忘录，或者新建一个</div>
            <button type="button" onClick={() => void create()}>
              新建备忘录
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
