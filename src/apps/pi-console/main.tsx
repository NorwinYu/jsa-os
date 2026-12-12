import { sys } from '@js-anything/sdk';
import { documentLanguage, tr } from '../../shared/i18n';
import type { ChatMessage } from '../agent/lib/types';
import { createMockProvider } from '../agent/lib/mock';
import { createOpenAiProvider } from '../agent/lib/openai';
import type { ModelProvider } from '../agent/lib/types';
import { runAgent } from '../agent/lib/loop';
import { TOOL_SPECS, runTool } from '../agent/lib/tools';
import { listSessions, newSessionId, saveSession } from '../agent/lib/sessions';
import { installFetchBridge } from '../agent/lib/net-bridge';
import { createPiOpenAiProvider } from '../agent/lib/pi-openai';

// `pi` as a console program: it owns a tty, so the terminal can run it inline.
const ttyId = Number(sys.args[0] ?? '-1');
const history: ChatMessage[] = [];
const HISTORY_FILE = '/home/.pi-console-history.json';
let sessionId = newSessionId();

const titleOf = (): string => {
  const first = history.find((message) => message.role === 'user');
  const text = (first?.content ?? '').replace(/\s+/g, ' ').trim();
  return text === '' ? t('agent.newSession') : text.slice(0, 40);
};

const persistSession = async (): Promise<void> => {
  await saveSession({ id: sessionId, title: titleOf(), updatedAt: Date.now(), messages: history.slice(-80) });
};

const cyan = (text: string): string => `\u001b[36m${text}\u001b[0m`;
const green = (text: string): string => `\u001b[32m${text}\u001b[0m`;
const dim = (text: string): string => `\u001b[90m${text}\u001b[0m`;
const t = (key: string): string => tr(documentLanguage(), key);

interface AgentConfig {
  provider?: string;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
}

const loadProvider = async (): Promise<{
  provider: ModelProvider;
  label: string;
  kind: ProviderKind;
  model: string;
  config: AgentConfig | null;
}> => {
  try {
    const text = await sys.fs.readText('/home/.agent.json');
    const config = JSON.parse(text) as AgentConfig;
    const kind = normalizeKind(config.provider);
    const provider = config.apiKey || kind === 'mock' ? providerFor(kind, config) : null;
    if (provider) {
      return { provider, label: provider.label ?? kind, kind, model: config.model ?? '', config };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!message.includes('ENOENT')) await write(dim(`[config] 读取失败：${message}`));
  }
  return { provider: createMockProvider(), label: t('agent.mockHint'), kind: 'mock', model: '', config: null };
};

const write = async (text: string): Promise<void> => {
  await sys.tty.write(ttyId, text.endsWith('\n') ? text : `${text}\n`);
};

const drawHeader = async (): Promise<void> => {
  const status =
    green('pi') + dim(` · ${agent.label} · ${t('console.messages')} ${history.length} · ${t('console.hint')}`);
  await sys.tty.write(ttyId, `\u001b[s\u001b[1;1H\u001b[K${status}\u001b[u`);
};

const saveHistory = async (): Promise<void> => {
  try {
    await sys.fs.writeText(HISTORY_FILE, JSON.stringify(history.slice(-40), null, 2));
  } catch {
    // History is best effort.
  }
};

const runTask = async (task: string): Promise<void> => {
  const startedAt = Date.now();
  history.push({ role: 'user', content: task });
  const assistantTexts: string[] = [];
  await drawHeader();
  let pending = '';
  let pumping = false;
  let streamed = false;
  const pump = (): void => {
    if (pumping) return;
    pumping = true;
    void (async () => {
      while (pending !== '') {
        const chunk = pending;
        pending = '';
        streamed = true;
        await sys.tty.write(ttyId, chunk);
      }
      pumping = false;
    })();
  };
  await runAgent(
    agent.provider,
    history,
    TOOL_SPECS,
    {
      onAssistant: (text) => assistantTexts.push(text),
      onTool: (name, result) => {
        const line = cyan(`\u25cf ${name} \u2192 ${result.split('\n')[0]}`);
        history.push({ role: 'assistant', content: line });
        void write(line);
      },
      onUpdate: (delta) => {
        pending += delta;
        pump();
      },
    },
    runTool,
  );
  if (pending !== '') {
    await sys.tty.write(ttyId, pending);
    pending = '';
  }
  if (streamed) await sys.tty.write(ttyId, '\n');
  // Deltas already printed the answer; only print it again when nothing streamed.
  if (!streamed) {
    for (const text of assistantTexts) {
      await write(text);
      history.push({ role: 'assistant', content: text });
    }
  }
  await drawHeader();
  await saveHistory();
  await persistSession();
  // Short answers are already on screen; only ping for work that took a while.
  if (Date.now() - startedAt > 6000) {
    const summary = assistantTexts[assistantTexts.length - 1] ?? '';
    void sys.notify(t('notify.taskDone'), (summary.split('\n')[0] ?? '').slice(0, 80)).catch(() => undefined);
  }
};

