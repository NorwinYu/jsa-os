import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);
const FILE = '/home/.vault.json';
const ITERATIONS = 200_000;

interface Entry {
  id: string;
  title: string;
  username: string;
  password: string;
  note: string;
}

interface VaultFile {
  version: 1;
  salt: string;
  iv: string;
  data: string;
}

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

const fromBase64 = (text: string): Uint8Array => {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

const strengthOf = (secret: string): { score: 0 | 1 | 2 | 3; classes: number } => {
  if (secret === '') return { score: 0, classes: 0 };
  const classes =
    (/[a-z]/.test(secret) ? 1 : 0) +
    (/[A-Z]/.test(secret) ? 1 : 0) +
    (/[0-9]/.test(secret) ? 1 : 0) +
    (/[^a-zA-Z0-9]/.test(secret) ? 1 : 0);
  let score: 1 | 2 | 3 = 1;
  if (secret.length >= 12 && classes >= 3) score = 3;
  else if (secret.length >= 10 && classes >= 2) score = 2;
  return { score, classes };
};

const deriveKey = async (password: string, salt: Uint8Array): Promise<CryptoKey> => {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
};

const readVault = async (): Promise<VaultFile | null> => {
  try {
    const parsed = JSON.parse(await sys.fs.readText(FILE)) as VaultFile;
    return parsed?.version === 1 ? parsed : null;
  } catch {
    return null;
  }
};

const encryptEntries = async (entries: Entry[], password: string, salt: Uint8Array): Promise<VaultFile> => {
  const key = await deriveKey(password, salt);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    new TextEncoder().encode(JSON.stringify(entries)),
  );
  return { version: 1, salt: toBase64(salt), iv: toBase64(iv), data: toBase64(new Uint8Array(cipher)) };
};

const decryptEntries = async (vault: VaultFile, password: string): Promise<Entry[]> => {
  const key = await deriveKey(password, fromBase64(vault.salt));
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(vault.iv) as unknown as BufferSource },
    key,
    fromBase64(vault.data) as unknown as BufferSource,
  );
  return JSON.parse(new TextDecoder().decode(plain)) as Entry[];
};

