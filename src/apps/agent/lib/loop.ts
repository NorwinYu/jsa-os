import type { ChatMessage, ModelProvider } from './types';

export interface AgentHooks {
  onAssistant: (text: string) => void;
  onTool: (name: string, result: string) => void;
  onUpdate?: (text: string) => void;
}

export interface ToolRunner {
  (name: string, args: Record<string, unknown>): Promise<string>;
}

/** Run up to `maxSteps` model/tool rounds, mirroring an agent loop. */
export const runAgent = async (
  provider: ModelProvider,
  history: ChatMessage[],
  tools: Parameters<ModelProvider['complete']>[1],
  hooks: AgentHooks,
  execute: ToolRunner,
  maxSteps = 4,
): Promise<void> => {
  const messages: ChatMessage[] = [...history];
  for (let step = 0; step < maxSteps; step += 1) {
    const reply = await provider.complete(messages, tools, (delta) => hooks.onUpdate?.(delta));
    const current = reply.text.trim();
    if (current !== '') hooks.onAssistant(current);
    messages.push({ role: 'assistant', content: reply.text, toolCalls: reply.toolCalls });
    if (reply.toolCalls.length === 0) return;
    for (const call of reply.toolCalls) {
      let result: string;
      try {
        result = await execute(call.name, call.args);
      } catch (err) {
        result = `错误：${err instanceof Error ? err.message : String(err)}`;
      }
      hooks.onTool(call.name, result);
      messages.push({ role: 'tool', content: result, toolCallId: call.id, toolName: call.name });
    }
  }
};
