import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import './style.css';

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
      log(`${name} → 失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="hello">
      <h1>Hello</h1>
      <p className="hello-hint">点击下面的按钮调用系统调用，右侧监视面板会记录每一条。</p>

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
              await sys.win.setTitle(`Hello · 第 ${next} 次`);
              return '已设置';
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
                title: '来自应用',
                message: '这是运行在容器里的应用显示的对话框。',
                buttons: ['好', '取消'],
              });
              return `点击了第 ${choice + 1} 个按钮`;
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
              if (!chosen) return '已取消';
              await sys.fs.stat(chosen);
              return `${chosen}（已授权）`;
            })
          }
        >
          dialog.openFile
        </button>
        <button
          type="button"
          onClick={() =>
            void run('dialog.saveFile', async () => {
              const chosen = await sys.dialog.saveFile({ defaultName: '未命名.txt', extensions: ['.txt'] });
              return chosen ?? '已取消';
            })
          }
        >
          dialog.saveFile
        </button>
        <button
          type="button"
          onClick={() =>
            void run('fs.writeFile', async () => {
              await sys.fs.writeText('/home/hello.txt', `来自 Hello 的 ${new Date().toISOString()}\n`);
              const text = await sys.fs.readText('/home/hello.txt');
              return `已写入并读回 ${text.length} 个字符`;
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
              return `新进程 ${pid}`;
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
            log('开始死循环 5 秒…');
            const end = Date.now() + 5000;
            while (Date.now() < end) {
              // Deliberately block this container.
            }
            spinning.current = false;
            log('死循环结束');
          }}
        >
          死循环 5 秒
        </button>
      </div>

      <textarea
        className="hello-textarea"
        value={text}
        placeholder="在这里输入文字，切换到别的窗口再回来，内容应该还在。"
        onChange={(event) => setText(event.target.value)}
      />

      <pre className="hello-log">{lines.join('\n') || '还没有调用'}</pre>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
