#!/usr/bin/env node
/**
 * Smoke test every installed app against a running dev server + Chrome.
 *
 *   npx vite preview --port 5199 --strictPort &
 *   chrome --headless=new --remote-debugging-port=9222 --user-data-dir=/tmp/jsa about:blank &
 *   node scripts/smoke-apps.mjs
 *
 * Checks that each app spawns, stays running and (unless it is a console app
 * with no window) renders non-empty content. Exits non-zero on failures.
 */
const ENDPOINT = process.env.CDP_ENDPOINT ?? 'http://127.0.0.1:9222';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5199/';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const list = await (await fetch(`${ENDPOINT}/json/list`)).json();
const page = list.find((target) => target.type === 'page');
if (!page) throw new Error('no page target; start Chrome with --remote-debugging-port');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
let nextId = 1;
const waiting = new Map();
ws.onmessage = (event) => {
  const message = JSON.parse(event.data);
  const resolve = waiting.get(message.id);
  if (resolve) {
    waiting.delete(message.id);
    resolve(message.result ?? {});
  }
};
const send = (method, params = {}, sessionId) =>
  new Promise((resolve) => {
    const id = nextId++;
    waiting.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return result.result?.value;
};
const click = async (x, y) => {
  for (const type of ['mousePressed', 'mouseReleased']) {
    await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  }
  await sleep(300);
};

await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: APP_URL });
await sleep(6000);
await click(616, 559);
await sleep(800);

const ids = await evaluate('(async () => (await __jsaKernel.images.list()).map((m) => m.id))()');
const consoleOnly = new Set(['console-demo', 'pi-console']);
const failures = [];
for (const appId of ids ?? []) {
  const pid = await evaluate(`(async () => { try { return await __jsaKernel.spawn('${appId}', [], 0); } catch (e) { return 'ERR:' + e.message; } })()`);
  await sleep(1400);
  let text = 0;
  if (typeof pid === 'number') {
    const targets = await send('Target.getTargets');
    for (const frame of targets.targetInfos.filter((target) => target.type === 'iframe')) {
      const attached = await send('Target.attachToTarget', { targetId: frame.targetId, flatten: true });
      if (!attached.sessionId) continue;
      const probe = await send(
        'Runtime.evaluate',
        { expression: 'document.body?.innerText?.length ?? 0', returnByValue: true },
        attached.sessionId,
      );
      text = Math.max(text, probe.result?.value ?? 0);
      await send('Target.detachFromTarget', { sessionId: attached.sessionId });
      if (text > 0) break;
    }
    await evaluate(`__jsaKernel.kill(${pid}, 'killed')`);
  }
  const ok = typeof pid === 'number' && (consoleOnly.has(appId) || text > 0);
  if (!ok) failures.push({ appId, pid, text });
  process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${appId}\n`);
  await sleep(150);
}
ws.close();
if (failures.length > 0) {
  console.error('failures:', JSON.stringify(failures));
  process.exitCode = 1;
} else {
  console.log(`${ids?.length ?? 0} apps passed`);
}
