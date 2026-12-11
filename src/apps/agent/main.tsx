import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sys } from '@js-anything/sdk';
import { runAgent } from './lib/loop';
import { installFetchBridge } from './lib/net-bridge';
import { latestSession, listSessions, newSessionId, saveSession } from './lib/sessions';
import { createMockProvider } from './lib/mock';
import { createOpenAiProvider } from './lib/openai';
import { createPiProvider } from './lib/pi-provider';
import { createPiOpenAiProvider } from './lib/pi-openai';
import { runTool, TOOL_SPECS } from './lib/tools';
import type { ChatMessage } from './lib/types';
import { documentLanguage, tr, type Language } from '../../shared/i18n';
import './style.css';

const CONFIG_FILE = '/home/.agent.json';

interface AgentConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  provider: 'mock' | 'pi' | 'pi-openai' | 'pi-deepseek' | 'openai';
}

const EMPTY_CONFIG: AgentConfig = {
  baseUrl: 'https://api.openai.com/v1',
  model: 'deepseek-flash',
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
  const [mode, setMode] = useState<'tui' | 'chat'>('tui');
  const [language, setLanguage] = useState<Language>(() => documentLanguage());
  const [sessionId, setSessionId] = useState(() => newSessionId());
  const [restoring, setRestoring] = useState(true);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    installFetchBridge(sys.net);
    const refresh = (): void => setLanguage(documentLanguage());
    refresh();
    const off = sys.on('theme.change', refresh);
    return () => {
      off();
    };
  }, []);

  useEffect(() => {
    void (async () => {
      const session = await latestSession();
      if (session) {
        setSessionId(session.id);
        setMessages(session.messages.filter((message) => message.role !== 'system'));
      }
      setRestoring(false);
    })();
  }, []);

  useEffect(() => {
    if (restoring) return;
    if (!messages.some((message) => message.role === 'user')) return;
    const timer = setTimeout(() => {
      void saveSession({
        id: sessionId,
        title: messages.find((message) => message.role === 'user')?.content.slice(0, 40) ?? tr(language, 'ag.newSession'),
        updatedAt: Date.now(),
        messages: messages as ChatMessage[],
      }).catch(() => undefined);
    }, 600);
    return () => clearTimeout(timer);
  }, [messages, sessionId, restoring]);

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
      setStatus(tr(language, 'ag.saved'));
      setShowConfig(false);
    } catch {
      setStatus(tr(language, 'ag.saveFailed'));
    }
  };

  const selfTest = async (): Promise<void> => {
    setBusy(true);
    setStatus(tr(language, 'ag.selfTestRunning'));
    append({ role: 'assistant', content: '开始工具自检：写文件 → 读文件 → 替换 → 列目录。' });
    try {
      const demo = '/home/agent-自检.txt';
      append({ role: 'tool', content: await runTool('write_file', { path: demo, content: '第一行\n第二行\n' }) });
      append({ role: 'tool', content: `读取：${await runTool('read_file', { path: demo })}` });
      append({ role: 'tool', content: await runTool('edit_file', { path: demo, old: '第二行', new: '第二行（已修改）' }) });
      append({ role: 'tool', content: `目录：\n${await runTool('list_dir', { path: '/home' })}` });
      setStatus(tr(language, 'ag.selfTestDone'));
    } catch (err) {
      append({ role: 'tool', content: `失败：${err instanceof Error ? err.message : String(err)}` });
      setStatus(tr(language, 'ag.selfTestFailed'));
    } finally {
      setBusy(false);
    }
  };

  const networkTest = async (): Promise<void> => {
    setBusy(true);
    setStatus(tr(language, 'ag.netRunning'));
    try {
      const response = await sys.net.fetch({ url: 'https://httpbin.org/uuid', timeoutMs: 15000 });
      append({ role: 'tool', content: `HTTP ${response.status}\n${response.body.slice(0, 400)}` });
      setStatus(tr(language, 'ag.netDone'));
    } catch (err) {
      append({ role: 'tool', content: `网络失败：${err instanceof Error ? err.message : String(err)}` });
      setStatus(tr(language, 'ag.netFailed'));
    } finally {
      setBusy(false);
    }
  };

  const bridgeTest = async (): Promise<void> => {
    setBusy(true);
    setStatus(tr(language, 'ag.bridgeRunning'));
    try {
      const response = await fetch('https://httpbin.org/uuid');
      const data = (await response.json()) as { uuid?: string };
      append({ role: 'tool', content: `fetch 桥 HTTP ${response.status}\n${JSON.stringify(data)}` });
      setStatus(tr(language, 'ag.bridgeDone'));
    } catch (err) {
      append({ role: 'tool', content: `网络桥失败：${err instanceof Error ? err.message : String(err)}` });
      setStatus(tr(language, 'ag.bridgeFailed'));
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
      return createPiOpenAiProvider({ model: config.model, apiKey: config.apiKey, vendor: 'openai' });
    }
    if (config.provider === 'pi-deepseek') {
      if (!config.apiKey) return null;
      return createPiOpenAiProvider({ model: config.model, apiKey: config.apiKey, vendor: 'deepseek' });
    }
    return createMockProvider();
  };

  const slash = async (line: string): Promise<boolean> => {
    const [command, ...rest] = line.slice(1).split(' ');
    const argument = rest.join(' ').trim();
    switch (command) {
      case 'help':
        append({ role: 'system', content: tr(language, 'agent.help') });
        return true;
      case 'model':
        if (!argument) {
          append({ role: 'system', content: `${tr(language, 'agent.currentModel')}: ${config.model}` });
        } else {
          setConfig((previous) => ({ ...previous, model: argument }));
          append({ role: 'system', content: `${tr(language, 'agent.switchedModel')} ${argument}` });
        }
        return true;
      case 'provider':
        if (!argument) {
          append({ role: 'system', content: `${tr(language, 'agent.currentProvider')}: ${config.provider}` });
        } else {
          setConfig((previous) => ({ ...previous, provider: argument as AgentConfig['provider'] }));
          append({ role: 'system', content: `${tr(language, 'agent.switchedProvider')} ${argument}` });
        }
        return true;
      case 'tools':
        append({ role: 'system', content: TOOL_SPECS.map((tool) => `${tool.name}  ${tool.description}`).join('\n') });
        return true;
      case 'clear':
        setMessages([]);
        setStreamText('');
        return true;
      case 'new':
        setMessages([]);
        setStreamText('');
        setSessionId(newSessionId());
        append({ role: 'system', content: tr(language, 'agent.newSession') });
        return true;
      case 'sessions': {
        const sessions = await listSessions();
        append({
          role: 'system',
          content:
            sessions.length === 0
              ? tr(language, 'agent.noSessions')
              : sessions
                  .slice(0, 10)
                  .map(
                    (session) =>
                      `${session.id === sessionId ? '*' : ' '} ${session.id}  ${new Date(session.updatedAt).toLocaleString('zh-CN', { hour12: false })}  ${session.title}`,
                  )
                  .join('\n'),
        });
        return true;
      }
      case 'resume': {
        const sessions = (await listSessions()).filter(
          (session) => session.messages.some((message) => message.role === 'user' || message.role === 'assistant'),
        );
        const target = sessions.find((session) => session.id === argument) ?? sessions[0];
        if (!target) {
          append({ role: 'system', content: tr(language, 'agent.noSessionsToResume') });
          return true;
        }
        setSessionId(target.id);
        setMessages([{ role: 'system', content: `${tr(language, 'agent.resumed')} ${target.id}` }, ...target.messages]);
        return true;
      }
      case 'chat':
        setMode('chat');
        return true;
      default:
        append({ role: 'system', content: `${tr(language, 'agent.unknownCommand')} /${command} — ${tr(language, 'agent.tryHelp')}` });
        return true;
    }
  };

  const send = async (): Promise<void> => {
    const text = input.trim();
    if (text === '' || busy) return;
    if (text.startsWith('/')) {
      setInput('');
      if (await slash(text)) return;
    }
    const provider = buildProvider();
    if (!provider) {
      append({ role: 'assistant', content: tr(language, 'ag.needKey') });
      return;
    }
    setInput('');
    append({ role: 'user', content: text });
    setBusy(true);
    setStatus(tr(language, 'ag.requesting').replace('{label}', provider.label));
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
      setStatus(tr(language, 'ag.done').replace('{label}', provider.label));
    } catch (err) {
      append({ role: 'assistant', content: tr(language, 'ag.requestFailed').replace('{msg}', err instanceof Error ? err.message : String(err)) });
      setStatus(tr(language, 'ag.requestFailedShort'));
    } finally {
      setStreamText('');
      setBusy(false);
    }
  };

  return (
    <div className="ag">
      <header className="ag-head">
        <span className="ag-title">{tr(language, 'agent.title')}</span>
        <span className="ag-status">{status}</span>
        <button type="button" className="ag-button" onClick={() => setMode(mode === 'tui' ? 'chat' : 'tui')}>
          {mode === 'tui' ? tr(language, 'agent.showChat') : tr(language, 'agent.showTui')}
        </button>
        <button type="button" className="ag-button" onClick={() => setShowConfig((value) => !value)}>
          {showConfig ? tr(language, 'agent.hideSettings') : tr(language, 'agent.settings')}
        </button>
      </header>

      {showConfig ? (
        <section className="ag-config">
          <label>
            {tr(language, 'agent.modelSource')}
            <select
              className="ag-select"
              value={config.provider}
              onChange={(event) => setConfig({ ...config, provider: event.target.value as AgentConfig['provider'] })}
            >
              <option value="mock">{tr(language, 'ag.mock')}</option>
              <option value="pi">Pi（pi-ai faux）</option>
              <option value="pi-openai">{tr(language, 'ag.piOpenai')}</option>
              <option value="pi-deepseek">{tr(language, 'ag.piDeepseek')}</option>
              <option value="openai">{tr(language, 'ag.openaiCompat')}</option>
            </select>
          </label>
          <label>
            {tr(language, 'agent.endpoint')}
            <input
              value={config.baseUrl}
              disabled={config.provider === 'mock' || config.provider === 'pi'}
              onChange={(event) => setConfig({ ...config, baseUrl: event.target.value })}
            />
          </label>
          <label>
            {tr(language, 'agent.model')}
            <input
              value={config.model}
              disabled={config.provider === 'mock' || config.provider === 'pi'}
              onChange={(event) => setConfig({ ...config, model: event.target.value })}
            />
          </label>
          <label>
            {tr(language, 'agent.apiKey')}
            <input
              type="password"
              value={config.apiKey}
              disabled={config.provider === 'mock' || config.provider === 'pi'}
              onChange={(event) => setConfig({ ...config, apiKey: event.target.value })}
            />
          </label>
          <div className="ag-config-actions">
            <button type="button" className="ag-button is-primary" onClick={() => void saveConfig()}>
              {tr(language, 'agent.save')}
            </button>
            <button type="button" className="ag-button" onClick={() => void networkTest()}>
              {tr(language, 'agent.test')}
            </button>
            <button type="button" className="ag-button" onClick={() => void bridgeTest()}>
              {tr(language, 'agent.bridgeTest')}
            </button>
            <span className="ag-warning">{tr(language, 'agent.keyWarning')}</span>
          </div>
        </section>
      ) : null}

      {mode === 'tui' ? (
        <div className="tui" ref={logRef}>
          <div className="tui-lines">
            {messages.length === 0 && streamText === '' ? (
              <div className="tui-dim">
                {tr(language, 'agent.tuiHint')}
                {'\n'}
                {tr(language, 'agent.currentProvider')}: {config.provider} · {tr(language, 'agent.statusModel')}: {config.model}
              </div>
            ) : null}
            {messages.map((bubble, index) => (
              <div key={index} className={`tui-line is-${bubble.role}`}>
                {bubble.role === 'user' ? (
                  <span>
                    <span className="tui-prompt">&gt; </span>
                    {bubble.content}
                  </span>
                ) : bubble.role === 'tool' ? (
                  <span className="tui-tool">● {bubble.content}</span>
                ) : bubble.role === 'system' ? (
                  <span className="tui-dim">{bubble.content}</span>
                ) : (
                  <span className="tui-text">{bubble.content}</span>
                )}
              </div>
            ))}
            {streamText !== '' ? <div className="tui-line is-assistant">{streamText}</div> : null}
          </div>
          <div className="tui-input-row">
            <span className="tui-input-prompt">&gt;</span>
            <textarea
              className="tui-input"
              value={input}
              rows={1}
              placeholder={tr(language, 'agent.tuiPlaceholder')}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
            />
          </div>
          <div className="tui-status">
            <span>{busy ? `● ${tr(language, 'agent.running')}` : `○ ${tr(language, 'agent.idle')}`}</span>
            <span>{config.provider}</span>
            <span>{config.model}</span>
            <span className="tui-dim">
              {tr(language, 'agent.session')} {sessionId.slice(-8)}
            </span>
            <span className="tui-dim">{tr(language, 'agent.ctrlL')}</span>
          </div>
        </div>
      ) : (
      <>
      <div className="ag-log" ref={logRef}>
        {messages.length === 0 && streamText === '' ? (
          <div className="ag-empty">
            {tr(language, 'agent.empty')}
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
            <span className="ag-role">{tr(language, 'ag.streaming')}</span>
            <pre className="ag-text">{streamText}</pre>
          </div>
        ) : null}
      </div>

      <footer className="ag-composer">
        <textarea
          value={input}
          placeholder={tr(language, 'agent.placeholder')}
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
            {tr(language, 'agent.selfTest')}
          </button>
          <button type="button" className="ag-button is-primary" disabled={busy} onClick={() => void send()}>
            {tr(language, 'agent.send')}
          </button>
        </div>
      </footer>
      </>
      )}
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<App />);
