import { sys } from '@js-anything/sdk';
import type { ChatMessage } from '../agent/lib/types';
import { createMockProvider } from '../agent/lib/mock';
import { runAgent } from '../agent/lib/loop';
import { TOOL_SPECS, runTool } from '../agent/lib/tools';

// `pi` as a console program: it owns a tty, so the terminal can run it inline.
const ttyId = Number(sys.args[0] ?? '-1');
const history: ChatMessage[] = [];

const write = async (text: string): Promise<void> => {
  await sys.tty.write(ttyId, text.endsWith('\n') ? text : `${text}\n`);
};

const runTask = async (task: string): Promise<void> => {
  history.push({ role: 'user', content: task });
  const events: string[] = [];
  await runAgent(
    createMockProvider(),
    history,
    TOOL_SPECS,
    {
      onAssistant: (text) => events.push(text),
      onTool: (name, result) => events.push(`\u25cf ${name} \u2192 ${result.split('\n')[0]}`),
    },
    runTool,
  );
  for (const line of events) {
    await write(line);
    history.push({ role: 'assistant', content: line });
  }
};

const main = async (): Promise<void> => {
  await write('pi (console) · 本地演示模型 · 输入任务，exit 退出');
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 120));
    const input = await sys.tty.readInput(ttyId);
    for (const raw of input.split('\n')) {
      const line = raw.replace(/\r$/, '');
      if (line === '') continue;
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
