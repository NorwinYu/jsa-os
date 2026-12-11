import {
  createFauxCore,
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  type AssistantMessage,
} from '@earendil-works/pi-ai';
import type { ChatMessage, ModelProvider, ModelReply, ToolCall } from './types';

/**
 * A provider backed by pi-ai itself (faux provider): this exercises pi-ai's model
 * registry, context/message types and event stream without needing an API key.
 * Swapping in a real provider only changes the model, not the plumbing.
 */
export const createPiProvider = (): ModelProvider => {
  const core = createFauxCore({});

  const plan = (text: string): AssistantMessage => {
    if (text.includes('写') && text.includes('文件')) {
      return fauxAssistantMessage([
        fauxText('我会用 write_file 写一个文件。'),
        fauxToolCall('write_file', { path: '/home/pi-demo.txt', content: `pi-ai 写入：${text}\n` }),
      ]);
    }
    if (text.includes('读')) {
      return fauxAssistantMessage([
        fauxText('我会用 read_file 读取欢迎.txt。'),
        fauxToolCall('read_file', { path: '/home/欢迎.txt' }),
      ]);
    }
    if (text.includes('列') || text.includes('目录')) {
      return fauxAssistantMessage([fauxText('我会用 list_dir 列出目录。'), fauxToolCall('list_dir', { path: '/home' })]);
    }
    return fauxAssistantMessage(`pi-ai（faux）收到「${text}」。可以试试“写个文件”“读 欢迎.txt”“列目录”。`);
  };

  return {
    id: 'pi-faux',
    label: 'Pi（pi-ai faux）',
    complete: async (messages: ChatMessage[]): Promise<ModelReply> => {
      const last = messages[messages.length - 1];
      if (last?.role === 'tool') {
        return { text: `工具返回：${last.content.slice(0, 120)}`, toolCalls: [] };
      }
      const lastUser = [...messages].reverse().find((message) => message.role === 'user');
      const text = lastUser?.content ?? '';
      const context = {
        messages: messages.map((message, index) => ({
          role: message.role === 'assistant' ? 'assistant' : 'user',
          content: message.content,
          timestamp: Date.now() + index,
        })),
      };
      core.setResponses([plan(text)]);
      const stream = core.streamSimple(core.getModel(), context as never, {});
      const message = await stream.result();
      const reply: ModelReply = { text: '', toolCalls: [] };
      for (const block of message.content) {
        if (block.type === 'text') reply.text += block.text;
        if (block.type === 'toolCall') {
          const call: ToolCall = { id: block.id, name: block.name, args: block.arguments as Record<string, unknown> };
          reply.toolCalls.push(call);
        }
      }
      return reply;
    },
  };
};
