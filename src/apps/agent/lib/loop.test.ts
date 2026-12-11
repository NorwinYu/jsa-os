import { describe, expect, it, vi } from 'vitest';
import { runAgent } from './loop';
import type { ModelProvider, ModelReply } from './types';

const providerWith = (replies: { text: string; toolCalls: { id: string; name: string; args: Record<string, unknown> }[] }[]): ModelProvider => {
  let index = 0;
  return {
    id: 'test',
    label: 'test',
    complete: async () => replies[Math.min(index++, replies.length - 1)] as ModelReply,
  };
};

describe('runAgent', () => {
  it('runs a tool call and then finishes with the model text', async () => {
    const provider = providerWith([
      { text: '调用工具', toolCalls: [{ id: 'a', name: 'read_file', args: { path: '/home/a.txt' } }] },
      { text: '完成', toolCalls: [] },
    ]);
    const tools = [
      { name: 'read_file', description: '', parameters: {} },
    ];
    const calls: string[] = [];
    const execute = vi.fn(async () => '内容');

    await runAgent(
      provider,
      [{ role: 'user', content: '读文件' }],
      tools,
      {
        onAssistant: (text) => calls.push(`assistant:${text}`),
        onTool: (name) => calls.push(`tool:${name}`),
      },
      execute,
      4,
    );

    expect(execute).toHaveBeenCalledWith('read_file', { path: '/home/a.txt' });
    expect(calls).toEqual(['assistant:调用工具', 'tool:read_file', 'assistant:完成']);
  });

  it('reports tool errors as tool output instead of failing', async () => {
    const provider = providerWith([
      { text: '', toolCalls: [{ id: 'a', name: 'read_file', args: { path: '/nope' } }] },
      { text: '抱歉', toolCalls: [] },
    ]);
    const seen: string[] = [];
    const result = await runAgent(
      provider,
      [],
      [],
      {
        onAssistant: () => undefined,
        onTool: (_name, value) => seen.push(value),
      },
      async () => {
        throw new Error('ENOENT');
      },
      2,
    );
    expect(result).toBeUndefined();
    expect(seen[0]).toContain('ENOENT');
  });
});
