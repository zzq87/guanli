// 移动端（390x844）布局与交互检查：页面横向溢出、底部 Tab 导航、首页快速添加记录（弹窗直接登记）
import fs from 'node:fs';
import path from 'node:path';

const PORT = process.env.CDP_PORT || 9222;
const BASE = process.env.APP_URL || 'http://127.0.0.1:3000';
const OUT = path.resolve(process.cwd(), 'scripts', 'shots');
fs.mkdirSync(OUT, { recursive: true });

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') errors.push('EXCEPTION: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push('CONSOLE: ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
});
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const shot = async (name) => {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(s.data, 'base64'));
};

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

let ok = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { ok++; console.log('PASS ', name); } else { fail++; console.log('FAIL ', name, extra); } };

const pages = [
  ['/', 'm-dashboard'],
  ['/attendance', 'm-attendance'],
  ['/leave', 'm-leave'],
  ['/complaints', 'm-complaints'],
  ['/settings', 'm-settings'],
];
for (const [route, name] of pages) {
  await send('Page.navigate', { url: BASE + route });
  await sleep(2400);
  const info = await ev(`JSON.stringify({
    sw: document.documentElement.scrollWidth, iw: window.innerWidth,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    bottomNav: !!document.querySelector('nav[aria-label="底部导航"]'),
    bottomNavVisible: (() => { const n = document.querySelector('nav[aria-label="底部导航"]'); if (!n) return false; const r = n.getBoundingClientRect(); return r.height > 40 && r.bottom <= window.innerHeight + 1; })(),
    activeTab: [...document.querySelectorAll('nav[aria-label="底部导航"] a')].filter(a => a.className.includes('text-indigo-600')).map(a => a.textContent.trim()).join(','),
    sidebarHidden: (() => { const a = document.querySelector('aside'); return a ? getComputedStyle(a).display === 'none' : true; })(),
  })`);
  const o = JSON.parse(info);
  check(`${route} 无页面级横向溢出 (sw=${o.sw} iw=${o.iw})`, o.overflow <= 1, info);
  check(`${route} 底部 Tab 可见且高亮正确 [${o.activeTab}]`, o.bottomNavVisible && o.sidebarHidden && o.activeTab.length > 0, info);
  await shot(name);
}

// 分组功能已移除：手机端各页面不再出现分组筛选
check('手机端无分组筛选', !(await ev(`document.body.innerText.includes('全部分组')`)));

// 按员工查看：考勤 + 投诉同屏，手机端无横向溢出
await send('Page.navigate', { url: BASE + '/attendance?employee_id=1' });
await sleep(2400);
check('手机端员工明细同时显示考勤与投诉且无横向溢出', await ev(`(() => {
  const t = document.body.innerText || '';
  return t.includes('张伟 的客户投诉') && t.includes('品牌客户 · 李经理') && document.documentElement.scrollWidth <= window.innerWidth + 1 && document.querySelectorAll('tbody tr').length > 0;
})()`));
await shot('m-employee-detail');

// 首页：员工维度统计在手机上为紧凑单行列表（每人一行、全部指标可见、无需横向滑动）
await send('Page.navigate', { url: BASE + '/' });
await sleep(2400);
check('手机端员工维度每人一行（表格隐藏、6 列指标可见、无横向滑动）', await ev(`(() => {
  const h = [...document.querySelectorAll('h2')].find(x => x.textContent.includes('员工维度统计'));
  if (!h) return false;
  const card = h.closest('.card');
  const tableWrap = card.querySelector('table').parentElement;
  const tableHidden = getComputedStyle(tableWrap).display === 'none';
  const list = [...card.querySelectorAll('div')].find(d => typeof d.className === 'string' && d.className.includes('md:hidden'));
  if (!list) return false;
  const headText = list.textContent || '';
  const headOk = ['员工', '出勤', '迟到', '休班/请假', '投诉', '出勤率'].every(t => headText.includes(t));
  const rows = [...list.querySelectorAll('button')].filter(b => getComputedStyle(b).display !== 'none');
  const heights = rows.map(r => Math.round(r.getBoundingClientRect().height));
  const oneLine = rows.length >= 10 && heights.every(x => x > 0 && x <= 56);
  const noScroll = card.scrollWidth <= card.clientWidth + 1 && list.scrollWidth <= list.clientWidth + 1;
  return tableHidden && headOk && oneLine && noScroll;
})()`), await ev(`(() => {
  const h = [...document.querySelectorAll('h2')].find(x => x.textContent.includes('员工维度统计'));
  const card = h.closest('.card');
  const list = [...card.querySelectorAll('div')].find(d => typeof d.className === 'string' && d.className.includes('md:hidden'));
  return JSON.stringify({ rows: list.querySelectorAll('button').length, heights: [...list.querySelectorAll('button')].map(b => Math.round(b.getBoundingClientRect().height)) });
})()`));
check('手机端员工维度有总计行', await ev(`(() => {
  const h = [...document.querySelectorAll('h2')].find(x => x.textContent.includes('员工维度统计'));
  const card = h.closest('.card');
  const list = [...card.querySelectorAll('div')].find(d => typeof d.className === 'string' && d.className.includes('md:hidden'));
  return [...list.querySelectorAll('div')].some(d => d.textContent.trim().startsWith('总计'));
})()`));
await ev(`(() => { const h = [...document.querySelectorAll('h2')].find(x => x.textContent.includes('员工维度统计')); h.scrollIntoView({ block: 'start' }); window.scrollBy(0, -64); })()`);
await sleep(400);
await shot('m-dashboard-employees');

// 底部 Tab 导航：点「休班」切页
await ev(`[...document.querySelectorAll('nav[aria-label="底部导航"] a')].find(a => a.textContent.includes('休班')).click()`);
await sleep(1500);
check('底部 Tab 点击切到 /leave 并高亮', await ev(`location.pathname === '/leave' && [...document.querySelectorAll('nav[aria-label="底部导航"] a')].some(a => a.textContent.includes('休班') && a.className.includes('text-indigo-600'))`));

// 首页：快速添加记录弹窗（不跳页）
await send('Page.navigate', { url: BASE + '/' });
await sleep(2200);
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('快速添加记录')).click()`);
await sleep(600);
check('首页弹出快速添加弹窗（不跳页）', await ev(`location.pathname === '/' && document.body.innerText.includes('快速添加记录') && document.body.innerText.includes('记考勤') && document.body.innerText.includes('记休班') && document.body.innerText.includes('记投诉')`));
await shot('m-quickadd-attendance');
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '记休班').click()`);
await sleep(400);
check('切到「记休班」表单', await ev(`document.body.innerText.includes('开始日期') && document.body.innerText.includes('同步把这几天的考勤标记为')`));
await shot('m-quickadd-leave');
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '记投诉').click()`);
await sleep(400);
check('切到「记投诉」表单', await ev(`document.body.innerText.includes('投诉客户') && document.body.innerText.includes('被投诉员工') && document.body.innerText.includes('事由')`));
await shot('m-quickadd-complaint');
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '记考勤').click()`);
await sleep(300);
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '保存').click()`);
await sleep(1200);
check('保存考勤成功：弹窗关闭并出现提示', await ev(`!document.body.innerText.includes('记休班') && document.body.innerText.includes('已保存考勤记录')`));
await shot('m-quickadd-saved');

console.log(errors.length ? `\nCONSOLE ERRORS:\n${errors.join('\n')}` : '\nno console errors');
console.log(`\nRESULT ok=${ok} fail=${fail}`);
ws.close();
process.exit(fail || errors.length ? 1 : 0);
