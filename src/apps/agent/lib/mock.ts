import type { ModelProvider, ModelReply, ToolCall } from './types';

/** A deterministic local "model" so the tool loop can be exercised without a key. */
export const createMockProvider = (): ModelProvider => ({
  id: 'mock',
  label: '本地演示模型',
  complete: async (messages, _tools, onDelta): Promise<ModelReply> => {
    const lastMessage = messages[messages.length - 1];
    if (lastMessage?.role === 'tool') {
      return { text: `工具返回：${lastMessage.content.slice(0, 120)}`, toolCalls: [] };
    }
    const last = [...messages].reverse().find((message) => message.role === 'user');
    const text = last?.content ?? '';
    const calls: ToolCall[] = [];
    if (text.includes('写') && text.includes('文件')) {
      calls.push({
        id: `mock-${Date.now()}`,
        name: 'write_file',
        args: { path: '/home/agent-demo.txt', content: `由本地演示模型写入：${text}\n` },
      });
    } else if (text.includes('读')) {
      calls.push({ id: `mock-${Date.now()}`, name: 'read_file', args: { path: '/home/欢迎.txt' } });
    } else if (text.includes('列') || text.includes('目录')) {
      calls.push({ id: `mock-${Date.now()}`, name: 'list_dir', args: { path: '/home' } });
    }
    const stream = async (value: string): Promise<void> => {
      if (!onDelta) return;
      const size = Math.max(1, Math.ceil(value.length / 8));
      for (let index = 0; index < value.length; index += size) {
        onDelta(value.slice(index, index + size));
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    };
    if (calls.length > 0) {
      const text2 = `我会调用 ${calls.map((call) => call.name).join('、')}。`;
      await stream(text2);
      return { text: text2, toolCalls: calls };
    }
    return {
      text: `本地演示模型收到「${text}」。可以试试“写个文件”“读 欢迎.txt”“列目录”。`,
      toolCalls: [],
    };
  },
});
