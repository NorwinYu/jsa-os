import { sys } from '@js-anything/sdk';

// A console program: no window, no DOM. It talks to the terminal through a TTY.
console.error('console-demo module loaded');

const ttyId = Number(sys.args[0] ?? '-1');

const log = async (text: string): Promise<void> => {
  try {
    await sys.fs.writeText('/home/console-demo.log', text);
  } catch {
    // Logging is best effort.
  }
};

const write = async (text: string): Promise<void> => {
  try {
    await sys.tty.write(ttyId, text.endsWith('\n') ? text : `${text}\n`);
    await log(`wrote: ${text}`);
  } catch (err) {
    await log(`write failed: ${err instanceof Error ? err.message : String(err)}`);
  }
};

const main = async (): Promise<void> => {
  await write('console-demo: 已连接 TTY');
  await write('输入任意文字，我会原样回显；输入 exit 退出。');
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 120));
    const input = await sys.tty.readInput(ttyId);
    for (const line of input.split('\n')) {
      const value = line.replace(/\r$/, '');
      if (value === '') continue;
      if (value === 'exit') {
        await write('bye');
        await sys.proc.exit(0);
        return;
      }
      await write(`echo: ${value}`);
    }
  }
};

void main();
