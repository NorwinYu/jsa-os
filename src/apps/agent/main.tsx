import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { path, sys } from '@js-anything/sdk';
import './style.css';

const CONFIG_FILE = '/home/.agent.json';

interface AgentConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
}

const EMPTY_CONFIG: AgentConfig = { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: '' };

interface ChatMessage {
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string;
}

interface ToolCall {
  id: string;
  function: { name: string; arguments: string };
}

const TOOL_SPECS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: '读取一个文本文件',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: '写入一个文本文件（覆盖）',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, content: { type: 'string' } },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: '把文件里的 old 文本替换成 new',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, old: { type: 'string' }, new: { type: 'string' } },
        required: ['path', 'old', 'new'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'install_app',
      description: '把一个包含 manifest.json 和 main.js 的目录安装为应用',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_dir',
      description: '列出目录内容',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    },
  },
];

const runTool = async (name: string, args: Record<string, unknown>): Promise<string> => {
  const target = typeof args['path'] === 'string' ? path.normalize(args['path']) : '';
  switch (name) {
    case 'read_file':
      return await sys.fs.readText(target);
    case 'write_file':
      await sys.fs.writeText(target, String(args['content'] ?? ''));
      return `已写入 ${target}`;
    case 'edit_file': {
      const before = await sys.fs.readText(target);
      const old = String(args['old'] ?? '');
      if (!old || !before.includes(old)) return '没有找到要替换的文本';
      await sys.fs.writeText(target, before.replace(old, String(args['new'] ?? '')));
      return `已修改 ${target}`;
    }
    case 'install_app': {
      const manifest = await sys.images.install(target);
      return `已安装应用 ${manifest.name}（${manifest.id}）`;
    }
    case 'list_dir': {
      const entries = await sys.fs.readdir(target || '/home');
      return entries.map((entry) => `${entry.type === 'dir' ? 'd' : '-'} ${entry.name}`).join('\n');
    }
    default:
      return `未知工具 ${name}`;
  }
};

