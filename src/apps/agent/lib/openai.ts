import { sys } from '@js-anything/sdk';
import type { ChatMessage, ModelProvider, ModelReply, ToolCall, ToolSpec } from './types';

interface Config {
  baseUrl: string;
  model: string;
  apiKey: string;
}

interface WireToolCall {
  id?: string;
  function?: { name?: string; arguments?: string };
}

const toWire = (messages: ChatMessage[], tools: ToolSpec[]): unknown[] => {
  const system = '你是运行在 JS Anything 中的编程智能体，可以读写 /home 下的文件。';
  return [
    { role: 'system', content: system },
    ...messages.map((message) => {
      if (message.role === 'tool') {
        return { role: 'tool', tool_call_id: message.toolCallId ?? 'unknown', content: message.content };
      }
      if (message.role === 'assistant' && message.toolCalls && message.toolCalls.length > 0) {
        return {
          role: 'assistant',
          content: message.content || null,
          tool_calls: message.toolCalls.map((call) => ({
            id: call.id,
            type: 'function',
            function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) },
          })),
        };
      }
      return { role: message.role, content: message.content };
    }),
    { ...{ tools: tools.map((tool) => ({ type: 'function', function: tool })) } },
  ];
};

const parseReply = (raw: string): ModelReply => {
  const data = JSON.parse(raw) as { choices?: { message?: { content?: string; tool_calls?: WireToolCall[] } }[] };
  const message = data.choices?.[0]?.message;
  const toolCalls: ToolCall[] = [];
  for (const call of message?.tool_calls ?? []) {
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(call.function?.arguments ?? '{}') as Record<string, unknown>;
    } catch {
      args = {};
    }
    toolCalls.push({ id: call.id ?? `call-${toolCalls.length}`, name: call.function?.name ?? '', args });
  }
  return { text: message?.content ?? '', toolCalls };
};

/** OpenAI-compatible chat completions, streamed through the kernel's net syscall. */
export const createOpenAiProvider = (config: Config): ModelProvider => ({
  id: 'openai',
  label: `OpenAI 兼容 · ${config.model}`,
  complete: async (messages, tools, onDelta): Promise<ModelReply> => {
    const body = JSON.stringify({
      model: config.model,
      stream: true,
      messages: toWire(messages, tools).slice(0, -1),
      tools: tools.map((tool) => ({ type: 'function', function: tool })),
    });
    const open = await sys.net.open({
      url: `${config.baseUrl.replace(/\/$/, '')}/chat/completions`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body,
      timeoutMs: 60000,
    });
    if (open.status >= 400) {
      const fallback = await sys.net.fetch({
        url: `${config.baseUrl.replace(/\/$/, '')}/chat/completions`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
        body: JSON.stringify({ model: config.model, messages: toWire(messages, tools).slice(0, -1), tools: tools.map((tool) => ({ type: 'function', function: tool })) }),
        timeoutMs: 60000,
      });
      if (fallback.status >= 400) throw new Error(`HTTP ${fallback.status}: ${fallback.body.slice(0, 200)}`);
      return parseReply(fallback.body);
    }

    return await new Promise<ModelReply>((resolve, reject) => {
      let buffer = '';
      let text = '';
      const calls: { id?: string; name?: string; arguments?: string }[] = [];
      const stopData = sys.on('net.data', (data) => {
        const chunk = data as { id?: number; text?: string };
        if (chunk.id !== open.id || typeof chunk.text !== 'string') return;
        buffer += chunk.text;
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';
        for (const event of events) {
          for (const line of event.split('\n')) {
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload) as {
                choices?: { delta?: { content?: string; tool_calls?: (WireToolCall & { index?: number })[] } }[];
              };
              const delta = parsed.choices?.[0]?.delta;
              if (delta?.content) {
                text += delta.content;
                onDelta?.(delta.content);
              }
              for (const call of delta?.tool_calls ?? []) {
                const index = call.index ?? 0;
                calls[index] = calls[index] ?? {};
                const slot = calls[index] as { id?: string; name?: string; arguments?: string };
                if (call.id) slot.id = call.id;
                if (call.function?.name) slot.name = (slot.name ?? '') + call.function.name;
                if (call.function?.arguments) slot.arguments = (slot.arguments ?? '') + call.function.arguments;
              }
            } catch {
              // Ignore malformed SSE lines.
            }
          }
        }
      });
      const stopEnd = sys.on('net.end', (data) => {
        const end = data as { id?: number; ok?: boolean; error?: string };
        if (end.id !== open.id) return;
        cleanup();
        if (end.ok === false) {
          reject(new Error(end.error ?? 'network error'));
          return;
        }
        const toolCalls: ToolCall[] = calls.map((call, index) => {
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(call.arguments ?? '{}') as Record<string, unknown>;
          } catch {
            args = {};
          }
          return { id: call.id ?? `call-${index}`, name: call.name ?? '', args };
        });
        resolve({ text, toolCalls });
      });
      const cleanup = (): void => {
        stopData();
        stopEnd();
      };
    });
  },
});
