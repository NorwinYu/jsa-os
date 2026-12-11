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

  const currentRef = useRef(current);
  currentRef.current = current;
  const textRef = useRef(text);
  textRef.current = text;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const textareaRef = useRef<HTMLTextAreaElement>(null);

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
          <button type="button" onClick={() => void remove()} disabled={!current}>
            删除
          </button>
        </div>
        <div className="notes-list">
          {notes.length === 0 ? (
            <div className="notes-empty">还没有备忘录</div>
          ) : (
            notes.map((note) => (
              <button
                key={note.name}
                type="button"
                className={`notes-item${note.name === current ? ' is-active' : ''}`}
                onClick={() => void open(note.name)}
              >
                <span className="notes-name">{note.name}</span>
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
