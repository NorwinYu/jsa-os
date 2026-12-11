import {
  createModels,
  type AssistantMessage,
  type AuthContext,
  type Credential,
  type CredentialStore,
  type Message,
  type Model,
  type ToolCall as PiToolCall,
} from '@earendil-works/pi-ai';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { deepseekProvider } from '@earendil-works/pi-ai/providers/deepseek';
import type { ChatMessage, ModelProvider, ModelReply, ToolCall, ToolSpec } from './types';

interface Config {
  model: string;
  apiKey: string;
  vendor?: 'openai' | 'deepseek';
}

const ZERO_USAGE = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
} as unknown as AssistantMessage['usage'];

/**
 * pi-ai backed provider: a real provider (OpenAI or DeepSeek) registered in a
 * pi-ai models registry with an in-memory credential store. The agent loop keeps
 * passing plain strings, so this adapter maintains the pi-ai transcript itself,
 * including ToolResult messages keyed by toolCallId.
 */
export const createPiOpenAiProvider = (config: Config): ModelProvider => {
  const vendor = config.vendor ?? 'openai';
  const credential: Credential = { type: 'api_key', key: config.apiKey };
  const store: CredentialStore = {
    read: async (providerId) => (providerId === vendor ? credential : undefined),
    list: async () => [{ providerId: vendor, type: 'api_key' }],
    modify: async (providerId, fn) => fn(providerId === vendor ? credential : undefined),
    delete: async () => undefined,
  };
  const authContext: AuthContext = { env: async () => undefined, fileExists: async () => false };
  const models = createModels({ credentials: store, authContext });
  models.setProvider(vendor === 'deepseek' ? deepseekProvider() : openaiProvider());

  const transcript: Message[] = [];
  const pending: PiToolCall[] = [];
  let consumed = 0;
  let lastReplyText = '';

  const absorb = (messages: ChatMessage[], model: Model<never> | undefined, tools: ToolSpec[]): void => {
    for (const message of messages.slice(consumed)) {
      if (message.role === 'user') {
        transcript.push({ role: 'user', content: message.content, timestamp: Date.now() });
      } else if (message.role === 'assistant') {
        if (message.content === lastReplyText) continue;
        transcript.push({
          role: 'assistant',
          content: [{ type: 'text', text: message.content }],
          api: 'openai-completions',
          provider: vendor,
          model: config.model,
          usage: ZERO_USAGE,
          stopReason: 'stop',
        } as unknown as AssistantMessage);
      } else if (message.role === 'tool') {
        const call = pending.shift();
        transcript.push({
          role: 'toolResult',
          toolCallId: call?.id ?? 'unknown',
          toolName: call?.name ?? 'tool',
          content: [{ type: 'text', text: message.content }],
          isError: false,
          timestamp: Date.now(),
        });
      }
    }
    consumed = messages.length;
    void model;
    void tools;
  };

  return {
    id: 'pi-' + vendor,
    label: `Pi（pi-ai · ${vendor === 'deepseek' ? 'DeepSeek' : 'OpenAI'} ${config.model}）`,
    complete: async (messages, tools): Promise<ModelReply> => {
      const model = (models.getModel(vendor, config.model) ?? models.getModels(vendor)[0]) as Model<never> | undefined;
      if (!model) throw new Error('pi-ai 里找不到可用的模型');
      absorb(messages, model, tools);

      const stream = models.streamSimple(
        model as never,
        {
          messages: transcript,
          tools: tools.map((tool) => ({ name: tool.name, description: tool.description, parameters: tool.parameters })),
        } as never,
        {},
      );
      const message = await stream.result();
      transcript.push(message as unknown as Message);
      pending.length = 0;
      const reply: ModelReply = { text: '', toolCalls: [] };
      for (const block of message.content) {
        if (block.type === 'text') reply.text += block.text;
        if (block.type === 'toolCall') {
          pending.push(block);
          const call: ToolCall = { id: block.id, name: block.name, args: block.arguments as Record<string, unknown> };
          reply.toolCalls.push(call);
        }
      }
      lastReplyText = reply.text;
      if (message.stopReason === 'error' && reply.text === '') {
        throw new Error(message.errorMessage ?? 'pi-ai 请求失败');
      }
      return reply;
    },
  };
};
