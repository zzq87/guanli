// 本地日期工具：统一按本地时区处理，日期字符串格式 YYYY-MM-DD
export function fmtDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

export function parseDate(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function todayStr() {
  return fmtDate(new Date());
}

export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return fmtDate(d);
}

export function isWeekend(s) {
  const w = parseDate(s).getDay();
  return w === 0 || w === 6;
}

export function inclusiveDays(start, end) {
  const a = parseDate(start).getTime();
  const b = parseDate(end).getTime();
  return Math.round((b - a) / 86400000) + 1;
}

export function localNow() {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${fmtDate(d)} ${hh}:${mm}:${ss}`;
}

export function monthRange(offset = 0) {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const last = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
  return { start: fmtDate(first), end: fmtDate(last) };
}

export function resolveRange(range) {
  const today = todayStr();
  if (range === 'last_month') {
    const r = monthRange(-1);
    return { start: r.start, end: r.end };
  }
  if (range === '90d') {
    return { start: addDays(today, -89), end: today };
  }
  // 默认本月：1 号到今天
  const now = new Date();
  const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  return { start, end: today };
}