function App(): React.ReactElement {
  const [vault, setVault] = useState<VaultFile | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [password, setPassword] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<Entry | null>(null);
  const [title, setTitle] = useState('');
  const [username, setUsername] = useState('');
  const [secret, setSecret] = useState('');
  const [note, setNote] = useState('');
  const [idleMinutes, setIdleMinutes] = useState(5);
  const [query, setQuery] = useState('');
  const [importPath, setImportPath] = useState('/home/vault-export.json');
  const lastActivity = useRef(Date.now());

  const generate = (): string => {
    const alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%^&*-_';
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
  };

  useEffect(() => {
    if (!unlocked || idleMinutes === 0) return;
    const touch = (): void => {
      lastActivity.current = Date.now();
    };
    window.addEventListener('pointermove', touch);
    window.addEventListener('keydown', touch);
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity.current >= idleMinutes * 60_000) {
        setUnlocked(false);
        setEntries([]);
        setPassword('');
        setSelected(null);
        setNotice('');
        setError(t('vault.autoLocked'));
      }
    }, 5000);
    return () => {
      window.removeEventListener('pointermove', touch);
      window.removeEventListener('keydown', touch);
      window.clearInterval(timer);
    };
  }, [unlocked, idleMinutes]);

  useEffect(() => {
    void (async () => {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        try {
          setVault(await readVault());
          return;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
    })();
  }, []);

  const persist = async (list: Entry[], master: string, salt: Uint8Array): Promise<void> => {
    const file = await encryptEntries(list, master, salt);
    await sys.fs.writeText(FILE, JSON.stringify(file, null, 2));
    setVault(file);
  };

  const unlock = async (): Promise<void> => {
    setError('');
    if (vault === null) {
      if (password.length < 6) {
        setError(t('vault.weak'));
        return;
      }
      const salt = crypto.getRandomValues(new Uint8Array(16));
      await persist([], password, salt);
      setEntries([]);
      setUnlocked(true);
      setNotice(t('vault.created'));
      return;
    }
    try {
      const list = await decryptEntries(vault, password);
      setEntries(list);
      setUnlocked(true);
    } catch {
      setError(t('vault.wrong'));
    }
  };

  const saveEntry = async (): Promise<void> => {
    if (title.trim() === '') return;
    const entry: Entry = {
      id: selected?.id ?? `e${Date.now()}`,
      title: title.trim(),
      username: username.trim(),
      password: secret,
      note: note.trim(),
    };
    const list = selected ? entries.map((item) => (item.id === entry.id ? entry : item)) : [...entries, entry];
    setEntries(list);
    await persist(list, password, fromBase64(vault?.salt ?? ''));
    setSelected(null);
    setTitle('');
    setUsername('');
    setSecret('');
    setNote('');
    setNotice(t('vault.saved'));
  };

  const removeEntry = async (id: string): Promise<void> => {
    const list = entries.filter((item) => item.id !== id);
    setEntries(list);
    await persist(list, password, fromBase64(vault?.salt ?? ''));
    if (selected?.id === id) setSelected(null);
  };

  const visible = entries.filter((entry) => {
    const needle = query.trim().toLowerCase();
    if (needle === '') return true;
    return entry.title.toLowerCase().includes(needle) || entry.username.toLowerCase().includes(needle);
  });

  const exportVault = async (): Promise<void> => {
    if (!vault) return;
    await sys.fs.writeText('/home/vault-export.json', JSON.stringify(vault, null, 2));
    setNotice(t('vault.exported'));
  };

  const importVault = async (): Promise<void> => {
    try {
      const parsed = JSON.parse(await sys.fs.readText(importPath)) as VaultFile;
      if (parsed?.version !== 1 || typeof parsed.salt !== 'string' || typeof parsed.data !== 'string') {
        setError(t('vault.badImport'));
        return;
      }
      setVault(parsed);
      setUnlocked(false);
      setEntries([]);
      setPassword('');
      setNotice(t('vault.imported'));
      setError('');
    } catch {
      setError(t('vault.badImport'));
    }
  };

  const lock = (): void => {
    setUnlocked(false);
    setEntries([]);
    setPassword('');
    setSelected(null);
  };

  if (!unlocked) {
    return (
      <div className="vault">
        <div className="vault-lock">
          <div className="vault-title">{t('vault.title')}</div>
          <div className="vault-sub">
            {vault ? t('vault.enterMaster') : t('vault.setMaster')}
          </div>
          <input
            className="vault-input"
            type="password"
            value={password}
            autoFocus
            placeholder={t('vault.password')}
            onChange={(event) => setPassword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void unlock();
            }}
          />
          <button type="button" className="vault-button" onClick={() => void unlock()}>
            {vault ? t('vault.unlock') : t('vault.create')}
          </button>
          <div className="vault-error">{error || (vault ? '' : t('vault.hint'))}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="vault">
      <header className="vault-head">
        <span className="vault-title">{t('vault.title')}</span>
        <button type="button" className="vault-button" onClick={() => void exportVault()}>
          {t('vault.export')}
        </button>
        <select
          className="vault-input vault-idle"
          value={idleMinutes}
          onChange={(event) => setIdleMinutes(Number(event.target.value))}
          title={t('vault.autoLock')}
        >
          <option value={1}>1 {t('vault.minutes')}</option>
          <option value={5}>5 {t('vault.minutes')}</option>
          <option value={15}>15 {t('vault.minutes')}</option>
          <option value={0}>{t('vault.never')}</option>
        </select>
        <button type="button" className="vault-button" onClick={lock}>
          {t('vault.lock')}
        </button>
      </header>

      <div className="vault-body">
        <div className="vault-list">
          <input
            className="vault-search"
            value={query}
            placeholder={t('vault.search')}
            onChange={(event) => setQuery(event.target.value)}
          />
          {entries.length === 0 ? <div className="vault-empty">{t('vault.empty')}</div> : null}
          {entries.length > 0 && visible.length === 0 ? <div className="vault-empty">{t('vault.noMatch')}</div> : null}
          {visible.map((entry) => (
            <button
              type="button"
              key={entry.id}
              className={`vault-entry${selected?.id === entry.id ? ' is-active' : ''}`}
              onClick={() => {
                setSelected(entry);
                setTitle(entry.title);
                setUsername(entry.username);
                setSecret(entry.password);
                setNote(entry.note);
              }}
            >
              <span className="vault-entry-title">{entry.title}</span>
              <span className="vault-entry-user">{entry.username}</span>
            </button>
          ))}
        </div>

        <div className="vault-editor">
          <input className="vault-input" value={title} placeholder={t('vault.site')} onChange={(event) => setTitle(event.target.value)} />
          <input className="vault-input" value={username} placeholder={t('vault.username')} onChange={(event) => setUsername(event.target.value)} />
          <div className="vault-secret-row">
            <input className="vault-input" value={secret} placeholder={t('vault.secret')} onChange={(event) => setSecret(event.target.value)} />
            <button
            type="button"
            className="vault-button"
            onClick={() => {
              const value = generate();
              setSecret(value);
            }}
            title={t('vault.generate')}
          >
              {t('vault.generate')}
            </button>
            <button
              type="button"
              className="vault-button"
              onClick={() => {
                void sys.clipboard.write(secret).then(() => setNotice(t('vault.copied'))).catch(() => undefined);
              }}
            >
              {t('vault.copy')}
            </button>
          </div>
          <div className="vault-strength">
            <div className="vault-strength-bar">
              <span className={`vault-strength-fill vault-strength-${strengthOf(secret).score}`} />
            </div>
            <span className="vault-strength-label">
              {secret === '' ? '' : t(`vault.strength${strengthOf(secret).score}`)}
              {secret !== '' ? ` · ${strengthOf(secret).classes}/4` : ''}
            </span>
          </div>
          <input className="vault-input" value={note} placeholder={t('vault.note')} onChange={(event) => setNote(event.target.value)} />
          <div className="vault-actions">
            <button type="button" className="vault-button" onClick={() => void saveEntry()}>
              {selected ? t('vault.update') : t('vault.add')}
            </button>
            {selected ? (
              <button type="button" className="vault-button" onClick={() => void removeEntry(selected.id)}>
                {t('vault.delete')}
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <footer className="vault-foot">
        {error || notice || t('vault.foot')}
        <span className="vault-import">
          <input
            className="vault-input"
            value={importPath}
            onChange={(event) => setImportPath(event.target.value)}
          />
          <button type="button" className="vault-button" onClick={() => void importVault()}>
            {t('vault.import')}
          </button>
        </span>
      </footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
