import type { ModelProvider, ModelReply, ToolCall } from './types';

/** A deterministic local "model" so the tool loop can be exercised without a key. */
export const createMockProvider = (): ModelProvider => ({
  id: 'mock',
  label: '本地演示模型',
  complete: async (messages): Promise<ModelReply> => {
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
    if (calls.length > 0) {
      return { text: `我会调用 ${calls.map((call) => call.name).join('、')}。`, toolCalls: calls };
    }
    return {
      text: `本地演示模型收到「${text}」。可以试试“写个文件”“读 欢迎.txt”“列目录”。`,
      toolCalls: [],
    };
  },
});
