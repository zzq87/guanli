// UI 层验证：解锁页 / 双 Tab 设置页 / 脱敏显示 / 备份区 / 锁定 / 移动端
const PORT = process.env.CDP_PORT || 9222;
const BASE = process.env.APP_URL || 'http://127.0.0.1:3000';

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
let ok = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { ok++; console.log('PASS  ' + name); } else { fail++; console.log('FAIL  ' + name + '  ' + extra); } };

await send('Page.enable');
await send('Runtime.enable');
const desktop = { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false };
const mobile = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
await send('Emulation.setDeviceMetricsOverride', desktop);

// ---------- 1. 未设密码：根路径跳首次设置页 ----------
await send('Page.navigate', { url: BASE + '/' });
await sleep(2600);
check('1a 根路径自动跳转 /unlock', (await ev('location.pathname')) === '/unlock');
const unlockText = await ev('document.body.innerText');
check('1b 首次设置页渲染', unlockText.includes('首次设置密码'));
check('1c 「忘记密码后数据无法找回」强提示存在', unlockText.includes('忘记密码后数据无法找回'));
check('1d 「重置密码.bat」文案存在', unlockText.includes('重置密码.bat'));
const clearBtns = await ev(`[...document.querySelectorAll('button')].filter(b => /重置密码|清空数据|清空全部|恢复出厂/.test(b.textContent)).map(b => b.textContent.trim())`);
check('1e 无网页版清空/重置按钮', Array.isArray(clearBtns) && clearBtns.length === 0, JSON.stringify(clearBtns));

// ---------- 5a. 手机端 /unlock（独立页，不套 Layout） ----------
await send('Emulation.setDeviceMetricsOverride', mobile);
await send('Page.navigate', { url: BASE + '/unlock' });
await sleep(2200);
const mUnlock = JSON.parse(await ev(`JSON.stringify({
  sw: document.documentElement.scrollWidth, iw: window.innerWidth,
  overflow: document.documentElement.scrollWidth - window.innerWidth,
  bottomNav: !!document.querySelector('nav[aria-label="底部导航"]'),
  hasBat: document.body.innerText.includes('重置密码.bat'),
  hasSetup: document.body.innerText.includes('首次设置密码')
})`));
check('5a1 手机 /unlock 无横向溢出', mUnlock.overflow <= 1, JSON.stringify(mUnlock));
check('5a2 手机 /unlock 文案与表单存在', mUnlock.hasBat && mUnlock.hasSetup, JSON.stringify(mUnlock));
check('5a3 手机 /unlock 无底部Tab（独立页符合设计）', !mUnlock.bottomNav, JSON.stringify(mUnlock));

// ---------- 2. setup → unlock ----------
await send('Emulation.setDeviceMetricsOverride', desktop);
await send('Page.navigate', { url: BASE + '/unlock' });
await sleep(1600);
const pwRes = await ev(`(() => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  const user = document.querySelector('input[autocomplete="username"]');
  if (user) { setter.call(user, 'uitest'); user.dispatchEvent(new Event('input', { bubbles: true })); }
  const inputs = [...document.querySelectorAll('input[type=password]')];
  setter.call(inputs[0], 'TestPass2026!'); inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
  setter.call(inputs[1], 'TestPass2026!'); inputs[1].dispatchEvent(new Event('input', { bubbles: true }));
  return inputs.length;
})()`);
check('2a 账号框 + 双密码输入框存在', pwRes === 2, 'count=' + pwRes);
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('设置并解锁')).click()`);
await sleep(2600);
check('2b setup+unlock 后进入首页', (await ev('location.pathname')) === '/' && (await ev(`document.body.innerText.includes('数据面板')`)), 'path=' + (await ev('location.pathname')));

// ---------- 3. 成员名册 Tab ----------
await send('Page.navigate', { url: BASE + '/settings' });
await sleep(2200);
const sText = await ev('document.body.innerText');
check('3a 双 Tab 渲染', sText.includes('成员名册') && sText.includes('系统设置'));
check('3b 列表列：姓名/工号/手机脱敏/状态/操作', ['姓名', '工号', '手机（脱敏）', '状态', '操作'].every((t) => sText.includes(t)));
check('3c 默认停留在成员名册', (await ev(`document.querySelectorAll('tbody tr').length`)) >= 10);

// 打开编辑 Modal，检查三段表单
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '编辑').click()`);
await sleep(700);
const mText = await ev('document.body.innerText');
check('3d 编辑弹窗三段表单', ['基本信息', '证件与联系', '在职信息'].every((t) => mText.includes(t)));
check('3e 证件字段占位文案', await ev(`!!document.querySelector('input[placeholder="已保存，留空表示不修改"]')`));

