// 用 Chrome CDP 给各页面截图并收集控制台错误（Node 22 内置 WebSocket）
import fs from 'node:fs';
import path from 'node:path';

const PORT = process.env.CDP_PORT || 9222;
const BASE = process.env.APP_URL || 'http://127.0.0.1:3000';
const OUT = path.resolve(process.cwd(), 'scripts', 'shots');
fs.mkdirSync(OUT, { recursive: true });

const routes = (process.argv[2] || '/,/attendance,/leave,/complaints,/settings').split(',').map((s) => s.trim());

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
if (!page) throw new Error('no page target');

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    errors.push('EXCEPTION: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    errors.push('CONSOLE: ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  }
});
await new Promise((res, rej) => {
  ws.addEventListener('open', res);
  ws.addEventListener('error', rej);
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const route of routes) {
  errors.length = 0;
  await send('Page.navigate', { url: BASE + route });
  await sleep(2600);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const name = route === '/' ? 'dashboard' : route.replace(/^\//, '').replace(/[/?=&]/g, '_');
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(shot.data, 'base64'));
  const info = await send('Runtime.evaluate', {
    expression: `JSON.stringify({title: document.title, text: (document.body.innerText||'').slice(0,160).replace(/\\s+/g,' '), canvases: document.querySelectorAll('canvas').length, w: document.documentElement.scrollWidth})`,
    returnByValue: true,
  });
  console.log(`[${route}] ${info.result.value}`);
  if (errors.length) console.log(`  ERRORS: ${errors.join(' | ')}`);
}
ws.close();
