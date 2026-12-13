import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import { HtmlView } from './html';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

interface Link {
  href: string;
  label: string;
}

interface Page {
  title: string;
  text: string;
  html: string;
  plain: boolean;
  links: Link[];
  source: string;
  status: string;
  error: string;
  bytes: number;
}

const START_PAGE = `<!doctype html>
<html><head><title>JS Anything 起始页</title></head>
<body>
  <h1>JS Anything 起始页</h1>
  <p>这是一个跑在模拟系统里的浏览器：本地页面通过文件系统读取，网络页面通过内核 net.fetch 抓取。</p>
  <p>地址栏支持：</p>
  <ul>
    <li><code>jsa:///home/欢迎.txt</code> —— 读取虚拟磁盘上的文件</li>
    <li><code>https://…</code> —— 经内核抓取（目标站点需要允许跨域）</li>
  </ul>
  <p>试试下面的链接：</p>
  <ul>
    <li><a href="jsa:///home/文档/欢迎.txt">/home/文档/欢迎.txt</a></li>
    <li><a href="jsa:///home/文档">/home/文档</a></li>
  </ul>
</body></html>`;

const DEMO_PAGE = `<!doctype html>
<html><head><title>示例页面 · JS Anything</title></head>
<body>
  <h1>这是一个本地页面</h1>
  <p>它由浏览器写入虚拟磁盘 <code>/home/示例.html</code>，再从文件系统读回来渲染。</p>
  <h2>链接</h2>
  <p><a href="jsa:///home/文档/欢迎.txt">打开欢迎.txt</a> · <a href="jsa://start">回到起始页</a></p>
</body></html>`;

const decode = (text: string): string =>
  text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

const render = (html: string): { title: string; text: string; links: Link[] } => {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? '';
  const links: Link[] = [];
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = decode((match[2] ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    links.push({ href: match[1] ?? '', label: label || (match[1] ?? '') });
  }
  const body = html
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|pre)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '');
  const text = decode(body)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title: decode(title) || '未命名页面', text, links };
};

