import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { runAgent } from './lib/loop';
import { installFetchBridge } from './lib/net-bridge';
import { createMockProvider } from './lib/mock';
import { createOpenAiProvider } from './lib/openai';
import { createPiProvider } from './lib/pi-provider';
import { createPiOpenAiProvider } from './lib/pi-openai';
import { runTool, TOOL_SPECS } from './lib/tools';
import type { ChatMessage } from './lib/types';
import './style.css';

const CONFIG_FILE = '/home/.agent.json';

interface AgentConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  provider: 'mock' | 'pi' | 'pi-openai' | 'openai';
}

const EMPTY_CONFIG: AgentConfig = {
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  apiKey: '',
  provider: 'mock',
};

interface Bubble {
  role: ChatMessage['role'];
  content: string;
}

function App() {
  const [config, setConfig] = useState<AgentConfig>(EMPTY_CONFIG);
  const [showConfig, setShowConfig] = useState(true);
  const [messages, setMessages] = useState<Bubble[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [streamText, setStreamText] = useState('');
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    installFetchBridge(sys.net);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const text = await sys.fs.readText(CONFIG_FILE);
        const parsed = JSON.parse(text) as Partial<AgentConfig>;
        const parsedKey = (parsed as { apiKey?: unknown }).apiKey;
        const safe = typeof parsedKey === 'string' && !parsedKey.includes('\\u0000') ? parsedKey : '';
        setConfig({ ...EMPTY_CONFIG, ...parsed, apiKey: safe });
        if (safe) setShowConfig(false);
      } catch {
        setConfig(EMPTY_CONFIG);
      }
    })();
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo?.({ top: logRef.current.scrollHeight });
  }, [messages, streamText]);

  const append = (bubble: Bubble): void => setMessages((previous) => [...previous, bubble]);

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

  const bridgeTest = async (): Promise<void> => {
    setBusy(true);
    setStatus('用全局 fetch 请求 https://httpbin.org/uuid …');
    try {
      const response = await fetch('https://httpbin.org/uuid');
      const data = (await response.json()) as { uuid?: string };
      append({ role: 'tool', content: `fetch 桥 HTTP ${response.status}\n${JSON.stringify(data)}` });
      setStatus('网络桥自检完成');
    } catch (err) {
      append({ role: 'tool', content: `网络桥失败：${err instanceof Error ? err.message : String(err)}` });
      setStatus('网络桥自检失败');
    } finally {
      setBusy(false);
    }
  };

  const buildProvider = () => {
    if (config.provider === 'openai') {
      if (!config.apiKey) return null;
      return createOpenAiProvider({ baseUrl: config.baseUrl, model: config.model, apiKey: config.apiKey });
    }
    if (config.provider === 'pi') return createPiProvider();
    if (config.provider === 'pi-openai') {
      if (!config.apiKey) return null;
      return createPiOpenAiProvider({ model: config.model, apiKey: config.apiKey });
    }
    return createMockProvider();
  };

  const send = async (): Promise<void> => {
    const text = input.trim();
    if (text === '' || busy) return;
    const provider = buildProvider();
    if (!provider) {
      append({ role: 'assistant', content: '还没有配置模型密钥。可以先用“本地演示模型”，或填写 OpenAI 兼容端点与密钥后保存。' });
      return;
    }
    setInput('');
    append({ role: 'user', content: text });
    setBusy(true);
    setStatus(`请求 ${provider.label}…`);
    setStreamText('');
    try {
      const history: ChatMessage[] = [
        ...messages
          .filter((bubble) => bubble.role !== 'system')
          .map((bubble) => ({ role: bubble.role, content: bubble.content })),
        { role: 'user', content: text },
      ];
      await runAgent(
        provider,
        history,
        TOOL_SPECS,
        {
          onAssistant: (reply) => append({ role: 'assistant', content: reply }),
          onTool: (name, result) => append({ role: 'tool', content: `${name} → ${result.slice(0, 2000)}` }),
          onUpdate: (delta) => setStreamText((previous) => previous + delta),
        },
        runTool,
      );
      setStatus(`完成（${provider.label}）`);
    } catch (err) {
      append({ role: 'assistant', content: `请求失败：${err instanceof Error ? err.message : String(err)}` });
      setStatus('请求失败');
    } finally {
      setStreamText('');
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
            模型来源
            <select
              className="ag-select"
              value={config.provider}
              onChange={(event) => setConfig({ ...config, provider: event.target.value as AgentConfig['provider'] })}
            >
              <option value="mock">本地演示模型</option>
              <option value="pi">Pi（pi-ai faux）</option>
              <option value="pi-openai">Pi（pi-ai OpenAI，需密钥）</option>
              <option value="openai">OpenAI 兼容</option>
            </select>
          </label>
          <label>
            端点
            <input
              value={config.baseUrl}
              disabled={config.provider === 'mock' || config.provider === 'pi'}
              onChange={(event) => setConfig({ ...config, baseUrl: event.target.value })}
            />
          </label>
          <label>
            模型
            <input
              value={config.model}
              disabled={config.provider === 'mock' || config.provider === 'pi'}
              onChange={(event) => setConfig({ ...config, model: event.target.value })}
            />
          </label>
          <label>
            密钥
            <input
              type="password"
              value={config.apiKey}
              disabled={config.provider === 'mock' || config.provider === 'pi'}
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
            <button type="button" className="ag-button" onClick={() => void bridgeTest()}>
              网络桥自检
            </button>
            <span className="ag-warning">密钥明文保存，仅适合本机演示</span>
          </div>
        </section>
      ) : null}

      <div className="ag-log" ref={logRef}>
        {messages.length === 0 && streamText === '' ? (
          <div className="ag-empty">
            默认是“本地演示模型”，输入“写个文件”“读 欢迎.txt”“列目录”即可看到真实的系统调用。切换到 OpenAI 兼容并保存密钥后就是真模型驱动。
          </div>
        ) : (
          messages.map((bubble, index) => (
            <div key={index} className={`ag-message is-${bubble.role}`}>
              <span className="ag-role">{bubble.role}</span>
              <pre className="ag-text">{bubble.content}</pre>
            </div>
          ))
        )}
        {streamText !== '' ? (
          <div className="ag-message is-assistant">
            <span className="ag-role">assistant（流式）</span>
            <pre className="ag-text">{streamText}</pre>
          </div>
        ) : null}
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