type ProviderKind = 'mock' | 'deepseek';

const KINDS: ProviderKind[] = ['mock', 'deepseek'];

/** Providers written by older builds collapse onto the two supported kinds. */
const normalizeKind = (raw: string | undefined): ProviderKind => (raw === 'mock' ? 'mock' : 'deepseek');

const agent = {
  provider: createMockProvider() as ModelProvider,
  label: '本地演示模型',
  kind: 'mock' as ProviderKind,
  model: '',
  config: null as AgentConfig | null,
};

const providerFor = (kind: ProviderKind, config: AgentConfig): ModelProvider | null => {
  switch (kind) {
    case 'mock':
      return createMockProvider();
    case 'deepseek':
      return config.apiKey
        ? createPiOpenAiProvider({ model: config.model || 'deepseek-flash', apiKey: config.apiKey, vendor: 'deepseek' })
        : null;
    default:
      return createMockProvider();
  }
};

const applyKind = (kind: ProviderKind, model?: string): string => {
  const config: AgentConfig = { ...(agent.config ?? {}), provider: kind, model: model ?? agent.model ?? '' };
  const provider = providerFor(kind, config);
  if (!provider) return t('agent.needKey');
  agent.provider = provider;
  agent.kind = kind;
  agent.model = config.model ?? '';
  agent.config = config;
  agent.label = provider.label ?? kind;
  void sys.fs.writeText('/home/.agent.json', JSON.stringify(config, null, 2)).catch(() => undefined);
  return `${t('agent.currentProvider')}: ${kind}${agent.model ? ' · ' + agent.model : ''}`;
};

