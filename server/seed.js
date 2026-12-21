import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, initSchema } from './db.js';
import { addDays, todayStr, isWeekend, inclusiveDays, localNow, fmtDate, parseDate } from './dates.js';

// 演示数据：10 名成员 / 近 60 天考勤 / 8 条休班记录 / 6 条投诉
const EMPLOYEES = [
  ['张伟', '前端工程师'],
  ['李娜', '后端工程师'],
  ['王强', '测试工程师'],
  ['赵敏', '运维工程师'],
  ['刘洋', '运营专员'],
  ['陈静', '内容运营'],
  ['杨帆', '用户运营'],
  ['黄磊', '销售经理'],
  ['周婷', '销售顾问'],
  ['吴昊', '行政专员'],
];

const LEAVES = [
  { emp: 0, startOffset: -3, len: 2, type: '年假', note: '回老家探亲' },
  { emp: 1, startOffset: -10, len: 1, type: '病假', note: '感冒发烧' },
  { emp: 4, startOffset: -6, len: 3, type: '休班', note: '调休' },
  { emp: 5, startOffset: -2, len: 1, type: '事假', note: '办理证件' },
  { emp: 7, startOffset: -14, len: 2, type: '休班', note: '轮休' },
  { emp: 8, startOffset: -1, len: 2, type: '年假', note: '年假出游' },
  { emp: 2, startOffset: -20, len: 1, type: '事假', note: '家里有事' },
  { emp: 9, startOffset: -8, len: 1, type: '休班', note: '排休' },
];

// 客户投诉员工记录：emp 为被投诉员工在 EMPLOYEES 中的下标（只保留 客户 / 员工 / 日期 / 事由 / 备注）
const COMPLAINTS = [
  { emp: 1, customer: '电商客户 · 赵总', content: '下单页面连续两天出现 500 报错，客户反馈影响正常营业，要求尽快排查并给出说明。', note: '已安排排查，待回复客户', happenedOffset: -1 },
  { emp: 4, customer: '门店客户 · 陈女士', content: '咨询活动规则时对接人多次打断其说话、解释不耐烦，客户希望公司加强沟通培训。', note: '', happenedOffset: -2 },
  { emp: 0, customer: '品牌客户 · 李经理', content: '原定上周五上线的改版页面延期至今未交付，客户已多次催问进度。', note: '已协调加急处理，承诺本周五前完成交付', happenedOffset: -3 },
  { emp: 7, customer: '企业客户 · 周总', content: '签约前销售口头承诺的折扣未体现在合同与账单中，客户认为存在误导。', note: '已核实并补发等额优惠券，待客户确认', happenedOffset: -5 },
  { emp: 8, customer: '新客户 · 孙先生', content: '客户在微信上咨询产品报价，两天内未收到任何回复。', note: '已致电道歉并指定专人跟进，客户表示接受', happenedOffset: -9 },
  { emp: 5, customer: '合作方 · 某商场', content: '对外发布的活动海报中商品价格标注错误，合作方按错误价格执行后产生纠纷。', note: '已更正文案并致歉，差额已协商解决', happenedOffset: -12 },
  { emp: 9, customer: '来访客户 · 刘女士', content: '客户到访登记时反映前台接待语气不耐烦、引导不清晰。', note: '已沟通提醒，后续回访客户表示满意', happenedOffset: -15 },
  { emp: 3, customer: '科技公司 · 吴工', content: '约定的数据迁移窗口未按时完成，导致客户业务切换顺延一天。', note: '已重新排期并完成迁移，客户确认业务恢复', happenedOffset: -18 },
];

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function upsertAttendance(db, employeeId, date, status, note, ts, leaveId = null) {
  db.prepare(
    `INSERT INTO attendance(employee_id, date, status, note, created_at, updated_at, leave_id)
     VALUES(?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(employee_id, date) DO UPDATE SET status=excluded.status, note=excluded.note, updated_at=excluded.updated_at, leave_id=excluded.leave_id`
  ).run(employeeId, date, status, note, ts, ts, leaveId);
}

export function seed(db, { reset = false } = {}) {
  if (reset) {
    db.exec('DELETE FROM attendance; DELETE FROM leave_records; DELETE FROM complaints; DELETE FROM employees;');
    db.exec("DELETE FROM sqlite_sequence WHERE name IN ('employees','attendance','leave_records','complaints');");
  }
  const ts = localNow();
  const rnd = makeRng(20261218);
  const today = todayStr();

  const empIds = [];
  const insEmp = db.prepare('INSERT INTO employees(name, note, active, created_at) VALUES(?,?,1,?)');
  for (const [name, note] of EMPLOYEES) {
    const info = insEmp.run(name, note, ts);
    empIds.push(Number(info.lastInsertRowid));
  }

  // 近 60 天考勤（仅工作日）
  for (let offset = 60; offset >= 0; offset--) {
    const date = addDays(today, -offset);
    if (isWeekend(date)) continue;
    for (const empId of empIds) {
      const r = rnd();
      let status = '出勤';
      let note = '';
      if (r < 0.06) {
        status = '迟到';
        note = `迟到 ${10 + Math.floor(rnd() * 25)} 分钟`;
      } else if (r < 0.09) {
        status = '请假';
        note = rnd() < 0.5 ? '事假' : '病假';
      } else if (r < 0.11) {
        status = '休班';
        note = '排休';
      }
      upsertAttendance(db, empId, date, status, note, ts);
    }
  }

  // 休班记录（并同步考勤）
  const insLeave = db.prepare(
    'INSERT INTO leave_records(employee_id, start_date, end_date, days, type, note, created_at) VALUES(?,?,?,?,?,?,?)'
  );
  for (const l of LEAVES) {
    const start = addDays(today, l.startOffset);
    const end = addDays(start, l.len - 1);
    const days = inclusiveDays(start, end);
    const empId = empIds[l.emp];
    const info = insLeave.run(empId, start, end, days, l.type, l.note, ts);
    const leaveId = Number(info.lastInsertRowid);
    const attStatus = l.type === '休班' ? '休班' : '请假';
    for (let d = start; d <= end; d = addDays(d, 1)) {
      upsertAttendance(db, empId, d, attStatus, `休班记录自动标记（${l.type}）`, ts, leaveId);
    }
  }

  // 客户投诉员工记录
  const insComplaint = db.prepare(
    'INSERT INTO complaints(customer_name, employee_id, happened_at, content, note, created_at, updated_at) VALUES(?,?,?,?,?,?,?)'
  );
  for (const c of COMPLAINTS) {
    insComplaint.run(c.customer, empIds[c.emp], addDays(today, c.happenedOffset), c.content, c.note, ts, ts);
  }
}

export function seedIfEmpty(db) {
  const row = db.prepare('SELECT COUNT(*) AS c FROM employees').get();
  if (Number(row.c) === 0) seed(db, { reset: true });
}

// 命令行：node server/seed.js --reset
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const db = openDb();
  initSchema(db);
  seed(db, { reset: process.argv.includes('--reset') });
  const c = db.prepare('SELECT (SELECT COUNT(*) FROM employees) e, (SELECT COUNT(*) FROM attendance) a, (SELECT COUNT(*) FROM leave_records) l, (SELECT COUNT(*) FROM complaints) c').get();
  console.log(`[seed] done:`, JSON.stringify(c));
  db.close();
}
