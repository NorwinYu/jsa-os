import { useEffect, useRef, useState } from 'react';
import { documentLanguage } from '../../shared/i18n';

import { createRoot } from 'react-dom/client';
import { path, sys, SysError } from '@js-anything/sdk';
import './style.css';

type Segment = { text: string; color?: string };
type Line = { kind: 'out' | 'err' | 'cmd'; text: string; segments?: Segment[] };

const ANSI_COLORS: Record<number, string> = {
  30: '#8e8e93',
  31: '#ff453a',
  32: '#30d158',
  33: '#ffd60a',
  34: '#0a84ff',
  35: '#bf5af2',
  36: '#64d2ff',
  37: '#f2f2f7',
  90: '#636366',
  91: '#ff6961',
  92: '#4cd964',
  93: '#ffe066',
  94: '#5ac8fa',
  95: '#da8fff',
  96: '#8be9fd',
  97: '#ffffff',
};

/** Parse the small ANSI subset the console programs use: SGR colours and clear screen. */
function parseAnsi(text: string): { segments: Segment[]; clear: boolean } {
  const segments: Segment[] = [];
  let clear = false;
  let color: string | undefined;
  let index = 0;
  const push = (value: string): void => {
    if (value !== '') segments.push(color ? { text: value, color } : { text: value });
  };
  while (index < text.length) {
    const start = text.indexOf('\u001b[', index);
    if (start === -1) {
      push(text.slice(index));
      break;
    }
    push(text.slice(index, start));
    const end = text.indexOf('m', start);
    const bracketEnd = text.indexOf('J', start);
    if (bracketEnd !== -1 && (end === -1 || bracketEnd < end)) {
      if (text.slice(start, bracketEnd + 1) === '\u001b[2J') clear = true;
      index = bracketEnd + 1;
      continue;
    }
    if (end === -1) {
      push(text.slice(start));
      break;
    }
    const code = Number(text.slice(start + 2, end));
    if (code === 0 || code === 39) color = undefined;
    else if (ANSI_COLORS[code]) color = ANSI_COLORS[code];
    index = end + 1;
  }
  return { segments, clear };
}

const EN = (): boolean => documentLanguage() === 'en';

const TERM_EN: Record<string, string> = {
  命令历史: 'History',
  '用法：which <命令>': 'usage: which <command>',
  内建命令: 'shell builtin',
  'jsa:// 需要文件路径': 'jsa:// needs a file path',
  '已保存到': 'Saved to',
  行: 'lines',
  清空历史: 'Clear history',
  命令别名: 'Aliases',
  别名: 'name',
  命令: 'command',
  添加: 'Add',
  已清屏: 'Screen cleared',
  行输出: 'lines',
  显示之前的输出: 'Show previous output',
  环境变量: 'Environment',
  没有环境变量: 'No environment variables',
  点击变量名插入到命令行: 'Click a name to insert it',
  '用法：cp <源> <目标>': 'usage: cp <src> <dst>',
  '用法：grep [-i] [-v] [-n] <模式> [文件]': 'usage: grep [-i] [-v] [-n] <pattern> [file]',
  '用法：tee [-a] <文件>': 'usage: tee [-a] <file>',
  '用法：less <文件>': 'usage: less <file>',
  '用法：mkdir <目录>': 'usage: mkdir <dir>',
  '用法：mv <源> <目标>': 'usage: mv <src> <dst>',
  '用法：open <路径>': 'usage: open <path>',
  '用法：rm [-r] <路径>': 'usage: rm [-r] <path>',
  '用法：run <应用 id>': 'usage: run <app id>',
  '用法：touch <文件>': 'usage: touch <file>',
  '用法：unalias 名': 'usage: unalias <name>',
  '用法：unset NAME': 'usage: unset NAME',
  '不是目录': 'not a directory',
  '不能删除根目录': 'cannot remove the root directory',
  '没有上一个目录': 'no previous directory',
  '没有可以重复的命令': 'no command to repeat',
  '（历史为空）': '(history is empty)',
  '（没有别名）': '(no aliases)',
  '（没有匹配）': '(no matches)',
  '（空）': '(empty)',
  '未找到': 'not found',
  '控制台程序已结束': 'console program finished',
  '^C 已中断控制台程序': '^C console program interrupted'
};

const tf = (zh: string): string => (EN() ? TERM_EN[zh] ?? zh : zh);

const ERROR_TEXT_EN: Record<string, string> = {
  ENOENT: 'No such file or directory',
  EEXIST: 'Already exists',
  ENOTDIR: 'Not a directory',
  EISDIR: 'Is a directory',
  ENOTEMPTY: 'Directory not empty',
  EACCES: 'Permission denied',
  ENOSPC: 'No space left on device',
  ENAMETOOLONG: 'Name too long',
  EINVAL: 'Invalid argument',
  EBADF: 'Bad file descriptor',
  EBUSY: 'Device or resource busy',
};

const ERROR_TEXT: Record<string, string> = {
  ENOENT: '没有这个文件或目录',
  EEXIST: '已经存在',
  ENOTDIR: tf('不是目录'),
  EISDIR: '是目录',
  ENOTEMPTY: '目录不为空',
  EACCES: '没有权限',
  ENOSPC: '磁盘空间不足',
  ENAMETOOLONG: '名称太长',
  EINVAL: '参数不对',
  EBADF: '文件描述符无效',
  EBUSY: '文件正在被使用',
};

const HELP = [
  'help                显示帮助',
  'pwd                 显示当前目录',
  'ls [-l] [目录]      列出目录内容，-l 显示修改时间',
  'cd [目录]           切换目录：~ 表示主目录，- 回到上一个目录',
  'cat [文件]          显示文件内容，没有参数时读取管道输入',
  'mkdir <目录>        新建目录',
  'touch <文件>        新建空文件',
  'rm [-r] <路径>      删除文件或目录',
  'mv <源> <目标>      移动或重命名',
  'cp <源> <目标>      复制文件',
  'echo <文本> [>|>> 文件]  输出文本，可重定向',
  'open <路径>         用合适的应用打开',
  'grep [-i] [-v] [-n] <模式> [文件]  过滤行：忽略大小写/反选/行号',
  'history [-c]        显示或清空命令历史；!! 重复上一条命令',
  'wc                  统计行数、单词数、字节数',
  'tee [-a] <文件>     复制输入到文件并继续输出',
  'less <文件>         分页查看文件，q 或 Esc 关闭',
  'which <命令>        查看命令是内建还是别名',
  'sort                排序输入行',
  'uniq                去掉相邻重复行',
  'head [-n 行数]      显示前几行（默认 10）',
  'tail [-n 行数]      显示后几行（默认 10）',
  'tree [目录]         递归显示目录结构',
  'du [目录]           统计各目录/文件占用的字节数',
  'find [目录] [-name 模式] [-type f|d]  递归查找，模式支持 * 和 ?',
  'export NAME=值      设置环境变量，export 列出全部',
  'source [文件]       执行配置文件，默认 /home/.shellrc',
  'unset NAME          删除环境变量',
  'alias 名=命令       设置别名，alias 列出全部',
  'unalias 名          删除别名',
  'stat <路径>         显示文件类型/大小/修改时间',
  'browser [url]       用浏览器打开地址（默认起始页）',
  'free                显示内存用量',
  'uname [-a]          系统信息',
  'pgrep <应用>        按应用名查找 pid',
  'killall <应用>      结束某个应用的所有进程',
  'sha256 <文件>       计算文件 SHA-256',
  'base64 [-d] <内容>  编码/解码 base64（可接文件）',
  'df                  显示磁盘用量',
  'run <应用 id>       在终端内启动控制台应用（如 run pi-console）',
  'date                显示当前时间',
  'whoami              显示当前进程',
  'ps                  列出进程（PID/应用/状态/调用数/文件/运行时长）',
  'curl [-o 文件] <url>  用内核网络抓取 URL；jsa:// 读本地文件，-o 保存',
  'wget <url> [-O 文件]  下载 URL 到当前目录（或指定文件）',
  'ping <主机> [-c 次数]  模拟 ICMP：经内核网络发包并统计延迟/丢包',
  'top                 按系统调用次数排序列出进程并汇总',
  'kill <pid>          结束进程',
  'clear               清屏',
  'exit                退出终端',
  '',
  '管道：ls /home | wc',
  '串联：cd /home && ls ; echo 完成（也支持 ||）',
];

