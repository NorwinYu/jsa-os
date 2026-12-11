import { createModels, type AuthContext, type Credential, type CredentialStore } from '@earendil-works/pi-ai';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import type { ChatMessage, ModelProvider, ModelReply, ToolCall, ToolSpec } from './types';

interface Config {
  model: string;
  apiKey: string;
}

/**
 * The real pi-ai path: an OpenAI provider registered in a pi-ai models registry,
 * with an in-memory credential store fed by the app's API key. Requests go through
 * the bridged `fetch`, i.e. the kernel's net syscall.
 */
export const createPiOpenAiProvider = (config: Config): ModelProvider => {
  const credential: Credential = { type: 'api_key', key: config.apiKey };
  const store: CredentialStore = {
    read: async (providerId) => (providerId === 'openai' ? credential : undefined),
    list: async () => [{ providerId: 'openai', type: 'api_key' }],
    modify: async (providerId, fn) => fn(providerId === 'openai' ? credential : undefined),
    delete: async () => undefined,
  };
  const authContext: AuthContext = {
    env: async () => undefined,
    fileExists: async () => false,
  };
  const models = createModels({ credentials: store, authContext });
  models.setProvider(openaiProvider());

  const toContext = (messages: ChatMessage[], tools: ToolSpec[]) => ({
    messages: messages
      .filter((message) => message.role !== 'tool')
      .map((message, index) => ({
        role: message.role === 'assistant' ? 'assistant' : 'user',
        content: message.content,
        timestamp: Date.now() + index,
      })),
    tools: tools.map((tool) => ({ name: tool.name, description: tool.description, parameters: tool.parameters })),
  });

  return {
    id: 'pi-openai',
    label: `Pi（pi-ai · ${config.model}）`,
    complete: async (messages, tools): Promise<ModelReply> => {
      const model = models.getModel('openai', config.model) ?? models.getModels('openai')[0];
      if (!model) throw new Error('pi-ai 里找不到可用的 OpenAI 模型');
      const stream = models.streamSimple(model, toContext(messages, tools) as never, {});
      const message = await stream.result();
      const reply: ModelReply = { text: '', toolCalls: [] };
      for (const block of message.content) {
        if (block.type === 'text') reply.text += block.text;
        if (block.type === 'toolCall') {
          const call: ToolCall = {
            id: block.id,
            name: block.name,
            args: block.arguments as Record<string, unknown>,
          };
          reply.toolCalls.push(call);
        }
      }
      if (message.stopReason === 'error' && reply.text === '') throw new Error(message.errorMessage ?? 'pi-ai 请求失败');
      return reply;
    },
  };
};
