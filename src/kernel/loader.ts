/**
 * The fixed loader the kernel injects into every container (spec-kernel 4.4).
 * It receives the boot message, reports input and imports the application bundle.
 * The exact text is verified by the prototype; do not restructure it casually.
 */
export const LOADER_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:">
<style>html, body { margin: 0; height: 100%; } #root { height: 100%; }</style>
</head>
<body>
<div id="root"></div>
<script>
addEventListener('message', async function onBoot(e) {
  if (e.source !== parent || !e.data || e.data.type !== 'boot') return;
  removeEventListener('message', onBoot);
  const boot = e.data;
  const port = e.ports[0];
  globalThis.__jsa = { pid: boot.pid, appId: boot.appId, args: boot.args, port: port };
  document.documentElement.dataset.theme = boot.theme || 'light';
  const ACCENTS = { blue: '#0a84ff', purple: '#bf5af2', pink: '#ff2d55', orange: '#ff9f0a', green: '#30d158' };
  const applyAccent = (name) => {
    document.documentElement.style.setProperty('--accent', ACCENTS[name] || ACCENTS.blue);
  };
  applyAccent(boot.accent);
  document.documentElement.lang = boot.language || 'zh';
  document.documentElement.dataset.lang = boot.language || 'zh';
  port.addEventListener('message', (event) => {
    const data = event.data;
    if (data && data.type === 'event' && data.event === 'theme.change') {
      document.documentElement.dataset.theme = (data.data && data.data.theme) || 'light';
      applyAccent(data.data && data.data.accent);
      var nextLang = (data.data && data.data.language) || 'zh';
      document.documentElement.lang = nextLang;
      document.documentElement.dataset.lang = nextLang;
    }
  });
  installInputReporter(port, boot.shortcuts);
  if (boot.css) {
    const style = document.createElement('style');
    style.textContent = boot.css;
    document.head.appendChild(style);
  }
  try {
    const url = URL.createObjectURL(new Blob([boot.js], { type: 'text/javascript' }));
    await import(url);
    URL.revokeObjectURL(url);
    port.postMessage({ type: 'ready' });
  } catch (err) {
    port.postMessage({ type: 'loadError', message: String(err) });
  }
});

function installInputReporter(port, shortcuts) {
  const isGlobal = (e) => shortcuts.some((s) =>
    s.code === e.code && s.ctrl === e.ctrlKey && s.alt === e.altKey &&
    s.shift === e.shiftKey && s.meta === e.metaKey);

  const onKey = (down) => (e) => {
    if (e.isComposing || e.keyCode === 229) return;   // no reporting while an IME composes
    const global = isGlobal(e);
    if (global) { e.preventDefault(); e.stopImmediatePropagation(); }
    port.postMessage({ type: 'input', input: {
      kind: 'key', down: down, code: e.code, ctrl: e.ctrlKey, alt: e.altKey,
      shift: e.shiftKey, meta: e.metaKey, repeat: e.repeat, global: global,
    } });
  };
  addEventListener('keydown', onKey(true), true);
  addEventListener('keyup', onKey(false), true);

  let pendingMove = null;
  const onPointer = (phase) => (e) => {
    const input = { kind: 'pointer', phase: phase, x: e.clientX, y: e.clientY };
    if (phase !== 'move') { port.postMessage({ type: 'input', input: input }); return; }
    if (!pendingMove) requestAnimationFrame(() => {
      port.postMessage({ type: 'input', input: pendingMove });
      pendingMove = null;
    });
    pendingMove = input;
  };
  addEventListener('pointerdown', onPointer('down'), true);
  addEventListener('pointerup', onPointer('up'), true);
  addEventListener('pointermove', onPointer('move'), true);
}
</script>
</body>
</html>
`;