function App() {
  const [config, setConfig] = useState<AgentConfig>(EMPTY_CONFIG);
  const [showConfig, setShowConfig] = useState(true);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void (async () => {
      try {
        const text = await sys.fs.readText(CONFIG_FILE);
        const parsed = JSON.parse(text) as Partial<AgentConfig>;
        setConfig({ ...EMPTY_CONFIG, ...parsed });
        if (parsed.apiKey) setShowConfig(false);
      } catch {
        setConfig(EMPTY_CONFIG);
      }
    })();
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo?.({ top: logRef.current.scrollHeight });
  }, [messages]);

  const append = (message: ChatMessage): void => setMessages((previous) => [...previous, message]);

  const saveConfig = async (): Promise<void> => {
    try {
      await sys.fs.writeText(CONFIG_FILE, JSON.stringify(config, null, 2));
      setStatus('已保存（密钥以明文存放在 /home/.agent.json）');
      setShowConfig(false);
    } catch {
      setStatus('保存失败');
    }
  };

  const selfTest = async (): Promise<void> => {
    setBusy(true);
    setStatus('运行工具自检…');
    append({ role: 'assistant', content: '开始工具自检：写文件 → 读文件 → 替换 → 列目录。' });
    try {
      const demo = '/home/agent-自检.txt';
      append({ role: 'tool', content: await runTool('write_file', { path: demo, content: '第一行\n第二行\n' }) });
      append({ role: 'tool', content: `读取：${await runTool('read_file', { path: demo })}` });
      append({ role: 'tool', content: await runTool('edit_file', { path: demo, old: '第二行', new: '第二行（已修改）' }) });
      append({ role: 'tool', content: `目录：\n${await runTool('list_dir', { path: '/home' })}` });
      setStatus('工具自检完成');
    } catch (err) {
      append({ role: 'tool', content: `失败：${err instanceof Error ? err.message : String(err)}` });
      setStatus('工具自检失败');
    } finally {
      setBusy(false);
    }
  };

  const networkTest = async (): Promise<void> => {
    setBusy(true);
    setStatus('请求 https://httpbin.org/uuid …');
    try {
      const response = await sys.net.fetch({ url: 'https://httpbin.org/uuid', timeoutMs: 15000 });
      append({ role: 'tool', content: `HTTP ${response.status}\n${response.body.slice(0, 400)}` });
      setStatus('网络自检完成');
    } catch (err) {
      append({ role: 'tool', content: `网络失败：${err instanceof Error ? err.message : String(err)}` });
      setStatus('网络自检失败');
    } finally {
      setBusy(false);
    }
  };

  const send = async (): Promise<void> => {
    const text = input.trim();
    if (text === '' || busy) return;
    setInput('');
    append({ role: 'user', content: text });
    if (!config.apiKey) {
      append({ role: 'assistant', content: '还没有配置模型密钥。可以先运“工具自检”验证文件工具，或在上方填写 OpenAI 兼容端点与密钥。' });
      return;
    }
    setBusy(true);
    setStatus('请求模型…');
    try {
      const conversation: unknown[] = [
        { role: 'system', content: '你是运行在 JS Anything 中的编程智能体，可以读写 /home 下的文件。' },
        ...messages.map((message) => ({ role: message.role, content: message.content })),
        { role: 'user', content: text },
      ];
      for (let step = 0; step < 4; step += 1) {
        const response = await sys.net.fetch({
          url: `${config.baseUrl.replace(/\/$/, '')}/chat/completions`,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
          body: JSON.stringify({ model: config.model, messages: conversation, tools: TOOL_SPECS }),
          timeoutMs: 60000,
        });
        if (response.status >= 400) {
          append({ role: 'assistant', content: `模型返回 HTTP ${response.status}\n${response.body.slice(0, 400)}` });
          break;
        }
        const data = JSON.parse(response.body) as {
          choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[];
        };
        const message = data.choices?.[0]?.message;
        if (!message) {
          append({ role: 'assistant', content: '模型没有返回内容' });
          break;
        }
        if (message.content) append({ role: 'assistant', content: message.content });
        if (!message.tool_calls || message.tool_calls.length === 0) break;
        conversation.push({ role: 'assistant', content: message.content ?? '', tool_calls: message.tool_calls });
        for (const call of message.tool_calls) {
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(call.function.arguments || '{}') as Record<string, unknown>;
          } catch {
            args = {};
          }
          const result = await runTool(call.function.name, args).catch((err: unknown) =>
            `错误：${err instanceof Error ? err.message : String(err)}`,
          );
          append({ role: 'tool', content: `${call.function.name} → ${result.slice(0, 2000)}` });
          conversation.push({ role: 'tool', content: result.slice(0, 4000), tool_call_id: call.id });
        }
      }
      setStatus('完成');
    } catch (err) {
      append({ role: 'assistant', content: `请求失败：${err instanceof Error ? err.message : String(err)}` });
      setStatus('请求失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ag">
      <header className="ag-head">
        <span className="ag-title">智能体</span>
        <span className="ag-status">{status}</span>
        <button type="button" className="ag-button" onClick={() => setShowConfig((value) => !value)}>
          {showConfig ? '收起设置' : '模型设置'}
        </button>
      </header>

      {showConfig ? (
        <section className="ag-config">
          <label>
            端点
            <input value={config.baseUrl} onChange={(event) => setConfig({ ...config, baseUrl: event.target.value })} />
          </label>
          <label>
            模型
            <input value={config.model} onChange={(event) => setConfig({ ...config, model: event.target.value })} />
          </label>
          <label>
            密钥
            <input
              type="password"
              value={config.apiKey}
              onChange={(event) => setConfig({ ...config, apiKey: event.target.value })}
            />
          </label>
          <div className="ag-config-actions">
            <button type="button" className="ag-button is-primary" onClick={() => void saveConfig()}>
              保存
            </button>
            <button type="button" className="ag-button" onClick={() => void networkTest()}>
              网络自检
            </button>
            <span className="ag-warning">密钥明文保存，仅适合本机演示</span>
          </div>
        </section>
      ) : null}

      <div className="ag-log" ref={logRef}>
        {messages.length === 0 ? (
          <div className="ag-empty">
            点“工具自检”验证文件工具，或填写模型后直接对话。文件读写都经过系统调用，监视面板里能看到。
          </div>
        ) : (
          messages.map((message, index) => (
            <div key={index} className={`ag-message is-${message.role}`}>
              <span className="ag-role">{message.role}</span>
              <pre className="ag-text">{message.content}</pre>
            </div>
          ))
        )}
      </div>

      <footer className="ag-composer">
        <textarea
          value={input}
          placeholder="给智能体一个任务，Enter 发送，Shift+Enter 换行"
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <div className="ag-actions">
          <button type="button" className="ag-button" disabled={busy} onClick={() => void selfTest()}>
            工具自检
          </button>
          <button type="button" className="ag-button is-primary" disabled={busy} onClick={() => void send()}>
            发送
          </button>
        </div>
      </footer>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