// 写入手机号并保存，制造可 reveal 的敏感数据
await ev(`(() => {
  const i = document.querySelector('input[placeholder="已保存，留空表示不修改"]');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(i, '13800138000'); i.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '保存').click()`);
await sleep(1600);
check('3f 保存后弹窗关闭', !(await ev(`!!document.querySelector('.fixed.inset-0.z-50')`)));

// 重新打开编辑，点「显示」验证 reveal
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '编辑').click()`);
await sleep(800);
check('3g 已保存字段旁出现「显示」按钮', await ev(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === '显示')`));
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '显示').click()`);
await sleep(1400);
const shown = await ev(`document.querySelector('input[placeholder="已保存，留空表示不修改"]').value`);
check('3h reveal 明文填入输入框', shown === '13800138000', JSON.stringify(shown));
console.log('    等待 31 秒验证自动清空…');
await sleep(31000);
const cleared = await ev(`document.querySelector('input[placeholder="已保存，留空表示不修改"]').value`);
check('3i 30 秒后明文自动清空', cleared === '', JSON.stringify(cleared));
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '取消').click()`);
await sleep(400);

// ---------- 4. 系统设置 Tab ----------
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '系统设置').click()`);
await sleep(1100);
const sysText = await ev('document.body.innerText');
const sysItems = ['备份设置', '开启自动备份', '保留份数', '备份列表', '立即备份', '查看日志', '全量备份与恢复', '导出全量备份（JSON）', '从备份文件恢复', '重置为演示数据', '数据概览'];
check('4a 系统设置各区块均渲染', sysItems.every((t) => sysText.includes(t)), JSON.stringify(sysItems.filter((t) => !sysText.includes(t))));

// ---------- 5b. 手机端 /settings ----------
await send('Emulation.setDeviceMetricsOverride', mobile);
await send('Page.navigate', { url: BASE + '/settings' });
await sleep(2200);
const mSet = JSON.parse(await ev(`JSON.stringify({
  sw: document.documentElement.scrollWidth, iw: window.innerWidth,
  overflow: document.documentElement.scrollWidth - window.innerWidth,
  navVisible: (() => { const n = document.querySelector('nav[aria-label="底部导航"]'); if (!n) return false; const r = n.getBoundingClientRect(); return r.height > 40 && r.bottom <= window.innerHeight + 1; })(),
  activeTab: [...document.querySelectorAll('nav[aria-label="底部导航"] a')].filter(a => a.className.includes('text-indigo-600')).map(a => a.textContent.trim()).join(','),
  tabs: document.body.innerText.includes('成员名册') && document.body.innerText.includes('系统设置')
})`));
check('5b1 手机 /settings 无横向溢出', mSet.overflow <= 1, JSON.stringify(mSet));
check('5b2 手机底部 Tab 可见且高亮设置', mSet.navVisible && mSet.activeTab.includes('设置'), JSON.stringify(mSet));
check('5b3 手机双 Tab 渲染', mSet.tabs, JSON.stringify(mSet));

// ---------- 6. 锁定按钮跳回 /unlock ----------
await send('Emulation.setDeviceMetricsOverride', desktop);
await send('Page.navigate', { url: BASE + '/settings' });
await sleep(1800);
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('锁定台账')).click()`);
await sleep(2200);
check('6 点击锁定后跳回 /unlock', (await ev('location.pathname')) === '/unlock', 'path=' + (await ev('location.pathname')));

console.log(errors.length ? `\nCONSOLE ERRORS:\n${errors.join('\n')}` : '\nno console errors');
console.log(`\nRESULT ok=${ok} fail=${fail}`);
ws.close();
process.exit(fail || errors.length ? 1 : 0);
