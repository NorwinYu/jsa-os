import { useEffect, useMemo, useRef, useState } from 'react';
import { documentLanguage, tr } from '../../shared/i18n';
import { createRoot } from 'react-dom/client';
import { path, sys, SysError } from '@js-anything/sdk';
import './style.css';

const MAX_SIZE = 2 * 1024 * 1024;
const t = (key: string): string => tr(documentLanguage(), key);

const RECENT_FILE = '/home/最近文档.json';
const RECENT_LIMIT = 8;

const EXTENSIONS = ['.txt', '.md', '.json'];

const ERROR_TEXT: Record<string, string> = {
  ENOENT: t('fm.notFound'),
  EACCES: t('fm.noAccess'),
  ENOSPC: t('fm.noSpace'),
  EISDIR: t('fm.isDir'),
  ENAMETOOLONG: t('fm.nameTooLong'),
};

function describe(err: unknown): string {
  if (err instanceof SysError) return `${ERROR_TEXT[err.code] ?? t('fm.failed')}${documentLanguage() === 'en' ? ' (' + err.code + ')' : '（' + err.code + '）'}`;
  return t('fm.failed');
}

const startDirOf = (target: string | null): string =>
  target ? path.dirname(target) : '/home/文档';

const sizeLabel = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;

function App() {
  const [value, setValue] = useState('');
  const [current, setCurrent] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [caret, setCaret] = useState({ line: 1, column: 1 });
  const [busy, setBusy] = useState(false);
  const [bom, setBom] = useState(false);
  const [showLines, setShowLines] = useState(true);
  const [lastDir, setLastDir] = useState('/home/文档');
  const [wordWrap, setWordWrap] = useState(true);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const undoStack = useRef<string[]>([]);
  const redoStack = useRef<string[]>([]);
  const lastPush = useRef(0);

  const snapshot = (): void => {
    const now = Date.now();
    if (now - lastPush.current < 400 && undoStack.current.length > 0) return;
    lastPush.current = now;
    undoStack.current = [...undoStack.current.slice(-99), valueRef.current];
    redoStack.current = [];
    setCanUndo(true);
    setCanRedo(false);
  };

  const undo = (): void => {
    const previous = undoStack.current.pop();
    if (previous === undefined) return;
    redoStack.current = [...redoStack.current, value];
    setValue(previous);
    setDirty(true);
    setCanUndo(undoStack.current.length > 0);
    setCanRedo(true);
  };

  const redo = (): void => {
    const next = redoStack.current.pop();
    if (next === undefined) return;
    undoStack.current = [...undoStack.current, value];
    setValue(next);
    setDirty(true);
    setCanRedo(redoStack.current.length > 0);
    setCanUndo(true);
  };
  const gutterRef = useRef<HTMLDivElement>(null);
  const prefsLoaded = useRef(false);

  useEffect(() => {
    void (async () => {
      try {
        const raw = JSON.parse(await sys.fs.readText('/home/.textedit.json')) as Partial<{
          showLines: boolean;
          lastDir: string;
          wordWrap: boolean;
        }>;
        if (typeof raw.showLines === 'boolean') setShowLines(raw.showLines);
        if (typeof raw.lastDir === 'string' && raw.lastDir.startsWith('/')) setLastDir(raw.lastDir);
        if (typeof raw.wordWrap === 'boolean') setWordWrap(raw.wordWrap);
      } catch {
        // First run.
      } finally {
        prefsLoaded.current = true;
      }
    })();
  }, []);

  useEffect(() => {
    if (!prefsLoaded.current) return;
    void sys.fs.writeText('/home/.textedit.json', JSON.stringify({ showLines, lastDir, wordWrap }, null, 2)).catch(() => undefined);
  }, [showLines, lastDir, wordWrap]);
  const [recent, setRecent] = useState<string[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [showReplace, setShowReplace] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [matchIndex, setMatchIndex] = useState(0);
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const findRef = useRef<HTMLInputElement>(null);

  const valueRef = useRef(value);
  const pathRef = useRef(current);
  const dirtyRef = useRef(dirty);
  const busyRef = useRef(busy);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  valueRef.current = value;
  pathRef.current = current;
  dirtyRef.current = dirty;
  busyRef.current = busy;

  const title = (target: string | null, edited: boolean): void => {
    const base = target ? path.basename(target) : t('paint.untitled');
    void sys.win.setTitle(base + (edited ? t('paint.edited') : ''));
  };

  useEffect(() => {
    title(current, dirty);
  }, [current, dirty]);

  const showError = (err: unknown): void => {
    void sys.dialog.message({ title: t('fm.failed'), message: describe(err), kind: 'error' });
  };

  const matches = useMemo(() => {
    if (findText === '') return [];
    const haystack = matchCase ? value : value.toLowerCase();
    const needle = matchCase ? findText : findText.toLowerCase();
    const isWord = (char: string | undefined): boolean => char !== undefined && /[A-Za-z0-9_]/.test(char);
    const found: number[] = [];
    let at = haystack.indexOf(needle);
    while (at >= 0) {
      const before = haystack[at - 1];
      const after = haystack[at + needle.length];
      if (!wholeWord || (!isWord(before) && !isWord(after))) found.push(at);
      at = haystack.indexOf(needle, at + Math.max(1, needle.length));
    }
    return found;
  }, [value, findText, matchCase, wholeWord]);

  const activeMatch = matches.length === 0 ? -1 : Math.min(matchIndex, matches.length - 1);

  useEffect(() => {
    if (!findOpen || activeMatch < 0) return;
    const area = areaRef.current;
    const start = matches[activeMatch];
    if (!area || start === undefined) return;
    area.focus();
    area.setSelectionRange(start, start + findText.length);
    findRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findOpen, findText, matchIndex, matches]);

  const openFind = (withReplace: boolean): void => {
    setFindOpen(true);
    setShowReplace(withReplace);
    requestAnimationFrame(() => {
      findRef.current?.focus();
      findRef.current?.select();
    });
  };

  const stepMatch = (delta: number): void => {
    if (matches.length === 0) return;
    setMatchIndex((index) => (index + delta + matches.length) % matches.length);
  };

  const replaceCurrent = (): void => {
    if (activeMatch < 0) return;
    const start = matches[activeMatch];
    if (start === undefined) return;
    const next = value.slice(0, start) + replaceText + value.slice(start + findText.length);
    setValue(next);
    setDirty(true);
    setMatchIndex(0);
  };

  const replaceAll = (): void => {
    if (findText === '') return;
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(wholeWord ? `\\b${escaped}\\b` : escaped, matchCase ? 'g' : 'gi');
    setValue(value.replace(pattern, replaceText));
    setDirty(true);
    setMatchIndex(0);
  };

  const forget = (target: string): void => {
    setRecent((previous) => {
      const next = previous.filter((item) => item !== target);
      void sys.fs.writeText(RECENT_FILE, JSON.stringify(next, null, 2)).catch(() => {});
      return next;
    });
  };

  const clearRecent = (): void => {
    setRecent([]);
    setMenuOpen(false);
    void sys.fs.writeText(RECENT_FILE, JSON.stringify([], null, 2)).catch(() => {});
  };

  const remember = (target: string): void => {
    setRecent((previous) => {
      const next = [target, ...previous.filter((item) => item !== target)].slice(0, RECENT_LIMIT);
      void sys.fs.writeText(RECENT_FILE, JSON.stringify(next, null, 2)).catch(() => {});
      return next;
    });
  };

  /** The editor keeps a read descriptor open while the file is loaded, like a real editor. */
  const fdRef = useRef<{ path: string; fd: number } | null>(null);

  const releaseHandle = async (): Promise<void> => {
    const handle = fdRef.current;
    fdRef.current = null;
    if (handle) await sys.fs.close(handle.fd).catch(() => undefined);
  };

  const holdHandle = async (target: string): Promise<void> => {
    await releaseHandle();
    const fd = await sys.fs.open(target, 'r');
    fdRef.current = { path: target, fd };
  };

  const load = async (target: string): Promise<void> => {
    try {
      const stat = await sys.fs.stat(target);
      if (stat.type === 'dir') {
        await sys.dialog.message({ title: t('fm.cannotOpen'), message: t('te.notAFile'), kind: 'warning' });
        return;
      }
      if (stat.size > MAX_SIZE) {
        await sys.dialog.message({ title: t('te.fileTooLarge'), message: t('te.fileTooLargeOpen'), kind: 'warning' });
        return;
      }
      await holdHandle(target);
      const handle = fdRef.current;
      const bytes =
        stat.size > 0 && handle
          ? await sys.fs.read(handle.fd, stat.size, 0)
          : new Uint8Array();
      const text = new TextDecoder().decode(bytes);
      setBom(bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf);
      setValue(text);
      undoStack.current = [];
      redoStack.current = [];
      setCanUndo(false);
      setCanRedo(false);
      setCurrent(target);
      setDirty(false);
      setCaret({ line: 1, column: 1 });
      setLastDir(path.dirname(target));
      remember(target);
    } catch (err) {
      showError(err);
    }
  };

  useEffect(() => {
    return () => {
      void releaseHandle();
    };
  }, []);

  useEffect(() => {
    const initial = sys.args[0];
    if (initial) void load(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveTo = async (target: string): Promise<boolean> => {
    try {
      await sys.fs.writeText(target, valueRef.current);
      await holdHandle(target);
      setCurrent(target);
      setDirty(false);
      setLastDir(path.dirname(target));
      remember(target);
      return true;
    } catch (err) {
      if (err instanceof SysError && err.code === 'ENOSPC') {
        await sys.dialog.message({ title: t('paint.diskFull'), message: t('paint.noSpace'), kind: 'error' });
        return false;
      }
      showError(err);
      return false;
    }
  };

  const saveAs = async (): Promise<boolean> => {
    if (busyRef.current) return false;
    setBusy(true);
    try {
      const chosen = await sys.dialog.saveFile({
        defaultName: current ? path.basename(current) : `${t('paint.untitled')}.txt`,
        extensions: EXTENSIONS,
        startDir: startDirOf(pathRef.current) === '/home/文档' ? lastDir : startDirOf(pathRef.current),
      });
      if (!chosen) return false;
      return await saveTo(chosen);
    } finally {
      setBusy(false);
    }
  };

  const save = async (): Promise<boolean> => {
    const target = pathRef.current;
    if (!target) return saveAs();
    return saveTo(target);
  };

  const confirmDiscard = async (): Promise<boolean> => {
    if (!dirtyRef.current) return true;
    const name = pathRef.current ? path.basename(pathRef.current) : t('paint.untitled');
    const choice = await sys.dialog.message({
      title: t('paint.savePrompt').replace('{name}', name),
      message: t('paint.loseChanges'),
      buttons: [t('fm.cancel'), t('paint.dontSave'), t('agent.save')],
    });
    if (choice === 0) return false;
    if (choice === 2) return save();
    return true;
  };

  const openRecent = async (target: string): Promise<void> => {
    setMenuOpen(false);
    if (busyRef.current) return;
    if (target === pathRef.current) return;
    if (!(await confirmDiscard())) return;
    setBusy(true);
    try {
      await load(target);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void (async () => {
      try {
        const text = await sys.fs.readText(RECENT_FILE);
        const parsed = JSON.parse(text) as unknown;
        if (Array.isArray(parsed)) {
          setRecent(parsed.filter((item): item is string => typeof item === 'string' && item.startsWith('/')).slice(0, RECENT_LIMIT));
        }
      } catch {
        // No recent list yet.
      }
    })();
  }, []);

  const openFile = async (): Promise<void> => {
    if (busyRef.current) return;
    if (!(await confirmDiscard())) return;
    setBusy(true);
    try {
      const chosen = await sys.dialog.openFile({
        extensions: EXTENSIONS,
        startDir: startDirOf(pathRef.current) === '/home/文档' ? lastDir : startDirOf(pathRef.current),
      });
      if (chosen) await load(chosen);
    } finally {
      setBusy(false);
    }
  };

  // Close requests come from the red button and from the Dock menu.
  useEffect(() => {
    return sys.on('win.closeRequest', async () => {
      if (!(await confirmDiscard())) return;
      await sys.proc.exit(0);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateCaret = (area: HTMLTextAreaElement): void => {
    const before = area.value.slice(0, area.selectionStart);
    const line = before.split('\n').length;
    const column = area.selectionStart - before.lastIndexOf('\n');
    setCaret({ line, column });
  };

  return (
    <div className="te">
      <div className="te-toolbar">
        <button type="button" className="te-button" onClick={() => void openFile()}>
          {t('te.open')}
        </button>
        <button type="button" className="te-button" onClick={() => void save()}>
          {t('te.save')}
        </button>
        <button type="button" className="te-button" onClick={() => void saveAs()}>
          {t('te.saveAs')}
        </button>
        <button type="button" className="te-button" onClick={() => openFind(false)}>
          {t('te.find')}
        </button>
        <button type="button" className="te-button" onClick={undo} disabled={!canUndo}>
          {t('te.undo')}
        </button>
        <button type="button" className="te-button" onClick={redo} disabled={!canRedo}>
          {t('te.redo')}
        </button>
        <button
          type="button"
          className={`te-button${wordWrap ? ' is-on' : ''}`}
          onClick={() => setWordWrap((value) => !value)}
          title={t('te.wordWrap')}
          aria-pressed={wordWrap}
        >
          {t('te.wordWrap')}
        </button>
        <button
          type="button"
          className={`te-button${showLines ? ' is-on' : ''}`}
          onClick={() => setShowLines((value) => !value)}
          title={t('te.lineNumbers')}
          aria-pressed={showLines}
        >
          {t('te.lineNumbers')}
        </button>
        <div className="te-menu-wrap">
          <button type="button" className="te-button" onClick={() => setMenuOpen((open) => !open)}>
            {t('te.recent')}
          </button>
          {menuOpen ? (
            <>
              <div className="te-menu-backdrop" onClick={() => setMenuOpen(false)} />
              <div className="te-menu">
                {recent.length > 0 ? (
                  <div className="te-menu-head">
                    <span>{recent.length} {t('te.files')}</span>
                    <button type="button" className="te-menu-clear" onClick={clearRecent}>
                      {t('te.clearRecent')}
                    </button>
                  </div>
                ) : null}
                {recent.length === 0 ? (
                  <div className="te-menu-empty">{t('te.noRecent')}</div>
                ) : (
                  recent.map((target) => (
                    <div key={target} className="te-menu-row">
                      <button
                        type="button"
                        className="te-menu-item"
                        title={target}
                        onClick={() => void openRecent(target)}
                      >
                        <span className="te-menu-name">{path.basename(target)}</span>
                        <span className="te-menu-path">{target}</span>
                      </button>
                      <button
                        type="button"
                        className="te-menu-remove"
                        title={t('te.removeRecent')}
                        aria-label={t('te.removeRecent')}
                        onClick={(event) => {
                          event.stopPropagation();
                          forget(target);
                        }}
                      >
                        ×
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : null}
        </div>
        <span className="te-path">{current ?? t('paint.untitled')}</span>
      </div>

      {findOpen ? (
        <div className="te-find">
          <div className="te-find-row">
            <input
              ref={findRef}
              className="te-find-input"
              placeholder={t('te.find')}
              value={findText}
              spellCheck={false}
              onChange={(event) => {
                setFindText(event.target.value);
                setMatchIndex(0);
              }}
                onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  stepMatch(event.shiftKey ? -1 : 1);
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  setFindOpen(false);
                  areaRef.current?.focus();
                }
              }}
            />
            <button
              type="button"
              className={`te-find-button te-find-flag${matchCase ? ' is-on' : ''}`}
              title={t('te.matchCase')}
              aria-pressed={matchCase}
              onClick={() => {
                setMatchCase((on) => !on);
                setMatchIndex(0);
              }}
            >
              Aa
            </button>
            <button
              type="button"
              className={`te-find-button te-find-flag${wholeWord ? ' is-on' : ''}`}
              title={t('te.wholeWord')}
              aria-pressed={wholeWord}
              onClick={() => {
                setWholeWord((on) => !on);
                setMatchIndex(0);
              }}
            >
              ab
            </button>
            <span className="te-find-count">
              {findText === '' ? '' : `${matches.length === 0 ? 0 : activeMatch + 1}/${matches.length}`}
            </span>
            <button type="button" className="te-find-button" onClick={() => stepMatch(-1)} disabled={matches.length === 0} aria-label={t('pv.prev')}>
              ‹
            </button>
            <button type="button" className="te-find-button" onClick={() => stepMatch(1)} disabled={matches.length === 0} aria-label={t('pv.next')}>
              ›
            </button>
            <button type="button" className="te-find-button" onClick={() => setShowReplace((open) => !open)}>
              {t('te.replace')}
            </button>
            <button type="button" className="te-find-button" onClick={() => setFindOpen(false)}>
              {t('te.done')}
            </button>
          </div>
          {showReplace ? (
            <div className="te-find-row">
              <input
                className="te-find-input"
                placeholder={t('te.replaceWith')}
                value={replaceText}
                spellCheck={false}
                onChange={(event) => setReplaceText(event.target.value)}
                  onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    replaceCurrent();
                  }
                }}
              />
              <button type="button" className="te-find-button" onClick={replaceCurrent} disabled={activeMatch < 0}>
                {t('te.replace')}
              </button>
              <button type="button" className="te-find-button" onClick={replaceAll} disabled={matches.length === 0}>
                {t('te.replaceAll')}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="te-body">
        {showLines ? (
          <div className="te-gutter" ref={gutterRef} aria-hidden="true">
            {Array.from({ length: value.split('\n').length }, (_, index) => (
              <div key={index}>{index + 1}</div>
            ))}
          </div>
        ) : null}
        <textarea
          ref={areaRef}
          className="te-area"
          onScroll={(event) => {
            if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop;
          }}
        value={value}
        spellCheck={false}
        wrap={wordWrap ? 'soft' : 'off'}
        onChange={(event) => {
          snapshot();
          setValue(event.target.value);
          setDirty(true);
          updateCaret(event.target);
        }}
          onSelect={(event) => updateCaret(event.currentTarget)}
        onClick={(event) => updateCaret(event.currentTarget)}
        onCopy={(event) => {
          const area = event.currentTarget;
          const chosen = area.value.slice(area.selectionStart, area.selectionEnd);
          if (chosen) void sys.clipboard.write(chosen).catch(() => undefined);
        }}
        onCut={(event) => {
          const area = event.currentTarget;
          const chosen = area.value.slice(area.selectionStart, area.selectionEnd);
          if (chosen) void sys.clipboard.write(chosen).catch(() => undefined);
        }}
          onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          const modifier = event.ctrlKey || event.metaKey;

          if (modifier && event.code === 'KeyZ') {
            event.preventDefault();
            if (event.shiftKey) redo();
            else undo();
            return;
          }
          if (modifier && event.code === 'KeyY') {
            event.preventDefault();
            redo();
            return;
          }
          if (modifier && event.code === 'KeyS') {
            event.preventDefault();
            void save();
            return;
          }
          if (modifier && event.code === 'KeyO') {
            event.preventDefault();
            void openFile();
            return;
          }
          if (event.key === 'Tab') {
            event.preventDefault();
            const area = event.currentTarget;
            const start = area.selectionStart;
            const end = area.selectionEnd;
            const next = value.slice(0, start) + '\t' + value.slice(end);
            setValue(next);
            setDirty(true);
            requestAnimationFrame(() => {
              area.selectionStart = start + 1;
              area.selectionEnd = start + 1;
              updateCaret(area);
            });
          }
        }}
        />
      </div>

      <div className="te-status">
        <span>
          {t('te.lineColumn').replace('{line}', String(caret.line)).replace('{column}', String(caret.column))}
        </span>
        <span>{value.length} {t('te.characters')}</span>
        <span className="te-size">{sizeLabel(new TextEncoder().encode(value).length)}</span>
        <span className="te-status-spacer" />
        <span className="te-encoding">
          UTF-8{bom ? ' BOM' : ''}
        </span>
        <button
          type="button"
          className="te-eol"
          title={t('te.convertEol')}
          onClick={() => {
            const crlf = value.includes('\r\n');
            setValue(crlf ? value.replace(/\r\n/g, '\n') : value.replace(/\n/g, '\r\n'));
            setDirty(true);
          }}
        >
          {value.includes('\r\n') ? 'CRLF' : 'LF'}
        </button>
        <span>{dirty ? t('te.edited') : t('te.saved')}</span>
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
