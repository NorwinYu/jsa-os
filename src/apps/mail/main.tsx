import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);
const DIR = '/home/邮件';
const INBOX = `${DIR}/收件箱`;
const SENT = `${DIR}/已发送`;

interface Mail {
  id: string;
  from: string;
  to: string;
  subject: string;
  body: string;
  at: number;
  read: boolean;
  attachments?: string[];
}

const seed = async (): Promise<void> => {
  for (const dir of [DIR, INBOX, SENT]) {
    try {
      await sys.fs.mkdir(dir);
    } catch {
      // Already there.
    }
  }
  try {
    await sys.fs.readdir(INBOX);
  } catch {
    return;
  }
  const existing = await sys.fs.readdir(INBOX);
  if (existing.length > 0) return;
  const welcome: Mail = {
    id: 'welcome',
    from: '系统',
    to: '我',
    subject: '欢迎使用邮件',
    body: '这是一封本地演示邮件：邮件保存在 /home/邮件，不会联网发送。\n\n试试写一封新邮件吧。',
    at: Date.now(),
    read: false,
  };
  await sys.fs.writeText(`${INBOX}/${welcome.id}.json`, JSON.stringify(welcome, null, 2));
};

const load = async (dir: string): Promise<Mail[]> => {
  try {
    const names = (await sys.fs.readdir(dir)).filter((entry) => entry.name.endsWith('.json'));
    const mails: Mail[] = [];
    for (const entry of names) {
      try {
        mails.push(JSON.parse(await sys.fs.readText(`${dir}/${entry.name}`)) as Mail);
      } catch {
        // Skip broken files.
      }
    }
    return mails.sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
};

type Box = 'inbox' | 'sent' | 'drafts';

interface DraftInfo {
  to: string;
  subject: string;
  body: string;
  attachments: string[];
  savedAt: number;
}

function App(): React.ReactElement {
  const [box, setBox] = useState<Box>('inbox');
  const [mails, setMails] = useState<Mail[]>([]);
  const [selected, setSelected] = useState<Mail | null>(null);
  const [composing, setComposing] = useState(false);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [query, setQuery] = useState('');
  const [mailSort, setMailSort] = useState<'newest' | 'from'>('newest');
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<{
    path: string;
    name: string;
    size: number;
    kind: 'image' | 'text' | 'other';
    text?: string;
    url?: string;
  } | null>(null);
  const previewUrl = useRef<string | null>(null);

  const closePreview = (): void => {
    if (previewUrl.current) {
      URL.revokeObjectURL(previewUrl.current);
      previewUrl.current = null;
    }
    setPreview(null);
  };

  const openAttachment = async (target: string): Promise<void> => {
    try {
      const bytes = await sys.fs.readFile(target);
      const lower = target.toLowerCase();
      const image = /\.(png|jpe?g|gif|webp|bmp|svg)$/.test(lower);
      const text = /\.(txt|md|json|csv|log|js|ts|css|html?)$/.test(lower);
      if (image) {
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
        const url = URL.createObjectURL(new Blob([buffer]));
        previewUrl.current = url;
        setPreview({ path: target, name: target.slice(target.lastIndexOf('/') + 1), size: bytes.byteLength, kind: 'image', url });
      } else if (text) {
        const content = new TextDecoder().decode(bytes).slice(0, 4000);
        setPreview({ path: target, name: target.slice(target.lastIndexOf('/') + 1), size: bytes.byteLength, kind: 'text', text: content });
      } else {
        setPreview({ path: target, name: target.slice(target.lastIndexOf('/') + 1), size: bytes.byteLength, kind: 'other' });
      }
    } catch {
      setNotice(t('mail.previewFailed'));
    }
  };
  const [attachments, setAttachments] = useState<string[]>([]);
  const [draftSavedAt, setDraftSavedAt] = useState(0);
  const [draftSaving, setDraftSaving] = useState(false);
  const draftSeq = useRef(0);
  const [, setDraftTick] = useState(0);

  useEffect(() => {
    if (box !== 'drafts') return;
    const timer = window.setInterval(() => setDraftTick((value) => value + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [box]);
  const [draft, setDraft] = useState<DraftInfo | null>(null);

  const loadDraft = async (): Promise<void> => {
    try {
      const parsed = JSON.parse(await sys.fs.readText('/home/邮件/草稿.json')) as Partial<DraftInfo>;
      setDraft({
        to: typeof parsed.to === 'string' ? parsed.to : '',
        subject: typeof parsed.subject === 'string' ? parsed.subject : '',
        body: typeof parsed.body === 'string' ? parsed.body : '',
        attachments: Array.isArray(parsed.attachments) ? parsed.attachments.filter((item) => typeof item === 'string') : [],
        savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : 0,
      });
    } catch {
      setDraft(null);
    }
  };

  const refresh = async (which: Box): Promise<void> => {
    if (which === 'drafts') {
      setMails([]);
      await loadDraft();
      return;
    }
    setMails(await load(which === 'inbox' ? INBOX : SENT));
    await loadDraft();
  };

  useEffect(() => {
    void (async () => {
      await seed();
      await refresh('inbox');
    })();
  }, []);

  const open = async (mail: Mail): Promise<void> => {
    setSelected(mail);
    setComposing(false);
    if (!mail.read && box === 'inbox') {
      const next = { ...mail, read: true };
      await sys.fs.writeText(`${INBOX}/${mail.id}.json`, JSON.stringify(next, null, 2));
      setMails((list) => list.map((item) => (item.id === mail.id ? next : item)));
    }
  };

  const send = async (): Promise<void> => {
    if (to.trim() === '' || subject.trim() === '') return;
    const mail: Mail = {
      id: `m${Date.now()}`,
      from: '我',
      to: to.trim(),
      subject: subject.trim(),
      body,
      at: Date.now(),
      read: true,
      ...(attachments.length > 0 ? { attachments: [...attachments] } : {}),
    };
    await sys.fs.writeText(`${SENT}/${mail.id}.json`, JSON.stringify(mail, null, 2));
    setComposing(false);
    setTo('');
    setSubject('');
    setBody('');
    setAttachments([]);
    setDraftSavedAt(0);
    void sys.fs.unlink('/home/邮件/草稿.json').catch(() => undefined);
    setBox('sent');
    await refresh('sent');
    setSelected(null);
    void sys.notify(t('mail.sent'), mail.subject).catch(() => undefined);
  };

  const reply = (): void => {
    if (!selected) return;
    setComposing(true);
    setTo(selected.from);
    setSubject(selected.subject.startsWith('Re:') ? selected.subject : `Re: ${selected.subject}`);
    setBody(`\n\n---\n${new Date(selected.at).toLocaleString()}\n${selected.body}`);
  };

  const remove = async (): Promise<void> => {
    if (!selected) return;
    const dir = box === 'inbox' ? INBOX : SENT;
    const choice = await sys.dialog.message({
      title: t('mail.delete'),
      message: `${t('mail.deleteAsk')}\n${selected.subject}`,
      kind: 'warning',
      buttons: [t('fm.cancel'), t('mail.delete')],
    });
    if (choice !== 1) return;
    await sys.fs.unlink(`${dir}/${selected.id}.json`).catch(() => undefined);
    setSelected(null);
    await refresh(box);
  };

  const switchBox = async (which: Box): Promise<void> => {
    setBox(which);
    setSelected(null);
    setComposing(false);
    await refresh(which);
  };

  const formatDraftTime = (at: number): string => {
    const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
    if (seconds < 5) return t('mail.justNow');
    if (seconds < 60) return t('mail.secondsAgo').replace('{n}', String(seconds));
    if (seconds < 3600) return t('mail.minutesAgo').replace('{n}', String(Math.floor(seconds / 60)));
    return new Date(at).toLocaleTimeString(undefined, { hour12: false });
  };

  const unread = mails.filter((mail) => !mail.read).length;
  const needle = query.trim().toLowerCase();
  useEffect(() => {
    if (!composing) return;
    if (to.trim() === '' && subject.trim() === '' && body.trim() === '' && attachments.length === 0) return;
    setDraftSaving(true);
    const seq = (draftSeq.current += 1);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          await sys.fs.writeText(
            '/home/邮件/草稿.json',
            JSON.stringify({ to, subject, body, attachments, savedAt: Date.now() }, null, 2),
          );
          if (draftSeq.current === seq) setDraftSavedAt(Date.now());
        } catch {
          // Drafts are best effort.
        } finally {
          if (draftSeq.current === seq) setDraftSaving(false);
        }
      })();
    }, 500);
    return () => window.clearTimeout(timer);
  }, [composing, to, subject, body, attachments]);

  const restoreDraft = async (): Promise<void> => {
    try {
      const draft = JSON.parse(await sys.fs.readText('/home/邮件/草稿.json')) as {
        to?: string;
        subject?: string;
        body?: string;
        attachments?: string[];
        savedAt?: number;
      };
      setTo(draft.to ?? '');
      setSubject(draft.subject ?? '');
      setBody(draft.body ?? '');
      setAttachments(Array.isArray(draft.attachments) ? draft.attachments.filter((item) => typeof item === 'string') : []);
      setDraftSavedAt(draft.savedAt ?? 0);
    } catch {
      setDraftSavedAt(0);
    }
    setComposing(true);
    setSelected(null);
  };

  useEffect(() => {
    if (notice === '') return;
    const timer = window.setTimeout(() => setNotice(''), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const toggleRead = async (mail: Mail): Promise<void> => {
    const next = { ...mail, read: !mail.read };
    try {
      await sys.fs.writeText(`${INBOX}/${mail.id}.json`, JSON.stringify(next, null, 2));
    } catch {
      return;
    }
    setMails((list) => list.map((item) => (item.id === mail.id ? next : item)));
    setSelected(next);
  };

  const markAllRead = async (): Promise<void> => {
    const unreadMails = mails.filter((mail) => !mail.read);
    if (unreadMails.length === 0) return;
    const updated = new Map<string, Mail>();
    for (const mail of unreadMails) {
      const next = { ...mail, read: true };
      updated.set(mail.id, next);
      try {
        await sys.fs.writeText(`${INBOX}/${mail.id}.json`, JSON.stringify(next, null, 2));
      } catch {
        // Keep going; the badge reflects what we managed to write.
      }
    }
    setMails((list) => list.map((mail) => updated.get(mail.id) ?? mail));
    setNotice(t('mail.markedRead').replace('{n}', String(updated.size)));
  };

  const parseQuery = (raw: string): { from: string[]; subject: string[]; body: string[]; free: string[]; unread: boolean; attachments: boolean } => {
    const result = { from: [] as string[], subject: [] as string[], body: [] as string[], free: [] as string[], unread: false, attachments: false };
    for (const token of raw.split(/\s+/).filter((item) => item !== '')) {
      const lower = token.toLowerCase();
      if (lower === 'is:unread' || lower === 'unread') {
        result.unread = true;
      } else if (lower === 'has:attachment' || lower === 'has:attachments') {
        result.attachments = true;
      } else if (lower.startsWith('from:')) {
        result.from.push(lower.slice(5));
      } else if (lower.startsWith('subject:')) {
        result.subject.push(lower.slice(8));
      } else if (lower.startsWith('body:')) {
        result.body.push(lower.slice(5));
      } else {
        result.free.push(lower);
      }
    }
    return result;
  };

  const queryParts = parseQuery(needle);
  const matchesQuery = (mail: Mail): boolean => {
    if (queryParts.from.some((part) => !mail.from.toLowerCase().includes(part))) return false;
    if (queryParts.subject.some((part) => !mail.subject.toLowerCase().includes(part))) return false;
    if (queryParts.body.some((part) => !mail.body.toLowerCase().includes(part))) return false;
    if (queryParts.unread && mail.read) return false;
    if (queryParts.attachments && !(mail.attachments && mail.attachments.length > 0)) return false;
    const haystack = `${mail.subject} ${mail.from} ${mail.to} ${mail.body}`.toLowerCase();
    return queryParts.free.every((part) => haystack.includes(part));
  };

  const shown = mails
    .filter((mail) => needle === '' || matchesQuery(mail))
    .filter((mail) => box !== 'inbox' || !onlyUnread || !mail.read)
    .slice()
    .sort((a, b) => {
      if (mailSort === 'from') {
        const byFrom = (box === 'sent' ? a.to : a.from).localeCompare(box === 'sent' ? b.to : b.from, 'zh-Hans-CN');
        return byFrom !== 0 ? byFrom : b.at - a.at;
      }
      return b.at - a.at;
    });

  return (
    <div className="mail">
      <aside className="mail-side">
        <button type="button" className="mail-compose" onClick={() => void restoreDraft()}>
          {t('mail.compose')}
        </button>
        <button type="button" className={`mail-box${box === 'inbox' ? ' is-active' : ''}`} onClick={() => void switchBox('inbox')}>
          {t('mail.inbox')}
          {unread > 0 && box === 'inbox' ? <span className="mail-badge">{unread}</span> : null}
        </button>
        <button type="button" className={`mail-box${box === 'sent' ? ' is-active' : ''}`} onClick={() => void switchBox('sent')}>
          {t('mail.sent')}
        </button>
        <button type="button" className={`mail-box${box === 'drafts' ? ' is-active' : ''}`} onClick={() => void switchBox('drafts')}>
          {t('mail.drafts')}
          {draft ? <span className="mail-badge">{1}</span> : null}
        </button>
        <div className="mail-hint">{t('mail.local')}</div>
      </aside>

      <section className="mail-main">
        {composing ? (
          <div className="mail-compose-form">
            <input className="mail-field" placeholder={t('mail.to')} value={to} onChange={(event) => setTo(event.target.value)} />
            <input
              className="mail-field"
              placeholder={t('mail.subject')}
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            />
            <textarea
              className="mail-body-input"
              placeholder={t('mail.body')}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
            <div className="mail-attach-row">
              <button
                type="button"
                className="mail-action"
                onClick={() => {
                  void (async () => {
                    const path = await sys.dialog.openFile({ title: t('mail.attach') }).catch(() => null);
                    if (path && !attachments.includes(path)) setAttachments((previous) => [...previous, path]);
                  })();
                }}
              >
                {t('mail.attach')}
              </button>
              {attachments.map((path) => (
                <span key={path} className="mail-attach-chip">
                  <button type="button" className="mail-attach-open" title={t('mail.preview')} onClick={() => void openAttachment(path)}>
                    {path.slice(path.lastIndexOf('/') + 1)}
                  </button>
                  <button
                    type="button"
                    className="mail-attach-remove"
                    aria-label="remove"
                    onClick={() => {
                      void (async () => {
                        const answer = await sys.dialog.message({
                          title: t('mail.removeAttachment'),
                          message: t('mail.removeAttachmentHint').replace('{name}', path.slice(path.lastIndexOf('/') + 1)),
                          buttons: [t('mail.cancel'), t('mail.remove')],
                        });
                        if (answer === 1) setAttachments((previous) => previous.filter((item) => item !== path));
                      })();
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
              {draftSaving ? (
                <span className="mail-draft is-saving">{t('mail.draftSaving')}</span>
              ) : draftSavedAt > 0 ? (
                <span className="mail-draft">
                  {t('mail.draftSaved')} {formatDraftTime(draftSavedAt)}
                </span>
              ) : null}
            </div>
            <div className="mail-actions">
              <button type="button" className="mail-send" onClick={() => void send()}>
                {t('mail.sendNow')}
              </button>
              <button type="button" className="mail-send" onClick={() => setComposing(false)}>
                {t('mail.cancel')}
              </button>
            </div>
          </div>
        ) : box === 'drafts' ? (
          <div className="mail-drafts">
            {draft ? (
              <div className="mail-draft-card">
                <div className="mail-draft-subject">{draft.subject || t('mail.untitled')}</div>
                <div className="mail-draft-meta">
                  {t('mail.to')}: {draft.to || '—'}
                  {draft.savedAt > 0
                    ? ` · ${t('mail.draftSaved')} ${formatDraftTime(draft.savedAt)} · ${new Date(draft.savedAt).toLocaleTimeString(undefined, { hour12: false })}`
                    : ''}
                </div>
                {draft.body.trim() !== '' ? (
                  <div className="mail-draft-preview">
                    {draft.body.trim().slice(0, 90)}
                    {draft.body.trim().length > 90 ? '…' : ''}
                  </div>
                ) : null}
                {draft.attachments.length > 0 ? (
                  <div className="mail-draft-attach">
                    {t('mail.attachments')}: {draft.attachments.length}
                  </div>
                ) : null}
                <div className="mail-draft-actions">
                  <button type="button" className="mail-send" onClick={() => void restoreDraft()}>
                    {t('mail.continueDraft')}
                  </button>
                  <button
                    type="button"
                    className="mail-action"
                    onClick={() => {
                      void (async () => {
                        await sys.fs.unlink('/home/邮件/草稿.json').catch(() => undefined);
                        setDraft(null);
                        setNotice(t('mail.draftDiscarded'));
                      })();
                    }}
                  >
                    {t('mail.discardDraft')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mail-empty">{t('mail.noDraft')}</div>
            )}
          </div>
        ) : selected ? (
          <div className="mail-view">
            <div className="mail-view-head">
              <div>
                <div className="mail-view-subject">{selected.subject}</div>
                <div className="mail-view-meta">
                  {selected.from} → {selected.to} · {new Date(selected.at).toLocaleString()}
                </div>
              </div>
              <div className="mail-view-actions">
                <button type="button" className="mail-action" onClick={reply}>
                  {t('mail.reply')}
                </button>
                {box === 'inbox' ? (
                  <button type="button" className="mail-action" onClick={() => void toggleRead(selected)}>
                    {selected.read ? t('mail.markUnread') : t('mail.markRead')}
                  </button>
                ) : null}
                <button type="button" className="mail-action" onClick={() => void remove()}>
                  {t('mail.delete')}
                </button>
              </div>
            </div>
            <pre className="mail-view-body">{selected.body}</pre>
            {selected.attachments && selected.attachments.length > 0 ? (
              <div className="mail-view-attachments">
                {selected.attachments.map((path) => (
                  <span key={path} className="mail-view-attach">
                    <button type="button" className="mail-attach-chip" title={t('mail.preview')} onClick={() => void openAttachment(path)}>
                      {path.slice(path.lastIndexOf('/') + 1)}
                    </button>
                    <button
                      type="button"
                      className="mail-attach-open"
                      title={t('mail.openExternally')}
                      onClick={() => void sys.proc.open(path).catch(() => undefined)}
                    >
                      ↗
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="mail-list">
            <input
              className="mail-search"
              value={query}
              placeholder={t('mail.search')}
              title={t('mail.searchHint')}
              onChange={(event) => setQuery(event.target.value)}
            />
            {notice ? <div className="mail-notice">{notice}</div> : null}
            <div className="mail-filter">
              <select
                className="mail-sort"
                value={mailSort}
                onChange={(event) => setMailSort(event.target.value as 'newest' | 'from')}
                aria-label={t('mail.sort')}
              >
                <option value="newest">{t('mail.sortNewest')}</option>
                <option value="from">{t('mail.sortFrom')}</option>
              </select>
            </div>
            {box === 'inbox' ? (
              <div className="mail-filter">
                <button
                  type="button"
                  className={`mail-chip${onlyUnread ? '' : ' is-active'}`}
                  onClick={() => setOnlyUnread(false)}
                >
                  {t('mail.all')} {mails.length}
                </button>
                <button
                  type="button"
                  className={`mail-chip${onlyUnread ? ' is-active' : ''}`}
                  onClick={() => setOnlyUnread(true)}
                >
                  {t('mail.unread')} {unread}
                </button>
                <button
                  type="button"
                  className="mail-markall"
                  disabled={unread === 0}
                  onClick={() => void markAllRead()}
                >
                  {t('mail.markAllRead')}
                </button>
              </div>
            ) : null}
            {shown.length === 0 ? (
              <div className="mail-empty">{t('mail.empty')}</div>
            ) : (
              shown.map((mail) => (
                <button type="button" key={mail.id} className={`mail-item${mail.read ? '' : ' is-unread'}`} onClick={() => void open(mail)}>
                  <span className="mail-item-subject">{mail.subject}</span>
                  <span className="mail-item-meta">
                    {box === 'inbox' ? mail.from : mail.to} · {new Date(mail.at).toLocaleTimeString()}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </section>

      {preview ? (
        <div className="mail-preview-backdrop" onClick={closePreview}>
          <div className="mail-preview" onClick={(event) => event.stopPropagation()}>
            <div className="mail-preview-head">
              <span className="mail-preview-name">{preview.name}</span>
              <span className="mail-preview-meta">
                {preview.size} B · {preview.kind}
              </span>
              <button type="button" className="mail-preview-close" onClick={closePreview} aria-label={t('mail.close')}>
                ×
              </button>
            </div>
            {preview.kind === 'image' && preview.url ? (
              <img className="mail-preview-image" src={preview.url} alt={preview.name} />
            ) : preview.kind === 'text' ? (
              <pre className="mail-preview-text">{preview.text}</pre>
            ) : (
              <div className="mail-preview-empty">{t('mail.previewUnsupported')}</div>
            )}
            <div className="mail-preview-actions">
              <span className="mail-preview-path">{preview.path}</span>
              <button type="button" className="mail-action" onClick={() => void sys.proc.open(preview.path).catch(() => undefined)}>
                {t('mail.openExternally')}
              </button>
              <button type="button" className="mail-action" onClick={closePreview}>
                {t('mail.close')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
