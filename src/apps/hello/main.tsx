import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import './style.css';

const t = (key: string): string => tr(documentLanguage(), key);

function App() {
  const [lines, setLines] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [titleCount, setTitleCount] = useState(0);
  const spinning = useRef(false);

  const log = (line: string): void => {
    setLines((previous) => [...previous.slice(-9), line]);
  };

  const run = async (name: string, action: () => Promise<string>): Promise<void> => {
    try {
      log(`${name} → ${await action()}`);
    } catch (err) {
      log(`${name} → ${t('hello.failed')}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="hello">
      <h1>Hello</h1>
      <p className="hello-hint">{t('hello.hint')}</p>

      <div className="hello-buttons">
        <button type="button" onClick={() => void run('time.now', async () => String(await sys.time.now()))}>
          time.now
        </button>
        <button
          type="button"
          onClick={() =>
            void run('win.setTitle', async () => {
              const next = titleCount + 1;
              setTitleCount(next);
              await sys.win.setTitle(`Hello · ${next}`);
              return t('hello.titleSet');
            })
          }
        >
          win.setTitle
        </button>
        <button
          type="button"
          onClick={() =>
            void run('dialog.message', async () => {
              const choice = await sys.dialog.message({
                title: t('hello.dialogTitle'),
                message: t('hello.dialogBody'),
                buttons: [t('hello.ok'), t('hello.cancel')],
              });
              return t('hello.picked').replace('{n}', String(choice + 1));
            })
          }
        >
          dialog.message
        </button>
        <button
          type="button"
          onClick={() =>
            void run('dialog.openFile', async () => {
              const chosen = await sys.dialog.openFile({ startDir: '/home/文档' });
              if (!chosen) return t('hello.cancelled');
              await sys.fs.stat(chosen);
              return `${chosen} ${t('hello.authorized')}`;
            })
          }
        >
          dialog.openFile
        </button>
        <button
          type="button"
          onClick={() =>
            void run('dialog.saveFile', async () => {
              const chosen = await sys.dialog.saveFile({ defaultName: t('hello.untitled'), extensions: ['.txt'] });
              return chosen ?? t('hello.cancelled');
            })
          }
        >
          dialog.saveFile
        </button>
        <button
          type="button"
          onClick={() =>
            void run('fs.writeFile', async () => {
              await sys.fs.writeText('/home/hello.txt', `Hello ${new Date().toISOString()}\n`);
              const text = await sys.fs.readText('/home/hello.txt');
              return t('hello.wrote').replace('{n}', String(text.length));
            })
          }
        >
          fs.writeFile
        </button>
        <button
          type="button"
          onClick={() =>
            void run('proc.spawn', async () => {
              const pid = await sys.proc.spawn('hello');
              return `${t('hello.newProcess')} ${pid}`;
            })
          }
        >
          proc.spawn
        </button>
        <button type="button" onClick={() => void sys.proc.exit(0)}>
          proc.exit
        </button>
        <button
          type="button"
          onClick={() => {
            if (spinning.current) return;
            spinning.current = true;
            log(t('hello.spinStart'));
            const end = Date.now() + 5000;
            while (Date.now() < end) {
              // Deliberately block this container.
            }
            spinning.current = false;
            log(t('hello.spinEnd'));
          }}
        >
          {t('hello.spin')}
        </button>
      </div>

      <textarea
        className="hello-textarea"
        value={text}
        placeholder={t('hello.placeholder')}
        onChange={(event) => setText(event.target.value)}
      />

      <pre className="hello-log">{lines.join('\n') || t('hello.noCalls')}</pre>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
