import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { path, sys, SysError } from '@js-anything/sdk';
import './style.css';

type Line = { kind: 'out' | 'err' | 'cmd'; text: string };

const ERROR_TEXT: Record<string, string> = {
  ENOENT: '没有这个文件或目录',
  EEXIST: '已经存在',
  ENOTDIR: '不是目录',
  EISDIR: '是目录',
  ENOTEMPTY: '目录不为空',
  EACCES: '没有权限',
  ENOSPC: '磁盘空间不足',
  ENAMETOOLONG: '名称太长',
  EINVAL: '参数不对',
  EBADF: '文件描述符无效',
  ENOTEMPTY2: '',
};

const HELP = [
  'help                显示帮助',
  'pwd                 显示当前目录',
  'ls [目录]           列出目录内容',
  'cd [目录]           切换目录，不带参数回到 /home',
  'cat <文件>          显示文件内容',
  'mkdir <目录>        新建目录',
  'touch <文件>        新建空文件',
  'rm [-r] <路径>      删除文件或目录',
  'mv <源> <目标>      移动或重命名',
  'cp <源> <目标>      复制文件',
  'echo <文本> [>|>> 文件]  输出文本，可重定向',
  'open <路径>         用合适的应用打开',
  'df                  显示磁盘用量',
  'date                显示当前时间',
  'whoami              显示当前进程',
  'clear               清屏',
  'exit                退出终端',
];

function describe(err: unknown): string {
  if (err instanceof SysError) return `${ERROR_TEXT[err.code] ?? '操作失败'}（${err.code}）`;
  return err instanceof Error ? err.message : '操作失败';
}

