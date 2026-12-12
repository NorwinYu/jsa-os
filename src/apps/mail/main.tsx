import { useEffect, useState } from 'react';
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

function App(): React.ReactElement {
  const [box, setBox] = useState<'inbox' | 'sent'>('inbox');
  const [mails, setMails] = useState<Mail[]>([]);
  const [selected, setSelected] = useState<Mail | null>(null);
  const [composing, setComposing] = useState(false);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [query, setQuery] = useState('');

  const refresh = async (which: 'inbox' | 'sent'): Promise<void> => {
    setMails(await load(which === 'inbox' ? INBOX : SENT));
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
    };
    await sys.fs.writeText(`${SENT}/${mail.id}.json`, JSON.stringify(mail, null, 2));
    setComposing(false);
    setTo('');
    setSubject('');
    setBody('');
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

  const switchBox = async (which: 'inbox' | 'sent'): Promise<void> => {
    setBox(which);
    setSelected(null);
    setComposing(false);
    await refresh(which);
  };

  const unread = mails.filter((mail) => !mail.read).length;
  const needle = query.trim().toLowerCase();
  const shown =
    needle === ''
      ? mails
      : mails.filter((mail) =>
          `${mail.subject} ${mail.from} ${mail.to} ${mail.body}`.toLowerCase().includes(needle),
        );

  return (
    <div className="mail">
      <aside className="mail-side">
        <button type="button" className="mail-compose" onClick={() => { setComposing(true); setSelected(null); }}>
          {t('mail.compose')}
        </button>
        <button type="button" className={`mail-box${box === 'inbox' ? ' is-active' : ''}`} onClick={() => void switchBox('inbox')}>
          {t('mail.inbox')}
          {unread > 0 && box === 'inbox' ? <span className="mail-badge">{unread}</span> : null}
        </button>
        <button type="button" className={`mail-box${box === 'sent' ? ' is-active' : ''}`} onClick={() => void switchBox('sent')}>
          {t('mail.sent')}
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
            <div className="mail-actions">
              <button type="button" className="mail-send" onClick={() => void send()}>
                {t('mail.sendNow')}
              </button>
              <button type="button" className="mail-send" onClick={() => setComposing(false)}>
                {t('mail.cancel')}
              </button>
            </div>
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
                <button type="button" className="mail-action" onClick={() => void remove()}>
                  {t('mail.delete')}
                </button>
              </div>
            </div>
            <pre className="mail-view-body">{selected.body}</pre>
          </div>
        ) : (
          <div className="mail-list">
            <input
              className="mail-search"
              value={query}
              placeholder={t('mail.search')}
              onChange={(event) => setQuery(event.target.value)}
            />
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
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
