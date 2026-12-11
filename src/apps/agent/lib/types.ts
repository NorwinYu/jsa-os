export interface ChatMessage {
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string;
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ModelReply {
  text: string;
  toolCalls: ToolCall[];
}

/** A model adapter: OpenAI-compatible, a local demo model, or (later) pi-ai. */
export interface ModelProvider {
  id: string;
  label: string;
  complete(messages: ChatMessage[], tools: ToolSpec[], onDelta?: (text: string) => void): Promise<ModelReply>;
}