const HELP_EN = [
  'help [command]      show help, or just one command',
  'man [command]       alias of help',
  'pwd                 print the working directory',
  'ls [-l] [dir]       list a directory; -l shows modification times',
  'cd [dir]            change directory: ~ is home, - is the previous directory',
  'curl jsa://<path>   print a local file (supports -o FILE)',
  'cat [file]          print a file; reads piped input without arguments',
  'less <file>         page through a file; q or Esc closes the pager',
  'mkdir <dir>         create a directory',
  'touch <file>        create an empty file',
  'rm [-r] <path>      remove a file or directory',
  'mv <src> <dst>      move or rename',
  'cp <src> <dst>      copy a file',
  'echo <text> [>|>> file]  print text, optionally redirected',
  'open <path>         open with a suitable app',
  'grep [-i] [-v] [-n] <pattern> [file]  filter lines: ignore case/invert/line numbers',
  'history [-c]        show or clear command history; !! repeats the last command',
  'wc                  count lines, words and bytes',
  'which <command>     show whether a command is built in or an alias',
  'tee [-a] <file>     copy input to a file and pass it through',
  'sort                sort input lines',
  'uniq                drop adjacent duplicate lines',
  'head [-n N]         show the first lines (default 10)',
  'tail [-n N]         show the last lines (default 10)',
  'tree [dir]          print a directory tree',
  'du [dir]            show bytes used per directory/file',
  'find [dir] [-name pattern] [-type f|d]  search recursively; * and ? supported',
  'export NAME=value   set an environment variable; export lists them',
  'source [file]       run a config file, /home/.shellrc by default',
  'unset NAME          remove an environment variable',
  'alias name=command  define an alias; alias lists them',
  'unalias name        remove an alias',
  'stat <path>         show type, size and modification time',
  'browser [url]       open the address in the browser (start page by default)',
  'free                show memory usage',
  'uname [-a]          system information',
  'pgrep <app>         find pids by app name',
  'killall <app>       stop every process of an app',
  'sha256 <file>       SHA-256 of a file',
  'base64 [-d] <text>  encode/decode base64 (accepts a file)',
  'df                  show disk usage',
  'run <app id>        start a console app inside this terminal (e.g. run pi-console)',
  'date                show the current time',
  'whoami              show the current process',
  'clear               clear the screen',
  'exit                close the terminal',
  '',
  'pipes: ls /home | wc',
  'chains: cd /home && ls ; echo done (also ||)',
];

const COMMANDS = [
  'alias',
  'cat',
  'cd',
  'clear',
  'cp',
  'date',
  'df',
  'du',
  'echo',
  'exit',
  'export',
  'find',
  'grep',
  'head',
  'help',
  'man',
  'pi',
  'run',
  'history',
  'ls',
  'mkdir',
  'mv',
  'open',
  'pwd',
  'rm',
  'sort',
  'tee',
  'which',
  'type',
  'less',
  'source',
  'tail',
  'touch',
  'tree',
  'unalias',
  'uniq',
  'unset',
  'wc',
  'whoami',
];

function describe(err: unknown): string {
  const table = EN() ? ERROR_TEXT_EN : ERROR_TEXT;
  if (err instanceof SysError) return `${table[err.code] ?? (EN() ? 'Operation failed' : '操作失败')}${EN() ? ' (' + err.code + ')' : '（' + err.code + '）'}`;
  return err instanceof Error ? err.message : EN() ? 'Operation failed' : '操作失败';
}

