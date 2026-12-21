// 交互冒烟：通过 CDP 在真实浏览器里点击关键控件，检查页面行为与控制台错误
const PORT = process.env.CDP_PORT || 9222;
const BASE = process.env.APP_URL || 'http://127.0.0.1:3000';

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
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
  return r.result.value;
};
await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

let ok = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { ok++; console.log('PASS ', name); } else { fail++; console.log('FAIL ', name, extra); } };

// 1. 考勤页：点击格子打开编辑弹窗
await send('Page.navigate', { url: BASE + '/attendance' });
await sleep(2200);
const cellCount = await evalJs(`document.querySelectorAll('tbody button').length`);
check('calendar renders cells', cellCount > 100, cellCount);
await evalJs(`document.querySelectorAll('tbody button')[0].click()`);
await sleep(500);
check('cell click opens edit modal', (await evalJs(`document.body.innerText.includes('登记考勤')`)));
await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '取消').click()`);
await sleep(400);
check('modal closes', !(await evalJs(`document.body.innerText.includes('登记考勤')`)));

// 2. 快速登记弹窗
await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('快速登记')).click()`);
await sleep(500);
check('quick modal opens', (await evalJs(`document.body.innerText.includes('快速登记') && document.body.innerText.includes('状态')`)));
await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '取消').click()`);
await sleep(300);

// 3. 切换到列表视图
await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '列表').click()`);
await sleep(1200);
check('list view renders rows', (await evalJs(`document.querySelectorAll('tbody tr').length > 20`)));
check('list view has date column', (await evalJs(`document.body.innerText.includes('全部状态')`)));

// 4. 面板：切换 90 天
await send('Page.navigate', { url: BASE + '/' });
await sleep(2200);
await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '近 90 天').click()`);
await sleep(1800);
check('dashboard 90d switch', (await evalJs(`document.body.innerText.includes('按周汇总')`)));
const dashText = await evalJs(`document.body.innerText`);
const dashCanvas = await evalJs(`document.querySelectorAll('canvas').length`);
check('dashboard removed modules absent', !['休班 / 请假类型分布', '分组出勤率对比', '今日异常考勤'].some((t) => dashText.includes(t)) && ['考勤状态分布', '迟到次数趋势', '最近客户投诉', '员工维度统计'].every((t) => dashText.includes(t)) && dashCanvas === 2, dashCanvas);
check('group filter removed from dashboard', !dashText.includes('全部分组') && !dashText.includes('分组'));
check('dashboard top KPI cards absent', !['实到 / 全部考勤记录（含请假、休班）', '统计区间内客户投诉员工记录', '点击查看迟到明细'].some((t) => dashText.includes(t)));
check('employee table total row sums columns', (await evalJs(`(() => {
  const rows = [...document.querySelectorAll('table tbody tr')].filter(r => r.querySelectorAll('td').length === 6);
  const foot = document.querySelector('table tfoot tr');
  if (!foot || rows.length === 0) return false;
  const cells = [...foot.querySelectorAll('td')].map(x => x.textContent.trim());
  if (cells[0] !== '总计') return false;
  const sum = (i) => rows.reduce((a, r) => a + (parseFloat(r.querySelectorAll('td')[i].textContent) || 0), 0);
  return [1, 2, 3, 4].every(i => Math.abs(parseFloat(cells[i]) - sum(i)) < 0.01);
})()`)));

// 4.5 员工明细：同一页显示考勤与投诉，并可带筛选跳到投诉页
await send('Page.navigate', { url: BASE + '/attendance?employee_id=1' });
await sleep(2200);
const detailText = await evalJs(`document.body.innerText`);
const detailRows = await evalJs(`document.querySelectorAll('tbody tr').length`);
check('employee detail shows attendance and complaints', detailText.includes('张伟 的客户投诉') && detailText.includes('品牌客户 · 李经理') && detailText.includes('原定上周五上线的改版页面') && detailRows > 0, detailRows);
await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('查看全部投诉')).click()`);
await sleep(1800);
check('complaint link carries employee filter', (await evalJs(`location.pathname === '/complaints' && location.search.includes('employee_id=1') && document.querySelectorAll('tbody tr').length === 1 && document.body.innerText.includes('品牌客户 · 李经理')`)));

// 5. 投诉页：行内状态 select 存在
await send('Page.navigate', { url: BASE + '/complaints' });
await sleep(1800);
check('complaints table rendered', (await evalJs(`document.querySelectorAll('tbody tr').length >= 6 && document.body.innerText.includes('被投诉员工') && document.body.innerText.includes('投诉客户')`)));
const contentColWidth = await evalJs(`(() => { const th = [...document.querySelectorAll('th')].find(x => x.textContent.trim() === '事由'); return th ? Math.round(th.getBoundingClientRect().width) : 0; })()`);
check('complaint content column widened', contentColWidth >= 300, contentColWidth);

// 6. 设置页：成员行渲染
await send('Page.navigate', { url: BASE + '/settings' });
await sleep(1800);
check('settings members rendered', (await evalJs(`document.body.innerText.includes('成员名单') && document.querySelectorAll('tbody tr').length >= 10`)));
check('group field removed from settings', !(await evalJs(`document.body.innerText.includes('分组')`)));

// 7. 休班页
await send('Page.navigate', { url: BASE + '/leave' });
await sleep(1800);
check('leave rows rendered', (await evalJs(`document.querySelectorAll('tbody tr').length >= 8`)));

console.log(errors.length ? `\nCONSOLE ERRORS:\n${errors.join('\n')}` : '\nno console errors');
console.log(`\nRESULT ok=${ok} fail=${fail}`);
ws.close();
process.exit(fail || errors.length ? 1 : 0);