function App(): React.ReactElement {
  const [url, setUrl] = useState('jsa://start');
  const [page, setPage] = useState<Page | null>(null);
  const [busy, setBusy] = useState(false);
  const history = useRef<string[]>([]);
  const index = useRef(-1);
  const [bookmarks, setBookmarks] = useState<{ url: string; title: string }[]>([]);
  const [editingBookmark, setEditingBookmark] = useState<{ url: string; value: string } | null>(null);
  const [recent, setRecent] = useState<{ url: string; title: string; at: number }[]>([]);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findIndex, setFindIndex] = useState(0);
  const [listing, setListing] = useState<{ path: string; entries: { name: string; type: string; size: number; mtime: number }[] } | null>(null);
  const findRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void (async () => {
      try {
        const raw = JSON.parse(await sys.fs.readText('/home/.browser-bookmarks.json')) as { url?: string; title?: string }[];
        if (Array.isArray(raw)) {
          setBookmarks(raw.filter((item) => typeof item.url === 'string').map((item) => ({ url: item.url as string, title: typeof item.title === 'string' ? item.title : item.url as string })).slice(0, 40));
        }
      } catch {
        // No bookmarks yet.
      }
      try {
        const raw = JSON.parse(await sys.fs.readText('/home/.browser-history.json')) as { url?: string; title?: string; at?: number }[];
        if (Array.isArray(raw)) {
          setRecent(
            raw
              .filter((item) => typeof item.url === 'string')
              .map((item) => ({ url: item.url as string, title: typeof item.title === 'string' ? item.title : item.url as string, at: typeof item.at === 'number' ? item.at : Date.now() }))
              .slice(0, 30),
          );
        }
      } catch {
        // No history yet.
      }
    })();
  }, []);

  const saveBookmarks = (next: { url: string; title: string }[]): void => {
    setBookmarks(next);
    void sys.fs.writeText('/home/.browser-bookmarks.json', JSON.stringify(next, null, 2)).catch(() => undefined);
  };

  const saveRecent = (next: { url: string; title: string; at: number }[]): void => {
    setRecent(next);
    void sys.fs.writeText('/home/.browser-history.json', JSON.stringify(next, null, 2)).catch(() => undefined);
  };

  const forgetRecent = (target: string): void => {
    saveRecent(recent.filter((item) => item.url !== target));
  };

  const remember = (target: string, pageTitle: string): void => {
    setRecent((previous) => {
      const next = [{ url: target, title: pageTitle, at: Date.now() }, ...previous.filter((item) => item.url !== target)].slice(0, 30);
      void sys.fs.writeText('/home/.browser-history.json', JSON.stringify(next, null, 2)).catch(() => undefined);
      return next;
    });
  };

  const findMatches = (text: string, needle: string): { before: string; match: string }[] => {
    const segments: { before: string; match: string }[] = [];
    if (needle === '') return segments;
    const lower = text.toLowerCase();
    const target = needle.toLowerCase();
    let at = lower.indexOf(target);
    let cursor = 0;
    while (at >= 0) {
      segments.push({ before: text.slice(cursor, at), match: text.slice(at, at + needle.length) });
      cursor = at + needle.length;
      at = lower.indexOf(target, cursor);
    }
    if (cursor < text.length) segments.push({ before: text.slice(cursor), match: '' });
    return segments;
  };

  const toggleBookmark = (): void => {
    if (url === 'jsa://start') return;
    const exists = bookmarks.some((item) => item.url === url);
    if (exists) {
      saveBookmarks(bookmarks.filter((item) => item.url !== url));
      return;
    }
    saveBookmarks([{ url, title: page?.title ?? url }, ...bookmarks].slice(0, 40));
  };

  const navigate = async (raw: string, record = true): Promise<void> => {
    const target = raw.trim();
    if (target === '') return;
    setBusy(true);
    setPage(null);
    setListing(null);
    let html = '';
    let plain = false;
    let source = '';
    let status = '';
    let error = '';
    try {
      if (target === 'jsa://start') {
        html = START_PAGE;
        plain = false;
        source = t('browser.local');
        status = 'jsa://start';
      } else if (target.startsWith('jsa://') || target.startsWith('/')) {
        let path = target.startsWith('jsa://') ? target.slice('jsa://'.length) : target;
        if (!path.startsWith('/')) path = `/${path}`;
        const stat = await sys.fs.stat(path);
        if (stat.type === 'dir') {
          const entries = await sys.fs.readdir(path);
          const sorted = [...entries].sort((a, b) =>
            a.type === b.type ? a.name.localeCompare(b.name, 'zh-Hans-CN') : a.type === 'dir' ? -1 : 1,
          );
          setListing({ path, entries: sorted });
          setUrl(target);
          setBusy(false);
          return;
        } else {
          html = await sys.fs.readText(path);
          plain = !/<[a-z!/]/i.test(html);
        }
        source = t('browser.local');
        status = path;
      } else {
        const response = await sys.net.fetch({ url: target, timeoutMs: 12000 });
        status = `${response.status}`;
        if (response.status >= 400) throw new Error(`HTTP ${response.status}`);
        html = response.body;
        plain = !/<[a-z!/]/i.test(html);
        source = t('browser.network');
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      if (target.startsWith('http')) error += ` · ${t('browser.corsHint')}`;
      html = `<html><head><title>${t('browser.errorTitle')}</title></head><body><h1>${t('browser.errorTitle')}</h1><p>${error}</p></body></html>`;
    }
    const rendered = render(html);
    setPage({
      ...rendered,
      html,
      plain,
      source,
      status,
      error,
      bytes: new TextEncoder().encode(html).length,
    });
    setUrl(target);
    setBusy(false);
    if (target !== 'jsa://start' && !error) remember(target, rendered.title);
    if (record) {
      history.current = [...history.current.slice(0, index.current + 1), target];
      index.current = history.current.length - 1;
    }
  };

  useEffect(() => {
    void navigate(sys.args[0] ?? 'jsa://start');
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setFindOpen(true);
        requestAnimationFrame(() => findRef.current?.select());
        return;
      }
      if (event.key === 'Escape' && findOpen) {
        event.preventDefault();
        setFindOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [findOpen]);

  const back = (): void => {
    if (index.current <= 0) return;
    index.current -= 1;
    void navigate(history.current[index.current] ?? 'jsa://start', false);
  };

  const forward = (): void => {
    if (index.current >= history.current.length - 1) return;
    index.current += 1;
    void navigate(history.current[index.current] ?? 'jsa://start', false);
  };

  const createDemo = async (): Promise<void> => {
    await sys.fs.writeText('/home/示例.html', DEMO_PAGE);
    await navigate('jsa:///home/示例.html');
  };

  return (
    <div className="browser">
      <div className="browser-bar">
        <button type="button" className="browser-nav" onClick={back} disabled={index.current <= 0} title={t('browser.back')}>
          ‹
        </button>
        <button
          type="button"
          className="browser-nav"
          onClick={forward}
          disabled={index.current >= history.current.length - 1}
          title={t('browser.forward')}
        >
          ›
        </button>
        <button
          type="button"
          className="browser-nav"
          onClick={() => void navigate(url)}
          title={t('browser.reload')}
        >
          ⟳
        </button>
        <input
          className="browser-url"
          value={url}
          spellCheck={false}
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void navigate(url);
          }}
        />
        <button type="button" className="browser-go" onClick={() => void navigate(url)}>
          {t('browser.go')}
        </button>
        <button
          type="button"
          className={`browser-go${bookmarks.some((item) => item.url === url) ? ' is-on' : ''}`}
          onClick={toggleBookmark}
          title={t('browser.bookmark')}
          aria-pressed={bookmarks.some((item) => item.url === url)}
        >
          ★
        </button>
        <button type="button" className="browser-go" onClick={() => void createDemo()} title={t('browser.demoTitle')}>
          {t('browser.demo')}
        </button>
      </div>

      {bookmarks.length > 0 ? (
        <div className="browser-bookmarks-bar">
          {bookmarks.slice(0, 8).map((item) => (
            <button
              type="button"
              key={item.url}
              className={`browser-bookmark-chip${item.url === url ? ' is-active' : ''}`}
              title={item.url}
              onClick={() => void navigate(item.url)}
            >
              <span className="browser-bookmark-dot" aria-hidden="true" />
              <span className="browser-bookmark-name">{item.title}</span>
            </button>
          ))}
        </div>
      ) : null}

      {findOpen ? (
        <div className="browser-find">
          <input
            ref={findRef}
            className="browser-find-input"
            value={findQuery}
            placeholder={t('browser.find')}
            onChange={(event) => {
              setFindQuery(event.target.value);
              setFindIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                const total = findMatches(page?.text ?? '', findQuery).filter((item) => item.match !== '').length;
                if (total > 0) setFindIndex((index) => (index + (event.shiftKey ? -1 : 1) + total) % total);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                setFindOpen(false);
              }
            }}
          />
          <span className="browser-find-count">
            {findQuery === ''
              ? ''
              : `${findMatches(page?.text ?? '', findQuery).filter((item) => item.match !== '').length === 0 ? 0 : findIndex + 1}/${
                  findMatches(page?.text ?? '', findQuery).filter((item) => item.match !== '').length
                }`}
          </span>
          <button type="button" className="browser-find-close" onClick={() => setFindOpen(false)} aria-label="close">
            ×
          </button>
        </div>
      ) : null}

      <div className="browser-page">
        {listing ? (
          <div className="browser-listing">
            <div className="browser-listing-head">{listing.path}</div>
            {listing.entries.map((entry) => (
              <button
                type="button"
                key={entry.name}
                className="browser-listing-row"
                onClick={() => void navigate(`${listing.path.replace(/\/$/, '')}/${entry.name}`)}
              >
                <span className="browser-listing-icon" aria-hidden="true">
                  {entry.type === 'dir' ? '▸' : '·'}
                </span>
                <span className="browser-listing-name">{entry.name}{entry.type === 'dir' ? '/' : ''}</span>
                <span className="browser-listing-size">{entry.type === 'dir' ? '—' : `${entry.size} B`}</span>
              </button>
            ))}
            {listing.entries.length === 0 ? <div className="browser-empty">{t('browser.emptyDir')}</div> : null}
          </div>
        ) : null}
        {busy ? <div className="browser-empty">{t('browser.loading')}</div> : null}
        {!busy && url === 'jsa://start' ? (
          <div className="browser-start">
            <div className="browser-start-section">
              <div className="browser-start-head">{t('browser.bookmarks')}</div>
              {bookmarks.length === 0 ? (
                <div className="browser-start-empty">{t('browser.noBookmarks')}</div>
              ) : (
                <div className="browser-grid">
                  {bookmarks.map((item) => (
                    <div key={item.url} className="browser-card">
                      {editingBookmark?.url === item.url ? (
                        <input
                          className="browser-card-edit"
                          value={editingBookmark.value}
                          autoFocus
                          onChange={(event) => setEditingBookmark({ url: item.url, value: event.target.value })}
                          onKeyDown={(event) => {
                            if (event.nativeEvent.isComposing) return;
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              const title = editingBookmark.value.trim();
                              if (title !== '') {
                                saveBookmarks(bookmarks.map((entry) => (entry.url === item.url ? { ...entry, title } : entry)));
                              }
                              setEditingBookmark(null);
                            } else if (event.key === 'Escape') {
                              event.preventDefault();
                              setEditingBookmark(null);
                            }
                          }}
                          onBlur={() => {
                            const title = editingBookmark.value.trim();
                            if (title !== '') {
                              saveBookmarks(bookmarks.map((entry) => (entry.url === item.url ? { ...entry, title } : entry)));
                            }
                            setEditingBookmark(null);
                          }}
                        />
                      ) : (
                        <button type="button" className="browser-card-open" onClick={() => void navigate(item.url)} title={item.url}>
                          <span className="browser-card-title">{item.title}</span>
                          <span className="browser-card-url">{item.url}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="browser-card-action"
                        title={t('browser.rename')}
                        aria-label={t('browser.rename')}
                        onClick={() => setEditingBookmark({ url: item.url, value: item.title })}
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        className="browser-card-action"
                        title={t('browser.pinTop')}
                        aria-label={t('browser.pinTop')}
                        disabled={bookmarks[0]?.url === item.url}
                        onClick={() => saveBookmarks([item, ...bookmarks.filter((entry) => entry.url !== item.url)])}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="browser-card-remove"
                        aria-label="remove"
                        onClick={() => saveBookmarks(bookmarks.filter((entry) => entry.url !== item.url))}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="browser-start-section">
              <div className="browser-start-head">
                {t('browser.recent')}
                {recent.length > 0 ? (
                  <button type="button" className="browser-clear-recent" onClick={() => saveRecent([])}>
                    {t('browser.clearRecent')}
                  </button>
                ) : null}
              </div>
              {recent.length === 0 ? (
                <div className="browser-start-empty">{t('browser.noRecent')}</div>
              ) : (
                <div className="browser-recent-list">
                  {recent.slice(0, 12).map((item) => (
                    <div key={item.url} className="browser-recent-item">
                      <button type="button" className="browser-recent-row" onClick={() => void navigate(item.url)}>
                        <span className="browser-recent-title">{item.title}</span>
                        <span className="browser-recent-url">{item.url}</span>
                        <span className="browser-recent-time">
                          {new Date(item.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false })}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="browser-recent-remove"
                        aria-label={t('browser.removeRecent')}
                        onClick={() => forgetRecent(item.url)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : !busy && page ? (
          <>
            <h1 className="browser-title">{page.title}</h1>
            {page.plain ? (
              <pre className="browser-text">
                {findOpen && findQuery !== '' && findMatches(page.text, findQuery).length > 0
                  ? (() => {
                      let matchNo = -1;
                      return findMatches(page.text, findQuery).map((segment, index) => {
                        if (segment.match === '') return <span key={`t-${index}`}>{segment.before}</span>;
                        matchNo += 1;
                        const current = matchNo === findIndex;
                        return (
                          <span key={`t-${index}`}>
                            {segment.before}
                            <mark className={`browser-hit${current ? ' is-current' : ''}`}>{segment.match}</mark>
                          </span>
                        );
                      });
                    })()
                  : page.text || t('browser.emptyPage')}
              </pre>
            ) : (
              <div className="browser-page-render">
                {page.text === '' ? (
                  <div className="browser-empty">{t('browser.emptyPage')}</div>
                ) : (
                  <HtmlView
                    source={page.html}
                    base={url}
                    needle={findOpen ? findQuery : ''}
                    current={findIndex}
                    onNavigate={(target) => void navigate(target)}
                  />
                )}
              </div>
            )}
            {page.plain && page.links.length > 0 ? (
              <div className="browser-links">
                <div className="browser-links-title">{t('browser.links')}</div>
                {page.links.map((link, position) => (
                  <button
                    key={`${link.href}-${position}`}
                    type="button"
                    className="browser-link"
                    onClick={() => void navigate(link.href)}
                  >
                    {link.label}
                    <span className="browser-link-href">{link.href}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      <div className="browser-status">
        <span className={`browser-badge${page?.error ? ' is-error' : ''}`}>{page?.error ? t('browser.failed') : page?.source}</span>
        <span className="browser-status-text">{page?.status}</span>
        <span className="browser-status-size">{page ? `${(page.bytes / 1024).toFixed(1)} KB` : ''}</span>
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