/** Split on spaces but remember quoted runs so `echo "a b"` keeps its spaces. */
function tokenize(line: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (const character of line) {
    if (quote) {
      if (character === quote) quote = null;
      else current += character;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (/\s/.test(character)) {
      if (current) tokens.push(current);
      current = '';
      continue;
    }
    current += character;
  }
  if (current) tokens.push(current);
  return tokens;
}

/** Split a command line on `|`, honouring quotes. */
function splitPipeline(line: string): string[] {
  const stages: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (const character of line) {
    if (quote) {
      current += character;
      if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      current += character;
      continue;
    }
    if (character === '|') {
      stages.push(current);
      current = '';
      continue;
    }
    current += character;
  }
  stages.push(current);
  return stages.map((stage) => stage.trim()).filter((stage) => stage.length > 0);
}

const linesOf = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

function App() {
  const [cwd, setCwd] = useState('/home');

  // `open in terminal` passes the directory to start in.
  useEffect(() => {
    const start = sys.args[0];
    if (typeof start !== 'string' || start === '') return;
    void (async () => {
      try {
        const stat = await sys.fs.stat(start);
        if (stat.type === 'dir') setCwd(start);
      } catch {
        // Ignore a missing directory.
      }
    })();
  }, []);
  const [lines, setLines] = useState<Line[]>([
    {
      kind: 'out',
      text: EN() ? 'JS Anything terminal. Type help for commands.' : 'JS Anything 终端。输入 help 查看命令。',
    },
  ]);
  const [input, setInput] = useState('');
  const [search, setSearch] = useState<{ index: number } | null>(null);
  const [envOpen, setEnvOpen] = useState(false);
  const [aliasOpen, setAliasOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyList, setHistoryList] = useState<string[]>([]);
  const [pager, setPager] = useState<{ title: string; lines: string[] } | null>(null);
  const HISTORY_FILE = '/home/.shell-history';
  const [aliasDraft, setAliasDraft] = useState({ name: '', value: '' });
  const [topOpen, setTopOpen] = useState(false);
  const [topRows, setTopRows] = useState<{ pid: number; appId: string; state: string; cpuMs: number; memory: number }[]>([]);
  const [topAt, setTopAt] = useState(0);
  const [cleared, setCleared] = useState<Line[] | null>(null);
  const linesRef = useRef<Line[]>([]);
  linesRef.current = lines;

  useEffect(() => {
    void (async () => {
      try {
        const raw = JSON.parse(await sys.fs.readText(HISTORY_FILE)) as unknown;
        if (Array.isArray(raw)) {
          const clean = raw.filter((item): item is string => typeof item === 'string').slice(-50);
          history.current = clean;
          setHistoryList(clean);
        }
      } catch {
        // No saved history yet.
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!topOpen) return;
    let cancelled = false;
    const load = async (): Promise<void> => {
      try {
        const list = await sys.proc.list();
        if (cancelled) return;
        setTopRows(
          list
            .map((proc) => ({ pid: proc.pid, appId: proc.appId, state: proc.state, cpuMs: proc.cpuMs, memory: proc.memory }))
            .sort((a, b) => b.cpuMs - a.cpuMs),
        );
        setTopAt(Date.now());
      } catch {
        // Keep the previous frame.
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [topOpen]);
  const [busy, setBusy] = useState(false);
  const [consoleSession, setConsoleSession] = useState<{ pid: number; ttyId: number } | null>(null);

  const consoleRef = useRef<{ pid: number; ttyId: number } | null>(null);

  const cwdRef = useRef(cwd);
  cwdRef.current = cwd;
  const [env, setEnv] = useState<Record<string, string>>({
    HOME: '/home',
    USER: 'root',
    SHELL: 'js-anything',
  });
  const [aliases, setAliases] = useState<Record<string, string>>({});

  const RC_FILE = '/home/.shellrc';

  const writeRc = (nextEnv: Record<string, string>, nextAliases: Record<string, string>): void => {
    const lines = ['# JS Anything shell configuration', ''];
    for (const [name, value] of Object.entries(nextEnv).sort(([a], [b]) => a.localeCompare(b))) {
      lines.push(`export ${name}=${value}`);
    }
    if (Object.keys(nextAliases).length > 0) lines.push('');
    for (const [name, value] of Object.entries(nextAliases).sort(([a], [b]) => a.localeCompare(b))) {
      lines.push(`alias ${name}=${value}`);
    }
    void sys.fs.writeText(RC_FILE, lines.join('\n') + '\n').catch(() => {});
  };

  const applyRc = async (target: string): Promise<number> => {
    const text = await sys.fs.readText(target);
    const nextEnv = { ...envRef.current };
    const nextAliases = { ...aliasesRef.current };
    let applied = 0;
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (line === '' || line.startsWith('#')) continue;
      if (line.startsWith('export ')) {
        const body = line.slice(7).trim();
        const index = body.indexOf('=');
        if (index > 0 && /^[A-Za-z_][A-Za-z0-9_]*$/.test(body.slice(0, index))) {
          nextEnv[body.slice(0, index)] = body.slice(index + 1);
          applied += 1;
        }
        continue;
      }
      if (line.startsWith('alias ')) {
        const body = line.slice(6).trim();
        const index = body.indexOf('=');
        if (index > 0) {
          nextAliases[body.slice(0, index)] = body.slice(index + 1);
          applied += 1;
        }
      }
    }
    setEnv(nextEnv);
    setAliases(nextAliases);
    return applied;
  };

  useEffect(() => {
    void applyRc(RC_FILE).catch(() => {
      // No configuration file yet.
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const envRef = useRef(env);
  envRef.current = env;
  const aliasesRef = useRef(aliases);
  aliasesRef.current = aliases;
  const previousDir = useRef<string | null>(null);
  const history = useRef<string[]>([]);
  const historyAt = useRef(-1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const promptRef = useRef<HTMLSpanElement>(null);
  const [caretX, setCaretX] = useState(0);
  const [caretIndex, setCaretIndex] = useState(0);

  const updateCaret = (): void => {
    const input = inputRef.current;
    const prompt = promptRef.current;
    if (!input || !prompt) return;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return;
    const style = getComputedStyle(input);
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const prefix = input.value.slice(0, input.selectionStart ?? 0);
    const width = context.measureText(prefix).width;
    const row = input.parentElement;
    if (!row) return;
    const rowRect = row.getBoundingClientRect();
    const inputRect = input.getBoundingClientRect();
    const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;
    setCaretIndex(input.selectionStart ?? 0);
    setCaretX(inputRect.left - rowRect.left + paddingLeft + width);
  };

  useEffect(() => {
    updateCaret();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, consoleSession]);

  useEffect(() => {
    consoleRef.current = consoleSession;
  }, [consoleSession]);

  useEffect(() => {
    if (!consoleSession) return;
    let stopped = false;
    const timer = setInterval(() => {
      void (async () => {
        try {
          // The kernel owns the console framebuffer; the terminal paints its cells.
          const snapshot = await sys.tty.snapshot(consoleSession.ttyId);
          if (stopped) return;
          let last = snapshot.cells.length - 1;
          while (last > 0 && (snapshot.cells[last] ?? '').trim() === '') last -= 1;
          setLines(snapshot.cells.slice(0, last + 1).map((text) => ({ kind: 'out' as const, text })));
        } catch {
          setConsoleSession(null);
        }
      })();
    }, 150);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [consoleSession]);

  useEffect(() => {
    const element = streamRef.current;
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
    if (text.includes('\u001b[')) {
      const { segments, clear } = parseAnsi(text);
      setLines((previous) => {
        const base = clear ? [] : previous;
        return segments.length === 0 ? base : [...base, { kind, text, segments }];
      });
      return;
    }
    setLines((previous) => [...previous, { kind, text }]);
  };

  const expandVars = (value: string): string =>
    value.replace(/\$(\w+)|\$\{(\w+)\}/g, (_match, plain: string, braced: string) => {
      const name = plain ?? braced;
      if (name === 'PWD') return cwdRef.current;
      return envRef.current[name] ?? '';
    });

  const expandHome = (value: string): string => {
    const home = envRef.current['HOME'] ?? '/home';
    if (value === '~') return home;
    if (value.startsWith('~/')) return path.join(home, value.slice(2));
    return value;
  };

  const absolute = (value: string): string => {
    const expanded = expandHome(value);
    return expanded.startsWith('/') ? path.normalize(expanded) : path.normalize(path.join(cwdRef.current, expanded));
  };

  const removeTree = async (target: string): Promise<void> => {
    const stat = await sys.fs.stat(target);
    if (stat.type === 'dir') {
      for (const entry of await sys.fs.readdir(target)) await removeTree(path.join(target, entry.name));
      await sys.fs.rmdir(target);
    } else {
      await sys.fs.unlink(target);
    }
  };

  const readStdinOrFile = async (file: string | undefined, stdin: string): Promise<string> => {
    if (!file || file === '-') return stdin;
    return sys.fs.readText(absolute(file));
  };

  /** Run one pipeline stage and return its stdout. `cd` changes the shared cwd. */
  const execute = async (tokens: string[], stdin: string): Promise<string> => {
    const [command, ...args] = tokens;
    if (!command) return '';

    switch (command) {
      case 'help':
      case 'man': {
        const lines = EN() ? HELP_EN : HELP;
        const target = args[0];
        if (target === undefined) return lines.join('\n');
        const matches = lines.filter((line) => line.trim().startsWith(target));
        if (matches.length > 0) return matches.join('\n');
        return EN() ? `no entry for ${target}` : `没有 ${target} 的说明`;
      }
      case 'clear':
        if (linesRef.current.length > 0) setCleared(linesRef.current);
        setLines([]);
        return '';
      case 'pwd':
        return cwdRef.current;
      case 'whoami':
        return EN()
          ? `pid ${sys.pid} · ${sys.appId} · ${sys.args.length} args`
          : `pid ${sys.pid} · ${sys.appId} · 参数 ${sys.args.length} 个`;
      case 'ttytest': {
        const id = await sys.tty.alloc();
        await sys.tty.write(id, 'tty hello\n');
        const text = await sys.tty.read(id);
        await sys.tty.input(id, 'ping\n');
        const echoed = await sys.tty.readInput(id);
        await sys.tty.free(id);
        return `tty=${id} out=${JSON.stringify(text)} in=${JSON.stringify(echoed)}`;
      }
      case 'run': {
        const target = args[0];
        if (!target) throw new Error(tf('用法：run <应用 id>'));
        const { cols, rows } = measureScreen();
        setLines([]);
        const ttyId = await sys.tty.alloc();
        await sys.tty.resize(ttyId, cols, rows);
        const pid = await sys.proc.spawn(target, [String(ttyId)]);
        setConsoleSession({ pid, ttyId });
        print(`已启动 ${target}（pid ${pid}，tty ${ttyId}），输入 exit 结束`);
        return '';
      }
      case 'pi': {
        const { cols, rows } = measureScreen();
        setLines([]);
        const ttyId = await sys.tty.alloc();
        await sys.tty.resize(ttyId, cols, rows);
        const pid = await sys.proc.spawn('pi-console', [String(ttyId)]);
        setConsoleSession({ pid, ttyId });
        print(`pi 已在终端内启动（pid ${pid}，tty ${ttyId}），exit 退出`);
        return '';
      }
      case 'top': {
        setTopOpen(true);
        return tf('实时进程视图已打开，按 Esc 关闭。');
      }
      case 'ps': {
        const list = await sys.proc.list();
        const header = 'PID   APP            STATE     CALLS  FILES  UPTIME';
        const rows = list.map((proc) => {
          const uptime = Math.max(0, Math.round((Date.now() - proc.startedAt) / 1000));
          return `${String(proc.pid).padEnd(5)} ${proc.appId.padEnd(14)} ${proc.state.padEnd(9)} ${String(proc.calls).padEnd(6)} ${String(proc.files).padEnd(6)} ${uptime}s`;
        });
        return [header, ...rows].join('\n');
      }
      case 'kill': {
        const pid = Number(args[0]);
        if (!Number.isInteger(pid) || pid <= 0) throw new Error(tf('用法：kill <pid>'));
        await sys.proc.kill(pid);
        return `${tf('已结束进程')} ${pid}`;
      }
      case 'which':
      case 'type': {
        const names = args.filter((arg) => !arg.startsWith('-'));
        if (names.length === 0) throw new Error(tf('用法：which <命令>'));
        const lines: string[] = [];
        let missing = 0;
        for (const name of names) {
          const alias = aliasesRef.current[name];
          if (alias) lines.push(`${name}: ${tf('别名')} ${alias}`);
          else if (COMMANDS.includes(name)) lines.push(`${name}: ${tf('内建命令')}`);
          else {
            lines.push(`${name}: ${tf('未找到')}`);
            missing += 1;
          }
        }
        if (missing > 0 && lines.length === missing) throw new Error(lines.join('\n'));
        return lines.join('\n');
      }
      case 'date':
        return new Date().toLocaleString('zh-CN', { hour12: false });
      case 'cd': {
        const argument = args[0];
        let target: string;
        if (argument === '-') {
          if (!previousDir.current) throw new Error(tf('没有上一个目录'));
          target = previousDir.current;
        } else if (!argument) {
          target = envRef.current['HOME'] ?? '/home';
        } else {
          target = absolute(argument);
        }
        const stat = await sys.fs.stat(target);
        if (stat.type !== 'dir') throw new Error(`${target} 不是目录`);
        previousDir.current = cwdRef.current;
        setCwd(target);
        return argument === '-' ? target : '';
      }
      case 'ls': {
        const long = args.includes('-l');
        const rest = args.filter((arg) => !arg.startsWith('-'));
        const target = absolute(rest[0] ?? '.');
        const entries = await sys.fs.readdir(target);
        entries.sort((a, b) => {
          if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
          return a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true });
        });
        if (entries.length === 0) return tf('（空）');
        const colorOf = (name: string, dir: boolean): number => {
          if (dir) return 34;
          if (/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(name)) return 35;
          if (/\.(sh|js|mjs|ts)$/i.test(name)) return 32;
          return 0;
        };
        return entries
          .map((entry) => {
            const size = entry.type === 'dir' ? '-' : `${entry.size} B`;
            const when = long ? `  ${new Date(entry.mtime).toLocaleString('zh-CN', { hour12: false })}` : '';
            const label = `${entry.name}${entry.type === 'dir' ? '/' : ''}`;
            const color = colorOf(entry.name, entry.type === 'dir');
            const shown = color === 0 ? label : `\u001b[${color}m${label}\u001b[0m`;
            const meta = `${entry.type === 'dir' ? 'd' : '-'} ${size.padStart(9)}${when}  `;
            return `${long ? `\u001b[90m${meta}\u001b[0m` : meta}${shown}`;
          })
          .join('\n');
      }
      case 'less': {
        const target = args.find((arg) => !arg.startsWith('-'));
        if (!target) throw new Error(tf('用法：less <文件>'));
        const text = await sys.fs.readText(absolute(target));
        setPager({ title: absolute(target), lines: text.split('\n') });
        return '';
      }
      case 'cat':
        return readStdinOrFile(args[0], stdin);
      case 'mkdir':
        if (!args[0]) throw new Error(tf('用法：mkdir <目录>'));
        await sys.fs.mkdir(absolute(args[0]));
        return '';
      case 'touch': {
        if (!args[0]) throw new Error(tf('用法：touch <文件>'));
        const fd = await sys.fs.open(absolute(args[0]), 'a');
        await sys.fs.close(fd);
        return '';
      }
      case 'rm': {
        const recursive = args[0] === '-r' || args[0] === '-rf';
        const targetArg = recursive ? args[1] : args[0];
        if (!targetArg) throw new Error(tf('用法：rm [-r] <路径>'));
        const target = absolute(targetArg);
        if (target === '/') throw new Error(tf('不能删除根目录'));
        const stat = await sys.fs.stat(target);
        if (stat.type === 'dir' && !recursive) throw new Error(`${target} 是目录，使用 rm -r`);
        if (stat.type === 'dir') await removeTree(target);
        else await sys.fs.unlink(target);
        return '';
      }
      case 'mv':
        if (args.length < 2) throw new Error(tf('用法：mv <源> <目标>'));
        await sys.fs.rename(absolute(args[0] as string), absolute(args[1] as string));
        return '';
      case 'cp': {
        if (args.length < 2) throw new Error(tf('用法：cp <源> <目标>'));
        const data = await sys.fs.readFile(absolute(args[0] as string));
        await sys.fs.writeFile(absolute(args[1] as string), data);
        return '';
      }
      case 'echo': {
        let target: string | null = null;
        let append = false;
        let text = '';
        const redirect = args.findIndex((part) => part === '>' || part === '>>');
        if (redirect >= 0) {
          target = args[redirect + 1] ?? null;
          append = args[redirect] === '>>';
          text = args.slice(0, redirect).join(' ');
        } else {
          text = args.join(' ');
        }
        if (target) {
          const fd = await sys.fs.open(absolute(target), append ? 'a' : 'w');
          await sys.fs.write(fd, new TextEncoder().encode(text + '\n'));
          await sys.fs.close(fd);
          return '';
        }
        return text;
      }
      case 'open': {
        if (!args[0]) throw new Error(tf('用法：open <路径>'));
        const pid = await sys.proc.open(absolute(args[0]));
        return `已启动进程 ${pid}`;
      }
      case 'grep': {
        let ignoreCase = false;
        let invert = false;
        let numbers = false;
        const rest: string[] = [];
        for (const arg of args) {
          if (arg === '-i') ignoreCase = true;
          else if (arg === '-v') invert = true;
          else if (arg === '-n') numbers = true;
          else if (arg.startsWith('-') && arg.length > 1) throw new Error(`grep 不认识的选项：${arg}`);
          else rest.push(arg);
        }
        const pattern = rest[0];
        if (!pattern) throw new Error(tf('用法：grep [-i] [-v] [-n] <模式> [文件]'));
        const input = await readStdinOrFile(rest[1], stdin);
        const needle = ignoreCase ? pattern.toLowerCase() : pattern;
        const output: string[] = [];
        linesOf(input).forEach((line, index) => {
          const haystack = ignoreCase ? line.toLowerCase() : line;
          const hit = haystack.includes(needle);
          if (hit !== invert) output.push(numbers ? `${index + 1}:${line}` : line);
        });
        return output.join('\n');
      }
      case 'tee': {
        const appendFlag = args.includes('-a');
        const target = args.find((arg) => !arg.startsWith('-'));
        if (!target) throw new Error(tf('用法：tee [-a] <文件>'));
        const file = absolute(target);
        const existing = appendFlag ? await sys.fs.readText(file).catch(() => '') : '';
        const separator = appendFlag && existing !== '' && !existing.endsWith('\n') && stdin !== '' ? '\n' : '';
        const text = appendFlag ? existing + separator + stdin : stdin;
        await sys.fs.writeText(file, text);
        return stdin;
      }
      case 'wc': {
        const flags = args.filter((arg) => arg.startsWith('-'));
        const rest = args.filter((arg) => !arg.startsWith('-'));
        const input = await readStdinOrFile(rest[0], stdin);
        const countLines = linesOf(input).length;
        const countWords = input.trim() === '' ? 0 : input.trim().split(/\s+/).length;
        const countBytes = new TextEncoder().encode(input).length;
        if (flags.length === 0) return `${countLines} 行  ${countWords} 词  ${countBytes} 字节`;
        return flags
          .map((flag) => (flag === '-l' ? `${countLines}` : flag === '-w' ? `${countWords}` : flag === '-c' ? `${countBytes}` : `未知选项 ${flag}`))
          .join(' ');
      }
      case 'sort': {
        const input = await readStdinOrFile(args[0], stdin);
        return linesOf(input)
          .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
          .join('\n');
      }
      case 'uniq': {
        const input = await readStdinOrFile(args[0], stdin);
        const result: string[] = [];
        for (const line of linesOf(input)) if (result[result.length - 1] !== line) result.push(line);
        return result.join('\n');
      }
      case 'head':
      case 'tail': {
        let count = 10;
        let file: string | undefined;
        for (let index = 0; index < args.length; index += 1) {
          const value = args[index] as string;
          if (value === '-n') {
            count = Number(args[index + 1] ?? 10) || 10;
            index += 1;
          } else if (/^-\d+$/.test(value)) {
            count = Number(value.slice(1));
          } else {
            file = value;
          }
        }
        const input = linesOf(await readStdinOrFile(file, stdin));
        const slice = command === 'head' ? input.slice(0, count) : input.slice(-count);
        return slice.join('\n');
      }
      case 'tree': {
        const target = absolute(args[0] ?? '.');
        const rows: string[] = [target];
        const walk = async (dir: string, prefix: string, depth: number): Promise<void> => {
          if (depth > 12) return;
          const entries = await sys.fs.readdir(dir);
          entries.sort((a, b) => {
            if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
            return a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true });
          });
          for (let index = 0; index < entries.length; index += 1) {
            const entry = entries[index];
            if (!entry) continue;
            const last = index === entries.length - 1;
            rows.push(`${prefix}${last ? '└── ' : '├── '}${entry.name}${entry.type === 'dir' ? '/' : ''}`);
            if (entry.type === 'dir') await walk(path.join(dir, entry.name), prefix + (last ? '    ' : '│   '), depth + 1);
          }
        };
        await walk(target, '', 0);
        return rows.join('\n');
      }
      case 'du': {
        const target = absolute(args[0] ?? '.');
        const measure = async (entryPath: string): Promise<number> => {
          const stat = await sys.fs.stat(entryPath);
          if (stat.type === 'file') return stat.size;
          let total = 0;
          for (const child of await sys.fs.readdir(entryPath)) total += await measure(path.join(entryPath, child.name));
          return total;
        };
        const rows: string[] = [];
        let grand = 0;
        for (const entry of await sys.fs.readdir(target)) {
          const full = path.join(target, entry.name);
          const bytes = await measure(full);
          grand += bytes;
          rows.push(`${String(bytes).padStart(10)} B  ${entry.name}${entry.type === 'dir' ? '/' : ''}`);
        }
        rows.push(`${String(grand).padStart(10)} B  合计`);
        return rows.join('\n');
      }
      case 'find': {
        let start = '.';
        let pattern: string | undefined;
        let only: 'file' | 'dir' | undefined;
        for (let index = 0; index < args.length; index += 1) {
          const value = args[index] as string;
          if (value === '-name') {
            pattern = args[index + 1];
            index += 1;
          } else if (value === '-type') {
            const type = args[index + 1];
            if (type === 'f') only = 'file';
            else if (type === 'd') only = 'dir';
            index += 1;
          } else if (index === 0) {
            start = value;
          } else if (pattern === undefined) {
            pattern = value;
          }
        }
        const base = absolute(start);
        const matcher = pattern
          ? /[*?]/.test(pattern)
            ? new RegExp(
                '^' +
                  pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') +
                  '$',
                'i',
              )
            : null
          : null;
        const matchesName = (name: string): boolean => {
          if (pattern === undefined) return true;
          return matcher ? matcher.test(name) : name.toLowerCase().includes(pattern.toLowerCase());
        };
        const found: string[] = [];
        const walk = async (dir: string, depth: number): Promise<void> => {
          if (depth > 16) return;
          for (const entry of await sys.fs.readdir(dir)) {
            const full = path.join(dir, entry.name);
            if (matchesName(entry.name) && (!only || only === entry.type)) found.push(full);
            if (entry.type === 'dir') await walk(full, depth + 1);
          }
        };
        await walk(base, 0);
        return found.length === 0 ? tf('（没有匹配）') : found.join('\n');
      }
      case 'export':
      case 'env': {
        if (args.length === 0) {
          const entries = Object.entries(envRef.current).sort(([a], [b]) => a.localeCompare(b));
          return entries.map(([name, value]) => `${name}=${value}`).join('\n');
        }
        const next = { ...envRef.current };
        for (const argument of args) {
          const index = argument.indexOf('=');
          if (index <= 0) {
            const value = envRef.current[argument];
            return value === undefined ? `${argument} 未设置` : `${argument}=${value}`;
          }
          const name = argument.slice(0, index);
          if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`变量名不合法：${name}`);
          next[name] = argument.slice(index + 1);
        }
        setEnv(next);
        writeRc(next, aliasesRef.current);
        return '';
      }
      case 'unset': {
        if (args.length === 0) throw new Error(tf('用法：unset NAME'));
        const next = { ...envRef.current };
        for (const name of args) delete next[name];
        setEnv(next);
        writeRc(next, aliasesRef.current);
        return '';
      }
      case 'history': {
        if (args[0] === '-c') {
          history.current = [];
          historyAt.current = -1;
          return '';
        }
        if (history.current.length === 0) return tf('（历史为空）');
        return history.current.map((command, index) => `${String(index + 1).padStart(3)}  ${command}`).join('\n');
      }
      case 'source': {
        const target = absolute(args[0] ?? RC_FILE);
        const applied = await applyRc(target);
        return EN() ? `read ${target} (${applied} changes)` : `已读取 ${target}（${applied} 项）`;
      }
      case 'alias': {
        if (args.length === 0) {
          const entries = Object.entries(aliasesRef.current).sort(([a], [b]) => a.localeCompare(b));
          return entries.length === 0 ? tf('（没有别名）') : entries.map(([name, value]) => `${name}='${value}'`).join('\n');
        }
        const next = { ...aliasesRef.current };
        for (const argument of args) {
          const index = argument.indexOf('=');
          if (index <= 0) {
            const value = aliasesRef.current[argument];
            if (value === undefined) return `${argument} 未定义`;
            return `${argument}='${value}'`;
          }
          next[argument.slice(0, index)] = argument.slice(index + 1);
        }
        setAliases(next);
        writeRc(envRef.current, next);
        return '';
      }
      case 'unalias': {
        if (args.length === 0) throw new Error(tf('用法：unalias 名'));
        const next = { ...aliasesRef.current };
        for (const name of args) delete next[name];
        setAliases(next);
        writeRc(envRef.current, next);
        return '';
      }
      case 'ping': {
        const host = args.find((arg) => !arg.startsWith('-'));
        if (!host) throw new Error(tf('用法：ping <主机>（-c 次数）'));
        const countIndex = args.indexOf('-c');
        const count = countIndex >= 0 ? Number(args[countIndex + 1] ?? 4) : 4;
        print(`PING ${host}（模拟 ICMP，经内核网络）`);
        const result = await sys.net.ping(host, Number.isFinite(count) ? count : 4);
        result.rtts.forEach((rtt, index) => {
          print(`64 bytes from ${host}: icmp_seq=${index + 1} time=${rtt} ms`);
        });
        for (let lost = result.rtts.length; lost < result.sent; lost += 1) {
          print(`请求超时：icmp_seq=${lost + 1}`);
        }
        const loss = result.sent === 0 ? 100 : Math.round(((result.sent - result.received) / result.sent) * 100);
        if (result.received > 0) {
          const min = Math.min(...result.rtts);
          const max = Math.max(...result.rtts);
          const avg = Math.round(result.rtts.reduce((sum, rtt) => sum + rtt, 0) / result.rtts.length);
          print(`--- ${host} 统计 ---`);
          print(`${result.sent} 包发送，${result.received} 接收，丢包 ${loss}% · rtt min/avg/max = ${min}/${avg}/${max} ms`);
        } else {
          print(`--- ${host} 不可达（丢包 100%）---`);
        }
        return '';
      }
      case 'wget': {
        const url = args.find((arg) => !arg.startsWith('-'));
        if (!url) throw new Error(tf('用法：wget <url>（-O 文件）'));
        const outIndex = args.indexOf('-O');
        const response = await sys.net.fetch({ url, timeoutMs: 15000 });
        const fallback = (() => {
          try {
            const name = new URL(url).pathname.split('/').filter(Boolean).pop();
            return name && name !== '' ? name : 'index.html';
          } catch {
            return 'index.html';
          }
        })();
        const target = absolute(outIndex >= 0 ? (args[outIndex + 1] ?? fallback) : fallback);
        await sys.fs.writeText(target, response.body);
        return `HTTP ${response.status} · ${new TextEncoder().encode(response.body).length} B → ${target}`;
      }
      case 'curl': {
        const raw = args.filter((arg) => !arg.startsWith('-'));
        const url = raw[0];
        if (!url) throw new Error(tf('用法：curl <url>（-o <文件> 保存到磁盘）'));
        const outIndex = args.indexOf('-o');
        const outFile = outIndex >= 0 ? args[outIndex + 1] : undefined;
        const methodIndex = args.indexOf('-X');
        const method = methodIndex >= 0 ? (args[methodIndex + 1] ?? 'GET').toUpperCase() : 'GET';
        const dataIndex = args.indexOf('-d');
        const data = dataIndex >= 0 ? args[dataIndex + 1] : undefined;
        if (url.startsWith('jsa://')) {
          let target = decodeURIComponent(url.slice('jsa://'.length));
          if (target === '' || target === 'start') throw new Error(tf('jsa:// 需要文件路径'));
          if (!target.startsWith('/')) target = `/${target}`;
          const text = await sys.fs.readText(target);
          if (outFile) {
            await sys.fs.writeText(absolute(outFile), text);
            return `${tf('已保存到')} ${absolute(outFile)} (${text.length} B)`;
          }
          return text;
        }
        const response = await sys.net.fetch({ url, method, body: data, timeoutMs: 15000 });
        if (outFile) {
          await sys.fs.writeText(absolute(outFile), response.body);
          return `${response.status} · ${new TextEncoder().encode(response.body).length} B → ${absolute(outFile)}`;
        }
        const lines = response.body.split('\n').slice(0, 40);
        print(`HTTP ${response.status} · ${response.body.length} B`);
        for (const line of lines) print(line);
        if (response.body.split('\n').length > 40) print('…（输出已截断，用 -o 保存完整内容）');
        return '';
      }
      case 'stat': {
        if (!args[0]) throw new Error(tf('用法：stat <路径>'));
        const path = absolute(args[0]);
        const info = await sys.fs.stat(path);
        const when = new Date(info.mtime).toLocaleString('zh-CN', { hour12: false });
        return `${path}\n类型 ${info.type} · 大小 ${info.size} B · 修改 ${when}`;
      }
      case 'browser': {
        const url = args[0] ?? 'jsa://start';
        const pid = await sys.proc.spawn('browser', [url]);
        return `浏览器已启动（pid ${pid}）：${url}`;
      }
      case 'free': {
        const report = await sys.memory.get();
        const mb = (bytes: number): string => (bytes / 1024 / 1024).toFixed(1);
        return `内存 ${mb(report.used)} MB / ${mb(report.totalLimit)} MB · 单进程上限 ${mb(report.perProcessLimit)} MB`;
      }
      case 'uname': {
        const flags = args.includes('-a') ? ' -a' : '';
        return flags === ''
          ? 'JSAnything'
          : 'JSAnything 0.1.0 js-kernel (browser · IndexedDB block device)';
      }
      case 'pgrep': {
        const pattern = args[0];
        if (!pattern) throw new Error(tf('用法：pgrep <应用或进程名>'));
        const list = await sys.proc.list();
        const hits = list.filter((proc) => proc.appId.includes(pattern) || String(proc.pid) === pattern);
        if (hits.length === 0) return '';
        return hits.map((proc) => proc.pid).join('\n');
      }
      case 'killall': {
        const pattern = args[0];
        if (!pattern) throw new Error(tf('用法：killall <应用 id>'));
        const list = await sys.proc.list();
        const hits = list.filter((proc) => proc.appId === pattern || proc.appId.includes(pattern));
        for (const proc of hits) {
          try {
            await sys.proc.kill(proc.pid);
          } catch {
            // Already gone.
          }
        }
        return EN() ? `killed ${hits.length} process(es)` : `已结束 ${hits.length} 个进程`;
      }
      case 'sha256': {
        const target = args[0];
        if (!target) throw new Error(tf('用法：sha256 <文件>'));
        const bytes = await sys.fs.readFile(absolute(target));
        const source = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const digest = await crypto.subtle.digest('SHA-256', source);
        const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
        return `${hex}  ${absolute(target)}`;
      }
      case 'base64': {
        const decode = args[0] === '-d';
        const source = decode ? args[1] : args[0];
        if (!source) throw new Error(tf('用法：base64 [-d] <文本|文件>'));
        if (decode) {
          let text = source;
          try {
            text = await sys.fs.readText(absolute(source));
          } catch {
            // Not a file: decode the literal argument.
          }
          return new TextDecoder().decode(Uint8Array.from(atob(text.trim()), (char) => char.charCodeAt(0)));
        }
        let bytes: Uint8Array;
        try {
          bytes = await sys.fs.readFile(absolute(source));
        } catch {
          bytes = new TextEncoder().encode(source);
        }
        let binary = '';
        for (const byte of bytes) binary += String.fromCharCode(byte);
        return btoa(binary);
      }
      case 'df': {
        const stat = await sys.fs.statfs();
        const total = (stat.totalBlocks * stat.blockSize) / (1024 * 1024);
        const free = (stat.freeBlocks * stat.blockSize) / (1024 * 1024);
        return `磁盘 ${total.toFixed(1)} MB · 可用 ${free.toFixed(1)} MB · 索引节点 ${stat.totalInodes - stat.freeInodes}/${stat.totalInodes}`;
      }
      case 'exit':
        await sys.proc.exit(0);
        return '';
      default:
        throw new Error(`未知命令：${command}（输入 help 查看可用命令）`);
    }
  };


/** Split a command line at top-level `;`, `&&` and `||`, ignoring quotes. */
function splitList(line: string): { text: string; join: ';' | '&&' | '||' }[] {
  const parts: { text: string; join: ';' | '&&' | '||' }[] = [];
  let buffer = '';
  let quote: string | null = null;
  let join: ';' | '&&' | '||' = ';';
  const push = (): void => {
    const text = buffer.trim();
    if (text !== '') parts.push({ text, join });
    buffer = '';
  };
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index] as string;
    if (quote) {
      buffer += character;
      if (character === quote && line[index - 1] !== '\\') quote = null;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      buffer += character;
      continue;
    }
    if (character === ';') {
      push();
      join = ';';
      continue;
    }
    if (character === '&' && line[index + 1] === '&') {
      push();
      join = '&&';
      index += 1;
      continue;
    }
    if (character === '|' && line[index + 1] === '|') {
      push();
      join = '||';
      index += 1;
      continue;
    }
    buffer += character;
  }
  push();
  return parts;
}

  const run = async (raw: string): Promise<void> => {
    let line = raw.trim();
    const repeat = line === '!!';
    if (repeat) {
      const previous = history.current[history.current.length - 1];
      if (!previous) {
        print(`${cwdRef.current} $ ${line}`, 'cmd');
        print(tf('没有可以重复的命令'), 'err');
        return;
      }
      line = previous;
    }
    print(`${cwdRef.current} $ ${repeat ? `!! (${line})` : line}`, 'cmd');
    if (line === '') return;
    if (!repeat) {
      history.current = [...history.current.filter((item) => item !== line), line].slice(-50);
      setHistoryList([...history.current]);
      void sys.fs.writeText(HISTORY_FILE, JSON.stringify(history.current, null, 2)).catch(() => undefined);
    }
    historyAt.current = -1;

    const runSegment = async (segment: string): Promise<string> => {
      let data = '';
      for (const stage of splitPipeline(segment)) {
        let tokens = tokenize(stage);
        const alias = tokens[0] ? aliasesRef.current[tokens[0]] : undefined;
        if (alias) tokens = [...tokenize(alias), ...tokens.slice(1)];
        tokens = tokens.map(expandVars);
        data = await execute(tokens, data);
      }
      return data;
    };

    let ok = true;
    for (const part of splitList(line)) {
      if (part.join === '&&' && !ok) continue;
      if (part.join === '||' && ok) continue;
      try {
        const data = await runSegment(part.text);
        ok = true;
        if (data === '') continue;
        for (const row of data.replace(/\n$/, '').split('\n')) print(row);
      } catch (err) {
        ok = false;
        print(describe(err), 'err');
      }
    }
  };

  const complete = async (): Promise<void> => {
    const match = /(\S*)$/.exec(input);
    const partial = match?.[1] ?? '';
    if (!partial) return;
    const head = input.slice(0, input.length - partial.length);
    if (head.trim() === '' && !partial.includes('/')) {
      const names = [...new Set([...COMMANDS, ...Object.keys(aliasesRef.current)])].sort();
      const matches = names.filter((name) => name.startsWith(partial));
      if (matches.length === 0) return;
      if (matches.length === 1) setInput(`${head}${matches[0] as string} `);
      else print(matches.join('   '));
      return;
    }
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

  const measureScreen = (): { cols: number; rows: number } => {
    const output = streamRef.current;
    const height = output?.clientHeight ?? 400;
    const width = output?.clientWidth ?? 760;
    return { cols: Math.max(40, Math.floor(width / 7.2)), rows: Math.max(6, Math.floor(height / 18) - 1) };
  };

  const submit = async (): Promise<void> => {
    if (busy) return;
    const value = input;
    setInput('');
    if (inputRef.current) inputRef.current.style.height = 'auto';
    const session = consoleRef.current;
    if (session) {
      if (value.trim() === 'exit') {
        await sys.tty.input(session.ttyId, 'exit\n');
        await new Promise((resolve) => setTimeout(resolve, 500));
        try {
          await sys.proc.kill(session.pid);
        } catch {
          // Program already exited on its own.
        }
        await sys.tty.free(session.ttyId).catch(() => undefined);
        setConsoleSession(null);
        print(tf('控制台程序已结束'));
      } else if (value.trim() !== '') {
        await sys.tty.input(session.ttyId, `${value}\n`);
      }
      return;
    }
    setBusy(true);
    try {
      const lines = value.split('\n');
      for (const line of lines) {
        if (line.trim() === '') continue;
        await run(line);
      }
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  return (
    <div className="term" onClick={() => inputRef.current?.focus()}>
      <div className="term-stream" ref={streamRef}>
      <div className="term-output" ref={scrollRef}>
        {lines.map((line, index) => (
          <div key={index} className={`term-line term-${line.kind}`}>
            {line.segments
              ? line.segments.map((segment, segmentIndex) => (
                  <span key={segmentIndex} style={{ color: segment.color }}>
                    {segment.text}
                  </span>
                ))
              : line.text}
          </div>
        ))}
      </div>
      {search ? (
        <div className="term-search">
          (reverse-i-search)`{input}':{' '}
          {history.current.filter((item) => item.toLowerCase().includes(input.toLowerCase()))[search.index] ??
            history.current.filter((item) => item.toLowerCase().includes(input.toLowerCase()))[0] ??
            tf('未找到')}
        </div>
      ) : null}
      <div className="term-input-row">
        <span className="term-prompt" ref={promptRef}>
          {consoleSession ? 'console >' : `${cwd} $`}
        </span>
        {input.includes('\n') ? null : (
          <span className="term-caret-block" style={{ left: caretX }} aria-hidden="true">
            {input[caretIndex] ?? ' '}
          </span>
        )}
        <textarea
          ref={inputRef}
          className={`term-input${input.includes('\n') ? ' is-multiline' : ''}`}
          value={input}
          rows={1}
          autoFocus
          spellCheck={false}
          onChange={(event) => {
            setInput(event.target.value);
            const el = event.currentTarget;
            el.style.height = 'auto';
            el.style.height = `${Math.min(84, el.scrollHeight)}px`;
            requestAnimationFrame(updateCaret);
          }}
          onKeyUp={updateCaret}
          onSelect={updateCaret}
          onClick={updateCaret}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (pager && (event.key === 'Escape' || event.key === 'q')) {
              event.preventDefault();
              setPager(null);
              return;
            }
            if (topOpen && event.key === 'Escape') {
              event.preventDefault();
              setTopOpen(false);
              return;
            }
            if (search) {
              const key = event.key;
              if (key === 'Escape') {
                event.preventDefault();
                setSearch(null);
                return;
              }
              if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'r') {
                event.preventDefault();
                const items = history.current.filter((item) => item.toLowerCase().includes(input.toLowerCase()));
                if (items.length > 0) setSearch({ index: (search.index + 1) % items.length });
                return;
              }
              if (key === 'Enter') {
                event.preventDefault();
                const items = history.current.filter((item) => item.toLowerCase().includes(input.toLowerCase()));
                const match = items[search.index] ?? items[0];
                if (match) setInput(match);
                setSearch(null);
                return;
              }
            }
            if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'c') {
              const chosen = window.getSelection()?.toString() ?? '';
              if (chosen.trim() !== '') {
                event.preventDefault();
                void sys.clipboard.write(chosen).catch(() => undefined);
              }
              return;
            }
            if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'v') {
              event.preventDefault();
              const target = inputRef.current;
              if (!target) return;
              const start = target.selectionStart ?? input.length;
              const end = target.selectionEnd ?? input.length;
              const current = input;
              void (async () => {
                try {
                  const text = await sys.clipboard.read();
                  if (!text) return;
                  const next = current.slice(0, start) + text + current.slice(end);
                  setInput(next);
                  requestAnimationFrame(() => target.setSelectionRange(start + text.length, start + text.length));
                } catch {
                  // Clipboard unavailable.
                }
              })();
              return;
            }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r') {
              event.preventDefault();
              if (history.current.length === 0) return;
              setSearch({ index: 0 });
              setInput('');
              return;
            }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && consoleRef.current) {
              event.preventDefault();
              const session = consoleRef.current;
              void (async () => {
                try {
                  await sys.proc.kill(session.pid);
                } catch {
                  // Already gone.
                }
                await sys.tty.free(session.ttyId).catch(() => undefined);
                setConsoleSession(null);
                        print(tf('^C 已中断控制台程序'));
              })();
              return;
            }
            if (event.key === 'Enter') {
              if (consoleRef.current && event.shiftKey) {
                return;
              }
              event.preventDefault();
              void submit();
              return;
            }
            if (event.key === 'Tab') {
              event.preventDefault();
              void complete();
              return;
            }
            if (consoleRef.current && (event.ctrlKey || event.metaKey)) {
              const key = event.key.toLowerCase();
              const target = event.currentTarget;
              const value = target.value;
              const cursor = target.selectionStart ?? 0;
              if (key === 'a') {
                event.preventDefault();
                target.setSelectionRange(0, 0);
                return;
              }
              if (key === 'e') {
                event.preventDefault();
                target.setSelectionRange(value.length, value.length);
                return;
              }
              if (key === 'u') {
                event.preventDefault();
                const next = value.slice(cursor);
                setInput(next);
                requestAnimationFrame(() => target.setSelectionRange(0, 0));
                return;
              }
              if (key === 'k') {
                event.preventDefault();
                setInput(value.slice(0, cursor));
                return;
              }
              if (event.altKey && event.key === 'Backspace') {
                event.preventDefault();
                const head = value.slice(0, cursor).replace(/\s*\S*$/, '');
                const next = head + value.slice(cursor);
                setInput(next);
                requestAnimationFrame(() => target.setSelectionRange(head.length, head.length));
                return;
              }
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
        <button
          type="button"
          className={`term-env-toggle${historyOpen ? ' is-on' : ''}`}
          title={tf('命令历史')}
          onClick={(event) => {
            event.stopPropagation();
            setHistoryOpen((value) => !value);
            setAliasOpen(false);
            setEnvOpen(false);
          }}
        >
          HIST
        </button>
        <button
          type="button"
          className={`term-env-toggle${aliasOpen ? ' is-on' : ''}`}
          title={tf('命令别名')}
          onClick={(event) => {
            event.stopPropagation();
            setAliasOpen((value) => !value);
            setEnvOpen(false);
          }}
        >
          ALIAS
        </button>
        <button
          type="button"
          className={`term-env-toggle${envOpen ? ' is-on' : ''}`}
          title={tf('环境变量')}
          onClick={(event) => {
            event.stopPropagation();
            setEnvOpen((value) => !value);
          }}
        >
          ENV
        </button>
      </div>
      </div>

      {cleared && lines.length === 0 ? (
        <div className="term-cleared">
          <span>{tf('已清屏')} · {cleared.length} {tf('行输出')}</span>
          <button
            type="button"
            className="term-cleared-button"
            onClick={() => {
              setLines(cleared);
              setCleared(null);
            }}
          >
            {tf('显示之前的输出')}
          </button>
        </div>
      ) : null}

      {pager ? (
        <div className="term-pager">
          <div className="term-env-head">
            <span className="term-pager-title">{pager.title}</span>
            <span className="term-top-meta">{pager.lines.length} {tf('行')}</span>
            <button type="button" className="term-env-close" onClick={() => setPager(null)} aria-label="close">
              ×
            </button>
          </div>
          <pre className="term-pager-body">
            {pager.lines.map((line, index) => (
              <div key={index} className="term-pager-line">
                <span className="term-pager-number">{index + 1}</span>
                <span>{line}</span>
              </div>
            ))}
          </pre>
        </div>
      ) : null}

      {topOpen ? (
        <div className="term-top">
          <div className="term-env-head">
            <span>{tf('实时进程')}</span>
            <span className="term-top-meta">
              {topRows.length} · {new Date(topAt).toLocaleTimeString(undefined, { hour12: false })}
            </span>
            <button type="button" className="term-env-close" onClick={() => setTopOpen(false)} aria-label="close">
              ×
            </button>
          </div>
          <div className="term-top-head">
            <span>PID</span>
            <span>APP</span>
            <span>CPU</span>
            <span>内存</span>
            <span>状态</span>
          </div>
          {topRows.map((row) => (
            <div key={row.pid} className="term-top-row">
              <span>{row.pid}</span>
              <span className="term-top-app">{row.appId}</span>
              <span>{row.cpuMs.toFixed(1)}ms</span>
              <span>{(row.memory / 1024 / 1024).toFixed(1)}M</span>
              <span>{row.state}</span>
            </div>
          ))}
        </div>
      ) : null}

      {historyOpen ? (
        <div className="term-env-panel term-history-panel">
          <div className="term-env-head">
            <span>{tf('命令历史')}</span>
            <button
              type="button"
              className="term-env-close"
              onClick={() => {
                history.current = [];
                setHistoryList([]);
                void sys.fs.writeText(HISTORY_FILE, '[]').catch(() => undefined);
              }}
              title={tf('清空历史')}
            >
              ⌫
            </button>
            <button type="button" className="term-env-close" onClick={() => setHistoryOpen(false)} aria-label="close">
              ×
            </button>
          </div>
          {historyList.length === 0 ? (
            <div className="term-env-empty">{tf('（历史为空）')}</div>
          ) : (
            [...historyList]
              .reverse()
              .slice(0, 20)
              .map((command, index) => (
                <button
                  key={`${command}-${index}`}
                  type="button"
                  className="term-history-row"
                  title={command}
                  onClick={() => {
                    setInput(command);
                    setHistoryOpen(false);
                    inputRef.current?.focus();
                  }}
                >
                  {command}
                </button>
              ))
          )}
        </div>
      ) : null}

      {aliasOpen ? (
        <div className="term-env-panel term-alias-panel">
          <div className="term-env-head">
            <span>{tf('命令别名')}</span>
            <button type="button" className="term-env-close" onClick={() => setAliasOpen(false)} aria-label="close">
              ×
            </button>
          </div>
          {Object.entries(aliases).length === 0 ? (
            <div className="term-env-empty">{tf('（没有别名）')}</div>
          ) : (
            Object.entries(aliases)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([name, value]) => (
                <div key={name} className="term-alias-row">
                  <button
                    type="button"
                    className="term-alias-use"
                    title={`${name}=${value}`}
                    onClick={() => {
                      setInput((previous) => previous + name);
                      setAliasOpen(false);
                      inputRef.current?.focus();
                    }}
                  >
                    <span className="term-env-name">{name}</span>
                    <span className="term-env-value">{value}</span>
                  </button>
                  <button
                    type="button"
                    className="term-alias-remove"
                    aria-label="remove"
                    onClick={() => {
                      const next = { ...aliasesRef.current };
                      delete next[name];
                      setAliases(next);
                      aliasesRef.current = next;
                      writeRc(envRef.current, next);
                    }}
                  >
                    ×
                  </button>
                </div>
              ))
          )}
          <div className="term-alias-form">
            <input
              className="term-alias-input"
              placeholder={tf('别名')}
              value={aliasDraft.name}
              onChange={(event) => setAliasDraft({ ...aliasDraft, name: event.target.value })}
            />
            <input
              className="term-alias-input"
              placeholder={tf('命令')}
              value={aliasDraft.value}
              onChange={(event) => setAliasDraft({ ...aliasDraft, value: event.target.value })}
            />
            <button
              type="button"
              className="term-env-hint"
              onClick={() => {
                const name = aliasDraft.name.trim();
                const value = aliasDraft.value.trim();
                if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name) || value === '') return;
                const next = { ...aliasesRef.current, [name]: value };
                setAliases(next);
                aliasesRef.current = next;
                writeRc(envRef.current, next);
                setAliasDraft({ name: '', value: '' });
              }}
            >
              {tf('添加')}
            </button>
          </div>
        </div>
      ) : null}

      {envOpen ? (
        <div className="term-env-panel">
          <div className="term-env-head">
            <span>{tf('环境变量')}</span>
            <button type="button" className="term-env-close" onClick={() => setEnvOpen(false)} aria-label="close">
              ×
            </button>
          </div>
          {Object.entries(env).length === 0 ? (
            <div className="term-env-empty">{tf('没有环境变量')}</div>
          ) : (
            Object.entries(env)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([name, value]) => (
                <button
                  key={name}
                  type="button"
                  className="term-env-row"
                  title={`$${name}`}
                  onClick={() => {
                    setInput((previous) => `${previous}${previous === '' || previous.endsWith(' ') ? '' : ' '}$${name}`);
                    setEnvOpen(false);
                    inputRef.current?.focus();
                  }}
                >
                  <span className="term-env-name">{name}</span>
                  <span className="term-env-value">{value}</span>
                </button>
              ))
          )}
          <div className="term-env-hint">{tf('点击变量名插入到命令行')}</div>
        </div>
      ) : null}
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