const handleCommand = async (line: string): Promise<boolean> => {
  const [raw, ...rest] = line.slice(1).split(' ');
  const argument = rest.join(' ').trim();
  switch (raw) {
    case 'help':
      await write(
        [
          '/help            show commands',
          '/model <name>    switch model (real provider)',
          '/provider <kind> mock | openai',
          '/clear           clear the transcript',
          '/status          show provider and history size',
          '/tools           list agent tools',
          '/new             start a new session',
          '/sessions        list saved sessions',
          '/resume <id>     resume a session (latest by default)',
          '/tool <name> <json>  run one tool directly',
          '/self-test      call the model once to verify the key',
        ].join('\n'),
      );
      return true;
    case 'clear':
      history.length = 0;
      await sys.tty.write(ttyId, '\u001b[2J');
      await drawHeader();
      return true;
    case 'model': {
      if (!argument) {
        await write(`${t('agent.currentModel')}: ${agent.model || '(mock)'}`);
        return true;
      }
      await write(applyKind(agent.kind, argument));
      await drawHeader();
      return true;
    }
    case 'provider': {
      if (!argument) {
        await write(`${t('agent.currentProvider')}: ${agent.kind}`);
        return true;
      }
      if (!(KINDS as string[]).includes(argument)) {
        await write(`provider must be one of: ${KINDS.join(' | ')}`);
        return true;
      }
      await write(applyKind(argument as ProviderKind));
      await drawHeader();
      return true;
    }
    case 'tools':
      await write(
        TOOL_SPECS.map((tool) => `${tool.name}  ${tool.description}`).join('\n') || t('agent.noTools'),
      );
      return true;
    case 'new':
      sessionId = newSessionId();
      history.length = 0;
      await persistSession();
      await sys.tty.write(ttyId, '\u001b[2J\r\n');
      await drawHeader();
      await write(t('agent.newSession'));
      return true;
    case 'sessions': {
      const sessions = await listSessions();
      if (sessions.length === 0) {
        await write(t('agent.noSessions'));
        return true;
      }
      await write(
        sessions
          .slice(0, 10)
          .map(
            (session) =>
              `${session.id === sessionId ? '*' : ' '} ${session.id}  ${new Date(session.updatedAt).toLocaleString('zh-CN', { hour12: false })}  ${session.title}`,
          )
          .join('\n'),
      );
      return true;
    }
    case 'resume': {
      const sessions = await listSessions();
      const match = argument === ''
        ? sessions[0]
        : sessions.find((session) => session.id === argument) ??
          sessions.find((session) => session.id.startsWith(argument));
      if (!match) {
        await write(t('agent.noSessions'));
        return true;
      }
      sessionId = match.id;
      history.length = 0;
      history.push(...match.messages.slice(-40));
      await sys.tty.write(ttyId, '\u001b[2J\r\n');
      await drawHeader();
      await write(`${t('console.restored')} ${history.length} ${t('console.messages')} · ${match.title}`);
      return true;
    }
    case 'self-test':
    case 'selftest': {
      if (agent.kind === 'mock') {
        await write('当前是 mock 来源，自检没有意义；先 /provider deepseek');
        return true;
      }
      const started = Date.now();
      await write(`${t('agent.selfTestRunning')} · ${agent.kind} · ${agent.model || 'default'}`);
      try {
        const reply = await agent.provider.complete(
          [{ role: 'user', content: 'Reply with the single word: ok' }],
          [],
        );
        const ms = Date.now() - started;
        await write(`\u001b[32m✓\u001b[0m ${ms}ms · ${reply.text.slice(0, 200) || '(empty)'}`);
      } catch (err) {
        await write(`\u001b[31m✗\u001b[0m ${err instanceof Error ? err.message : String(err)}`);
      }
      return true;
    }
    case 'tool': {
      const [name, ...json] = argument.split(' ');
      if (!name) {
        await write('usage: /tool <name> <json-args>');
        return true;
      }
      try {
        const args = json.length > 0 ? (JSON.parse(json.join(' ')) as Record<string, unknown>) : {};
        const result = await runTool(name, args);
        await write(result.length > 1500 ? `${result.slice(0, 1500)}…` : result);
      } catch (err) {
        await write(`tool failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return true;
    }
    case 'status':
      await write(`${t('agent.currentProvider')}: ${agent.kind} · ${agent.label} · ${history.length} messages`);
      return true;
    default:
      await write(`${t('agent.unknownCommand')} /${raw} — ${t('agent.tryHelp')}`);
      return true;
  }
};


const main = async (): Promise<void> => {
  try {
    await runMain();
  } catch (err) {
    try {
      await write(`\u001b[31m[pi-console error] ${err instanceof Error ? err.message : String(err)}\u001b[0m`);
    } catch {
      // Nothing else we can do.
    }
  }
};

const runMain = async (): Promise<void> => {
  installFetchBridge({ fetch: (options) => sys.net.fetch(options) });
  try {
    const sessions = await listSessions();
    const latest = sessions[0];
    if (latest) {
      sessionId = latest.id;
      history.push(...latest.messages.slice(-40));
    } else {
      // Migrate the single-file history written by older builds.
      const raw = await sys.fs.readText(HISTORY_FILE);
      const restored = JSON.parse(raw) as ChatMessage[];
      if (Array.isArray(restored) && restored.length > 0) history.push(...restored.slice(-40));
    }
  } catch {
    // First run.
  }
  const loaded = await loadProvider();
  agent.provider = loaded.provider;
  agent.label = loaded.label;
  agent.kind = loaded.kind;
  agent.model = loaded.model;
  agent.config = loaded.config;
  const size = await sys.tty.size(ttyId);
  await sys.tty.write(ttyId, '\u001b[2J');
  await sys.tty.write(ttyId, `\u001b[2;${size.rows}r\u001b[2;1H`);
  await drawHeader();
  if (history.length > 0) await write(dim(`${t('console.restored')} ${history.length} ${t('console.messages')}`));
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 120));
    const input = await sys.tty.readInput(ttyId);
    for (const raw of input.split('\n')) {
      const line = raw.replace(/\r$/, '');
      if (line === '') continue;
      if (line.startsWith('/')) {
        await handleCommand(line);
        continue;
      }
      if (line === 'exit') {
        await write('bye');
        await sys.proc.exit(0);
        return;
      }
      await runTask(line);
    }
  }
};

void main();