function App() {
  const [cwd, setCwd] = useState('/home');
  const [lines, setLines] = useState<Line[]>([
    { kind: 'out', text: 'JS Anything 终端。输入 help 查看命令。' },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  const cwdRef = useRef(cwd);
  cwdRef.current = cwd;
  const history = useRef<string[]>([]);
  const historyAt = useRef(-1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [lines]);

  // The shell focuses the iframe when the window is activated; keep the prompt focused.
  useEffect(() => {
    inputRef.current?.focus();
    const onFocus = (): void => inputRef.current?.focus();
    window.addEventListener('focus', onFocus);
    const off = sys.on('win.focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      off();
    };
  }, []);

  const print = (text: string, kind: Line['kind'] = 'out'): void => {
    setLines((previous) => [...previous, { kind, text }]);
  };

  const absolute = (value: string): string =>
    value.startsWith('/') ? path.normalize(value) : path.normalize(path.join(cwdRef.current, value));

  const removeTree = async (target: string): Promise<void> => {
    const stat = await sys.fs.stat(target);
    if (stat.type === 'dir') {
      for (const entry of await sys.fs.readdir(target)) await removeTree(path.join(target, entry.name));
      await sys.fs.rmdir(target);
    } else {
      await sys.fs.unlink(target);
    }
  };

  const run = async (raw: string): Promise<void> => {
    const line = raw.trim();
    print(`${cwdRef.current} $ ${line}`, 'cmd');
    if (line === '') return;
    history.current = [...history.current.filter((item) => item !== line), line].slice(-50);
    historyAt.current = -1;

    const tokens = line.split(/\s+/);
    const command = tokens[0] as string;
    const args = tokens.slice(1);

    try {
      switch (command) {
        case 'help':
          HELP.forEach((item) => print(item));
          return;
        case 'clear':
          setLines([]);
          return;
        case 'pwd':
          print(cwdRef.current);
          return;
        case 'whoami':
          print(`pid ${sys.pid} · ${sys.appId} · 参数 ${sys.args.length} 个`);
          return;
        case 'date':
          print(new Date().toLocaleString('zh-CN', { hour12: false }));
          return;
        case 'cd': {
          const target = absolute(args[0] ?? '/home');
          const stat = await sys.fs.stat(target);
          if (stat.type !== 'dir') {
            print(`${target} 不是目录`, 'err');
            return;
          }
          setCwd(target);
          return;
        }
        case 'ls': {
          const target = absolute(args[0] ?? '.');
          const entries = await sys.fs.readdir(target);
          entries.sort((a, b) => {
            if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
            return a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true });
          });
          if (entries.length === 0) {
            print('（空）');
            return;
          }
          for (const entry of entries) {
            const size = entry.type === 'dir' ? '-' : `${entry.size} B`;
            print(`${entry.type === 'dir' ? 'd' : '-'} ${size.padStart(9)}  ${entry.name}${entry.type === 'dir' ? '/' : ''}`);
          }
          return;
        }
        case 'cat': {
          if (!args[0]) {
            print('用法：cat <文件>', 'err');
            return;
          }
          const text = await sys.fs.readText(absolute(args[0]));
          const trimmed = text.endsWith('\n') ? text.slice(0, -1) : text;
          for (const row of trimmed.split('\n')) print(row);
          return;
        }
        case 'mkdir':
          if (!args[0]) {
            print('用法：mkdir <目录>', 'err');
            return;
          }
          await sys.fs.mkdir(absolute(args[0]));
          return;
        case 'touch': {
          if (!args[0]) {
            print('用法：touch <文件>', 'err');
            return;
          }
          const fd = await sys.fs.open(absolute(args[0]), 'a');
          await sys.fs.close(fd);
          return;
        }
        case 'rm': {
          const recursive = args[0] === '-r' || args[0] === '-rf';
          const targetArg = recursive ? args[1] : args[0];
          if (!targetArg) {
            print('用法：rm [-r] <路径>', 'err');
            return;
          }
          const target = absolute(targetArg);
          if (target === '/') {
            print('不能删除根目录', 'err');
            return;
          }
          const stat = await sys.fs.stat(target);
          if (stat.type === 'dir' && !recursive) {
            print(`${target} 是目录，使用 rm -r`, 'err');
            return;
          }
          if (stat.type === 'dir') await removeTree(target);
          else await sys.fs.unlink(target);
          return;
        }
        case 'mv': {
          if (args.length < 2) {
            print('用法：mv <源> <目标>', 'err');
            return;
          }
          await sys.fs.rename(absolute(args[0] as string), absolute(args[1] as string));
          return;
        }
        case 'cp': {
          if (args.length < 2) {
            print('用法：cp <源> <目标>', 'err');
            return;
          }
          const data = await sys.fs.readFile(absolute(args[0] as string));
          await sys.fs.writeFile(absolute(args[1] as string), data);
          return;
        }
        case 'echo': {
          let target: string | null = null;
          let append = false;
          const parts = [...args];
          let text = '';
          const redirect = parts.findIndex((part) => part === '>' || part === '>>');
          if (redirect >= 0) {
            target = parts[redirect + 1] ?? null;
            append = parts[redirect] === '>>';
            text = parts.slice(0, redirect).join(' ');
          } else {
            text = parts.join(' ');
          }
          if (target) {
            const fd = await sys.fs.open(absolute(target), append ? 'a' : 'w');
            await sys.fs.write(fd, new TextEncoder().encode(text + '\n'));
            await sys.fs.close(fd);
          } else {
            print(text);
          }
          return;
        }
        case 'open': {
          if (!args[0]) {
            print('用法：open <路径>', 'err');
            return;
          }
          const pid = await sys.proc.open(absolute(args[0]));
          print(`已启动进程 ${pid}`);
          return;
        }
        case 'df': {
          const stat = await sys.fs.statfs();
          const total = (stat.totalBlocks * stat.blockSize) / (1024 * 1024);
          const free = (stat.freeBlocks * stat.blockSize) / (1024 * 1024);
          print(`磁盘 ${total.toFixed(1)} MB · 可用 ${free.toFixed(1)} MB · 索引节点 ${stat.totalInodes - stat.freeInodes}/${stat.totalInodes}`);
          return;
        }
        case 'exit':
          await sys.proc.exit(0);
          return;
        default:
          print(`未知命令：${command}（输入 help 查看可用命令）`, 'err');
      }
    } catch (err) {
      print(describe(err), 'err');
    }
  };

  const complete = async (): Promise<void> => {
    const match = /(\S*)$/.exec(input);
    const partial = match?.[1] ?? '';
    if (!partial) return;
    const slash = partial.lastIndexOf('/');
    const dirPart = slash >= 0 ? partial.slice(0, slash + 1) : '';
    const prefix = slash >= 0 ? partial.slice(slash + 1) : partial;
    try {
      const entries = await sys.fs.readdir(absolute(dirPart === '' ? '.' : dirPart));
      const matches = entries
        .filter((entry) => entry.name.startsWith(prefix))
        .map((entry) => entry.name + (entry.type === 'dir' ? '/' : ''));
      if (matches.length === 0) return;
      const head = input.slice(0, input.length - partial.length) + dirPart;
      if (matches.length === 1) setInput(head + (matches[0] as string));
      else print(matches.join('   '));
    } catch {
      // A missing directory simply has nothing to complete.
    }
  };

  const submit = async (): Promise<void> => {
    if (busy) return;
    const value = input;
    setInput('');
    setBusy(true);
    try {
      await run(value);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  return (
    <div className="term" onClick={() => inputRef.current?.focus()}>
      <div className="term-output" ref={scrollRef}>
        {lines.map((line, index) => (
          <div key={index} className={`term-line term-${line.kind}`}>
            {line.text}
          </div>
        ))}
      </div>
      <div className="term-input-row">
        <span className="term-prompt">{cwd} $</span>
        <input
          ref={inputRef}
          className="term-input"
          value={input}
          autoFocus
          spellCheck={false}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              void submit();
              return;
            }
            if (event.key === 'Tab') {
              event.preventDefault();
              void complete();
              return;
            }
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              const items = history.current;
              if (items.length === 0) return;
              if (event.key === 'ArrowUp') {
                historyAt.current = historyAt.current <= 0 ? items.length - 1 : historyAt.current - 1;
              } else {
                historyAt.current = historyAt.current >= items.length - 1 ? 0 : historyAt.current + 1;
              }
              setInput(items[historyAt.current] ?? '');
            }
          }}
        />
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
