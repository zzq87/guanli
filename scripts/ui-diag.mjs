// 针对性诊断：编辑保存后 Modal 是否真正关闭
const PORT = process.env.CDP_PORT || 9222;
const BASE = process.env.APP_URL || 'http://127.0.0.1:3000';
const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return; }
  if (m.method === 'Runtime.exceptionThrown') errors.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('CONSOLE ' + m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
});
await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: BASE + '/unlock' });
await sleep(1800);
const pathNow = await ev('location.pathname');
const pwCount = await ev(`document.querySelectorAll('input[type=password]').length`);
if (pathNow === '/unlock' && pwCount === 1) {
  await ev(`(() => { const i=document.querySelector('input[type=password]'); const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; s.call(i,'TestPass2026!'); i.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='解锁').click()`);
  await sleep(2200);
}
await send('Page.navigate', { url: BASE + '/settings' });
await sleep(2200);
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='编辑').click()`);
await sleep(700);
console.log('BEFORE_OPEN', await ev(`JSON.stringify({modal:document.body.innerText.includes('证件与联系'), show:[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='显示'), val:document.querySelector('input[placeholder="已保存，留空表示不修改"]')?.value})`));
await ev(`(() => { const i=document.querySelector('input[placeholder="已保存，留空表示不修改"]'); const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; s.call(i,'13900139000'); i.dispatchEvent(new Event('input',{bubbles:true})); })()`);
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='保存').click()`);
for (const t of [800, 1600, 3000, 5000]) {
  await sleep(t === 800 ? 800 : (t - (t === 1600 ? 800 : t === 3000 ? 1600 : 3000)));
  console.log('AFTER_' + t + 'ms', await ev(`JSON.stringify({modalDom:!!document.querySelector('.fixed.inset-0.z-50'), title:document.body.innerText.includes('编辑成员'), hintText:document.body.innerText.includes('证件与联系方式'), textHit:document.body.innerText.includes('证件与联系'), toast:(document.body.innerText.match(/已更新成员信息|保存中|请求失败[^\\n]*/)||[])[0]||''})`));
}
console.log('ERRORS', errors.length ? errors.join(' | ') : 'none');
ws.close();
process.exit(0);
