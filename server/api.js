import express from 'express';
import { ATTENDANCE_STATUSES, LEAVE_TYPES, DB_PATH } from './db.js';
import { todayStr, addDays, inclusiveDays, localNow, resolveRange, parseDate, fmtDate } from './dates.js';
import { seed } from './seed.js';
import {
  hasPassword, getUsername, setupAccount, unlockWithAccount, changeUsername, lock,
  createSession, verifySession, destroySession,
  encryptField, decryptField, recordAudit, getAudit, maskField,
} from './security.js';
import { createBackupService } from './backup.js';

export function createApi(db) {
  const r = express.Router();
  const all = (sql, p = []) => db.prepare(sql).all(...p);
  const get = (sql, p = []) => db.prepare(sql).get(...p);
  const run = (sql, p = []) => db.prepare(sql).run(...p);
  const tx = (fn) => {
    db.exec('BEGIN');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw e;
    }
  };

  // 把异常统一转成 JSON 错误
  const wrap = (handler) => (req, res) => {
    try {
      handler(req, res);
    } catch (e) {
      console.error('[api]', req.method, req.path, e);
      const msg = String(e.message || '');
      if (msg.includes('FOREIGN KEY')) {
        return res.status(400).json({ error: '数据关联校验失败：引用的记录不存在' });
      }
      if (msg.includes('UNIQUE')) {
        return res.status(400).json({ error: '数据重复：该记录已存在' });
      }
      const status = e.status || 500;
      return res.status(status).json({ error: status === 500 ? '服务器内部错误' : (msg || '请求失败') });
    }
  };

  const bad = (res, msg) => res.status(400).json({ error: msg });
  const badRequest = (msg) => Object.assign(new Error(msg), { status: 400 });

  // express4 默认不解析 cookie，这里手动读取
  function parseCookies(req) {
    const out = {};
    const header = req.headers.cookie || '';
    for (const part of header.split(';')) {
      const idx = part.indexOf('=');
      if (idx < 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
    }
    return out;
  }

  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  function isValidDate(s) {
    if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
    const d = parseDate(s);
    return !Number.isNaN(d.getTime()) && fmtDate(d) === s;
  }

  /* ================= 认证（无需解锁） ================= */
  r.get('/auth/status', wrap((req, res) => {
    // 状态只描述「当前请求所在的浏览器会话」，不能返回全局密钥状态：
    // 否则一台设备解锁后，另一台无 cookie 的设备会被误判为已解锁，导致 / 与 /unlock 反复跳转。
    const authed = verifySession(parseCookies(req).ledger_sid);
    res.json({
      has_password: hasPassword(),
      username: getUsername(),
      unlocked: authed,
      authenticated: authed,
    });
  }));

  r.post('/auth/setup', wrap((req, res) => {
    if (hasPassword()) throw badRequest('账号已设置');
    const { username, password } = req.body || {};
    try { setupAccount(username, password); } catch (e) { throw badRequest(e.message); }
    res.json({ ok: true });
  }));

  r.post('/auth/unlock', wrap((req, res) => {
    const { username, password } = req.body || {};
    try { unlockWithAccount(username, password); } catch (e) { throw badRequest(e.message); }
    const token = createSession();
    res.cookie('ledger_sid', token, { httpOnly: true, sameSite: 'strict', path: '/' });
    res.json({ ok: true });
  }));

  r.post('/auth/lock', wrap((req, res) => {
    destroySession(parseCookies(req).ledger_sid);
    lock();
    res.clearCookie('ledger_sid', { path: '/' });
    res.json({ ok: true });
  }));

  /* ================= 解锁 + 本地来源校验中间件 ================= */
  const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
  // HOST=0.0.0.0 时允许局域网 IP 访问；仍要求 Origin 与 Host 同源，保留 CSRF 防护。
  const LAN_MODE = String(process.env.HOST || '127.0.0.1') === '0.0.0.0';
  r.use((req, res, next) => {
    if (!verifySession(parseCookies(req).ledger_sid)) {
      return res.status(401).json({ error: '请先解锁' });
    }
    if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
      const host = String(req.get('host') || '').split(':')[0].toLowerCase();
      if (!LAN_MODE && !ALLOWED_HOSTS.has(host)) return res.status(403).json({ error: '禁止的访问来源' });
      const origin = req.get('origin');
      if (origin) {
        try {
          const originHost = new URL(origin).hostname.toLowerCase();
          if (!LAN_MODE && !ALLOWED_HOSTS.has(originHost)) {
            return res.status(403).json({ error: '禁止的访问来源' });
          }
          if (LAN_MODE && originHost !== host) {
            return res.status(403).json({ error: '禁止的访问来源' });
          }
        } catch {
          return res.status(403).json({ error: '禁止的访问来源' });
        }
      }
      if (req.get('x-requested-with') !== 'XMLHttpRequest') {
        return res.status(403).json({ error: '缺少必要的请求头' });
      }
    }
    next();
  });

  r.put('/auth/username', wrap((req, res) => {
    const { username, password } = req.body || {};
    try { changeUsername(username, password); } catch (e) { throw badRequest(e.message); }
    res.json({ ok: true, username: getUsername() });
  }));

  const backup = createBackupService(db);
  backup.registerRoutes(r, wrap);

  /* ================= 员工资料校验工具 ================= */
  const PHONE_RE = /^1[3-9]\d{9}$/;
  function validateIdNumber(s) {
    if (!/^\d{17}[\dXx]$/.test(s)) return false;
    const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    const codes = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
    let sum = 0;
    for (let i = 0; i < 17; i++) sum += Number(s[i]) * weights[i];
    return codes[sum % 11] === s[17].toUpperCase();
  }

  // 敏感字段：未提供则保留原密文；提供空串则清空；否则加密后存储
  function buildEmployee(body, cur) {
    const isNew = !cur;
    const pick = (key, def) => {
      if (body[key] !== undefined) return String(body[key] == null ? '' : body[key]).trim();
      return isNew ? def : cur[key];
    };
    const name = pick('name', '');
    if (!name) return { error: '姓名不能为空' };
    const note = pick('note', '');
    const employee_no = pick('employee_no', '');
    const hire_date = pick('hire_date', '');
    const leave_date = pick('leave_date', '');
    const active = body.active !== undefined ? (body.active ? 1 : 0) : (isNew ? 1 : cur.active);

    const phone = body.phone !== undefined ? String(body.phone == null ? '' : body.phone).trim() : null;
    const idNumber = body.id_number !== undefined ? String(body.id_number == null ? '' : body.id_number).trim() : null;
    if (phone && !PHONE_RE.test(phone)) return { error: '手机号格式不正确（应为 11 位手机号）' };
    if (idNumber && !validateIdNumber(idNumber)) return { error: '身份证号格式不正确（应为 18 位且校验位正确）' };
    if (hire_date && !isValidDate(hire_date)) return { error: '入职日期格式不正确' };
    if (leave_date && !isValidDate(leave_date)) return { error: '离职日期格式不正确' };
    if (leave_date && hire_date && leave_date < hire_date) return { error: '离职日期不能早于入职日期' };
    if (employee_no) {
      const dup = get('SELECT id FROM employees WHERE employee_no = ? AND id != ?', [employee_no, isNew ? 0 : cur.id]);
      if (dup) return { error: '工号已存在' };
    }
    const enc = (key, plain) => body[key] === undefined
      ? (isNew ? '' : cur[key + '_enc'])
      : (plain ? encryptField(plain) : '');
    return {
      name, note, employee_no, hire_date, leave_date, active,
      phone_enc: enc('phone', phone),
      address_enc: enc('address', body.address === undefined ? null : String(body.address == null ? '' : body.address).trim()),
      id_number_enc: enc('id_number', idNumber),
      emergency_phone_enc: enc('emergency_phone', body.emergency_phone === undefined ? null : String(body.emergency_phone == null ? '' : body.emergency_phone).trim()),
    };
  }

  // 对外输出：绝不返回明文或 *_enc
  function publicEmployee(e) {
    return {
      id: e.id,
      name: e.name,
      note: e.note,
      active: Number(e.active) === 1,
      record_count: e.record_count === undefined ? 0 : e.record_count,
      employee_no: e.employee_no || '',
      hire_date: e.hire_date || '',
      leave_date: e.leave_date || '',
      phone_masked: maskField('phone', decryptField(e.phone_enc)),
      address_masked: maskField('address', decryptField(e.address_enc)),
      id_number_masked: maskField('id_number', decryptField(e.id_number_enc)),
      emergency_phone_masked: maskField('emergency_phone', decryptField(e.emergency_phone_enc)),
      has_phone: !!e.phone_enc,
      has_address: !!e.address_enc,
      has_id_number: !!e.id_number_enc,
      has_emergency_phone: !!e.emergency_phone_enc,
    };
  }

  /* ================= 成员 ================= */
  r.get('/employees', wrap((req, res) => {
    const includeAll = req.query.all === '1';
    const rows = all(
      `SELECT e.*, (SELECT COUNT(*) FROM attendance a WHERE a.employee_id = e.id) AS record_count
       FROM employees e ${includeAll ? '' : 'WHERE e.active = 1'}
       ORDER BY e.id`
    );
    res.json(rows.map(publicEmployee));
  }));

  r.post('/employees', wrap((req, res) => {
    const f = buildEmployee(req.body || {}, null);
    if (f.error) return bad(res, f.error);
    const info = run(
      `INSERT INTO employees(name, note, active, created_at, phone_enc, address_enc, id_number_enc, emergency_phone_enc, hire_date, leave_date, employee_no)
       VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      [f.name, f.note, f.active, localNow(), f.phone_enc, f.address_enc, f.id_number_enc, f.emergency_phone_enc, f.hire_date, f.leave_date, f.employee_no]
    );
    backup.scheduleBackup();
    res.json(publicEmployee(get('SELECT * FROM employees WHERE id = ?', [Number(info.lastInsertRowid)])));
  }));

  r.put('/employees/:id', wrap((req, res) => {
    const id = Number(req.params.id);
    const cur = get('SELECT * FROM employees WHERE id = ?', [id]);
    if (!cur) return res.status(404).json({ error: '成员不存在' });
    const f = buildEmployee(req.body || {}, cur);
    if (f.error) return bad(res, f.error);
    run(
      `UPDATE employees SET name=?, note=?, active=?, phone_enc=?, address_enc=?, id_number_enc=?, emergency_phone_enc=?, hire_date=?, leave_date=?, employee_no=? WHERE id=?`,
      [f.name, f.note, f.active, f.phone_enc, f.address_enc, f.id_number_enc, f.emergency_phone_enc, f.hire_date, f.leave_date, f.employee_no, id]
    );
    backup.scheduleBackup();
    res.json(publicEmployee(get('SELECT * FROM employees WHERE id = ?', [id])));
  }));

  r.delete('/employees/:id', wrap((req, res) => {
    const id = Number(req.params.id);
    const cur = get('SELECT * FROM employees WHERE id = ?', [id]);
    if (!cur) return res.status(404).json({ error: '成员不存在' });
    run('DELETE FROM employees WHERE id = ?', [id]);
    backup.scheduleBackup();
    res.json({ ok: true });
  }));

  // 按需查看完整值：只返回请求的明文字段，并写审计（绝不记录明文）
  r.get('/employees/:id/reveal', wrap((req, res) => {
    const id = Number(req.params.id);
    const cur = get('SELECT * FROM employees WHERE id = ?', [id]);
    if (!cur) return res.status(404).json({ error: '成员不存在' });
    const fields = String(req.query.fields || '').split(',').map((s) => s.trim()).filter(Boolean);
    const allowed = new Set(['phone', 'address', 'id_number', 'emergency_phone']);
    const out = {};
    for (const f of fields) {
      if (!allowed.has(f)) continue;
      out[f] = decryptField(cur[f + '_enc']);
      recordAudit({ event: 'reveal', employee_id: id, field: f });
    }
    res.json(out);
  }));

  r.get('/audit', wrap((req, res) => res.json(getAudit())));

  /* ================= 考勤 ================= */
  function upsertAttendance(employeeId, date, status, note, ts, leaveId = null) {
    run(
      `INSERT INTO attendance(employee_id, date, status, note, created_at, updated_at, leave_id) VALUES(?,?,?,?,?,?,?)
       ON CONFLICT(employee_id, date) DO UPDATE SET status=excluded.status, note=excluded.note, updated_at=excluded.updated_at, leave_id=excluded.leave_id`,
      [employeeId, date, status, note || '', ts, ts, leaveId]
    );
  }

  r.get('/attendance', wrap((req, res) => {
    const { start, end, employee_id, status } = req.query;
    let sql = `SELECT a.*, e.name AS employee_name
               FROM attendance a JOIN employees e ON e.id = a.employee_id WHERE 1=1`;
    const p = [];
    if (start) { sql += ' AND a.date >= ?'; p.push(start); }
    if (end) { sql += ' AND a.date <= ?'; p.push(end); }
    if (employee_id) { sql += ' AND a.employee_id = ?'; p.push(Number(employee_id)); }
    if (status) { sql += ' AND a.status = ?'; p.push(status); }
    sql += ' ORDER BY a.date DESC, e.id';
    res.json(all(sql, p));
  }));

  r.post('/attendance', wrap((req, res) => {
    const { employee_id, date, status, note = '' } = req.body || {};
    if (!employee_id || !ATTENDANCE_STATUSES.includes(status)) return bad(res, '参数不完整或状态不合法');
    if (!isValidDate(date)) return bad(res, '日期格式不正确（应为 YYYY-MM-DD）');
    const emp = get('SELECT id FROM employees WHERE id = ?', [Number(employee_id)]);
    if (!emp) return bad(res, '成员不存在');
    upsertAttendance(Number(employee_id), date, status, String(note).trim(), localNow());
    backup.scheduleBackup();
    res.json(get(
      `SELECT a.*, e.name AS employee_name FROM attendance a JOIN employees e ON e.id = a.employee_id
       WHERE a.employee_id = ? AND a.date = ?`, [Number(employee_id), date]
    ));
  }));

  // 批量补录：日期区间 × 多成员
  r.post('/attendance/batch', wrap((req, res) => {
    const { employee_ids, start_date, end_date, status, note = '', overwrite = true, weekdays_only = false } = req.body || {};
    if (!Array.isArray(employee_ids) || employee_ids.length === 0) return bad(res, '请至少选择一名成员');
    if (!isValidDate(start_date) || !isValidDate(end_date) || start_date > end_date) return bad(res, '日期范围不正确');
    if (!ATTENDANCE_STATUSES.includes(status)) return bad(res, '状态不合法');
    const dayCount = inclusiveDays(start_date, end_date);
    if (dayCount > 400) return bad(res, '日期范围过大（最多 400 天）');
    const validIds = employee_ids.map(Number);
    if (validIds.some((n) => !Number.isInteger(n) || n <= 0)) return bad(res, '成员参数不合法');
    const placeholders = validIds.map(() => '?').join(',');
    const found = all(`SELECT id FROM employees WHERE id IN (${placeholders})`, validIds).length;
    if (found !== new Set(validIds).size) return bad(res, '包含不存在的成员');
    const ts = localNow();
    let affected = 0;
    let skipped = 0;
    tx(() => {
      const exists = db.prepare('SELECT id FROM attendance WHERE employee_id = ? AND date = ?');
      for (let i = 0; i < dayCount; i++) {
        const d = addDays(start_date, i);
        const wd = parseDate(d).getDay();
        if (weekdays_only && (wd === 0 || wd === 6)) continue;
        for (const empId of validIds) {
          if (!overwrite && exists.get(empId, d)) { skipped++; continue; }
          upsertAttendance(empId, d, status, String(note).trim(), ts);
          affected++;
        }
      }
    });
    backup.scheduleBackup();
    res.json({ ok: true, affected, skipped });
  }));

  r.put('/attendance/:id', wrap((req, res) => {
    const id = Number(req.params.id);
    const cur = get('SELECT * FROM attendance WHERE id = ?', [id]);
    if (!cur) return res.status(404).json({ error: '考勤记录不存在' });
    const { status = cur.status, note = cur.note } = req.body || {};
    if (!ATTENDANCE_STATUSES.includes(status)) return bad(res, '状态不合法');
    run('UPDATE attendance SET status = ?, note = ?, updated_at = ? WHERE id = ?', [status, String(note).trim(), localNow(), id]);
    backup.scheduleBackup();
    res.json(get('SELECT a.*, e.name AS employee_name FROM attendance a JOIN employees e ON e.id = a.employee_id WHERE a.id = ?', [id]));
  }));

  r.delete('/attendance/:id', wrap((req, res) => {
    const id = Number(req.params.id);
    const cur = get('SELECT id FROM attendance WHERE id = ?', [id]);
    if (!cur) return res.status(404).json({ error: '考勤记录不存在' });
    run('DELETE FROM attendance WHERE id = ?', [id]);
    backup.scheduleBackup();
    res.json({ ok: true });
  }));

  /* ================= 休班 / 请假 ================= */
  const AUTO_NOTE_PREFIX = '休班记录自动标记';

  // 自动标记的考勤通过 leave_id 关联到休班记录，删除/修改休班记录时按 leave_id 精确清理
  function syncLeaveAttendance(employeeId, start, end, type, leaveId) {
    const attStatus = type === '休班' ? '休班' : '请假';
    const note = `${AUTO_NOTE_PREFIX}（${type}）`;
    const ts = localNow();
    const n = inclusiveDays(start, end);
    for (let i = 0; i < n; i++) {
      upsertAttendance(employeeId, addDays(start, i), attStatus, note, ts, leaveId);
    }
  }

  r.get('/leaves', wrap((req, res) => {
    const { employee_id, type, start, end, q } = req.query;
    let sql = `SELECT l.*, e.name AS employee_name
               FROM leave_records l JOIN employees e ON e.id = l.employee_id WHERE 1=1`;
    const p = [];
    if (employee_id) { sql += ' AND l.employee_id = ?'; p.push(Number(employee_id)); }
    if (type) { sql += ' AND l.type = ?'; p.push(type); }
    if (start) { sql += ' AND l.end_date >= ?'; p.push(start); }
    if (end) { sql += ' AND l.start_date <= ?'; p.push(end); }
    if (q) { sql += ' AND (e.name LIKE ? OR l.note LIKE ?)'; p.push(`%${q}%`, `%${q}%`); }
    sql += ' ORDER BY l.start_date DESC, l.id DESC';
    res.json(all(sql, p));
  }));

  r.post('/leaves', wrap((req, res) => {
    const { employee_id, type, start_date, end_date, note = '', sync = true } = req.body || {};
    let { days } = req.body || {};
    if (!employee_id) return bad(res, '请选择成员');
    if (!LEAVE_TYPES.includes(type)) return bad(res, '休班类型不合法');
    if (!isValidDate(start_date) || !isValidDate(end_date) || start_date > end_date) return bad(res, '起止日期不正确');
    if (inclusiveDays(start_date, end_date) > 400) return bad(res, '日期范围过大（最多 400 天）');
    const emp = get('SELECT id FROM employees WHERE id = ?', [Number(employee_id)]);
    if (!emp) return bad(res, '成员不存在');
    const autoDays = inclusiveDays(start_date, end_date);
    days = days === undefined || days === null || days === '' ? autoDays : Number(days);
    if (!(days > 0)) return bad(res, '天数必须大于 0');
    const ts = localNow();
    let id;
    tx(() => {
      const info = run(
        'INSERT INTO leave_records(employee_id, start_date, end_date, days, type, note, created_at) VALUES(?,?,?,?,?,?,?)',
        [Number(employee_id), start_date, end_date, days, type, String(note).trim(), ts]
      );
      id = Number(info.lastInsertRowid);
      if (sync) syncLeaveAttendance(Number(employee_id), start_date, end_date, type, id);
    });
    backup.scheduleBackup();
    res.json(get('SELECT l.*, e.name AS employee_name FROM leave_records l JOIN employees e ON e.id = l.employee_id WHERE l.id = ?', [id]));
  }));

  r.put('/leaves/:id', wrap((req, res) => {
    const id = Number(req.params.id);
    const cur = get('SELECT * FROM leave_records WHERE id = ?', [id]);
    if (!cur) return res.status(404).json({ error: '休班记录不存在' });
    const body = req.body || {};
    const employee_id = body.employee_id !== undefined ? Number(body.employee_id) : cur.employee_id;
    const type = body.type !== undefined ? body.type : cur.type;
    const start_date = body.start_date !== undefined ? body.start_date : cur.start_date;
    const end_date = body.end_date !== undefined ? body.end_date : cur.end_date;
    const note = body.note !== undefined ? String(body.note).trim() : cur.note;
    let days = body.days !== undefined ? Number(body.days) : cur.days;
    const sync = body.sync !== undefined ? !!body.sync : false;
    if (!LEAVE_TYPES.includes(type)) return bad(res, '休班类型不合法');
    if (!isValidDate(start_date) || !isValidDate(end_date) || start_date > end_date) return bad(res, '起止日期不正确');
    if (!(days > 0)) return bad(res, '天数必须大于 0');
    const emp = get('SELECT id FROM employees WHERE id = ?', [employee_id]);
    if (!emp) return bad(res, '成员不存在');
    tx(() => {
      run('UPDATE leave_records SET employee_id=?, start_date=?, end_date=?, days=?, type=?, note=? WHERE id=?', [
        employee_id, start_date, end_date, days, type, note, id,
      ]);
      // 先清掉这条记录之前自动标记的考勤，再按新范围重新同步
      run('DELETE FROM attendance WHERE leave_id = ?', [id]);
      if (sync) syncLeaveAttendance(employee_id, start_date, end_date, type, id);
    });
    backup.scheduleBackup();
    res.json(get('SELECT l.*, e.name AS employee_name FROM leave_records l JOIN employees e ON e.id = l.employee_id WHERE l.id = ?', [id]));
  }));

  r.delete('/leaves/:id', wrap((req, res) => {
    const id = Number(req.params.id);
    const cur = get('SELECT * FROM leave_records WHERE id = ?', [id]);
    if (!cur) return res.status(404).json({ error: '休班记录不存在' });
    tx(() => {
      run('DELETE FROM leave_records WHERE id = ?', [id]);
      // 只清理由这条休班记录自动标记的考勤，不影响手工登记或其它休班记录的考勤
      run('DELETE FROM attendance WHERE leave_id = ?', [id]);
    });
    backup.scheduleBackup();
    res.json({ ok: true });
  }));

  /* ================= 投诉（客户投诉员工记录） ================= */
  // 字段精简为：投诉客户 customer_name / 被投诉员工 employee_id / 日期 happened_at / 事由 content / 备注 note
  const COMPLAINT_SELECT = `SELECT c.*, e.name AS employee_name
                            FROM complaints c LEFT JOIN employees e ON e.id = c.employee_id`;
  const getComplaint = (id) => get(`${COMPLAINT_SELECT} WHERE c.id = ?`, [id]);

  function normalizeEmployeeId(raw) {
    if (raw === undefined || raw === null || raw === '') return { value: null };
    const n = Number(raw);
    if (!Number.isInteger(n) || n <= 0) return { error: '被投诉员工参数不合法' };
    const emp = get('SELECT id FROM employees WHERE id = ?', [n]);
    if (!emp) return { error: '被投诉员工不存在' };
    return { value: n };
  }

  r.get('/complaints', wrap((req, res) => {
    const { q, start, end, employee_id } = req.query;
    let sql = `${COMPLAINT_SELECT} WHERE 1=1`;
    const p = [];
    if (start) { sql += ' AND c.happened_at >= ?'; p.push(start); }
    if (end) { sql += ' AND c.happened_at <= ?'; p.push(end); }
    if (employee_id) { sql += ' AND c.employee_id = ?'; p.push(Number(employee_id)); }
    if (q) {
      sql += ' AND (c.content LIKE ? OR c.note LIKE ? OR c.customer_name LIKE ? OR IFNULL(e.name, \'\') LIKE ?)';
      p.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY c.happened_at DESC, c.id DESC';
    res.json(all(sql, p));
  }));

  r.post('/complaints', wrap((req, res) => {
    const { customer_name = '', employee_id, content = '', note = '', happened_at } = req.body || {};
    if (!String(content).trim()) return bad(res, '请填写投诉事由');
    const happened = happened_at || todayStr();
    if (!isValidDate(happened)) return bad(res, '投诉日期格式不正确（应为 YYYY-MM-DD）');
    const emp = normalizeEmployeeId(employee_id);
    if (emp.error) return bad(res, emp.error);
    const ts = localNow();
    const info = run(
      'INSERT INTO complaints(customer_name, employee_id, happened_at, content, note, created_at, updated_at) VALUES(?,?,?,?,?,?,?)',
      [String(customer_name).trim(), emp.value, happened, String(content).trim(), String(note).trim(), ts, ts]
    );
    backup.scheduleBackup();
    res.json(getComplaint(Number(info.lastInsertRowid)));
  }));

  r.put('/complaints/:id', wrap((req, res) => {
    const id = Number(req.params.id);
    const cur = get('SELECT * FROM complaints WHERE id = ?', [id]);
    if (!cur) return res.status(404).json({ error: '投诉记录不存在' });
    const body = req.body || {};
    const customer_name = body.customer_name !== undefined ? String(body.customer_name).trim() : cur.customer_name;
    const employee_id = body.employee_id !== undefined ? body.employee_id : cur.employee_id;
    const happened_at = body.happened_at !== undefined ? body.happened_at : cur.happened_at;
    const content = body.content !== undefined ? String(body.content).trim() : cur.content;
    const note = body.note !== undefined ? String(body.note).trim() : cur.note;
    if (!content) return bad(res, '请填写投诉事由');
    if (!isValidDate(happened_at)) return bad(res, '投诉日期格式不正确（应为 YYYY-MM-DD）');
    const emp = normalizeEmployeeId(employee_id);
    if (emp.error) return bad(res, emp.error);
    run(
      'UPDATE complaints SET customer_name=?, employee_id=?, happened_at=?, content=?, note=?, updated_at=? WHERE id=?',
      [customer_name, emp.value, happened_at, content, note, localNow(), id]
    );
    backup.scheduleBackup();
    res.json(getComplaint(id));
  }));

  r.delete('/complaints/:id', wrap((req, res) => {
    const id = Number(req.params.id);
    const cur = get('SELECT id FROM complaints WHERE id = ?', [id]);
    if (!cur) return res.status(404).json({ error: '投诉记录不存在' });
    run('DELETE FROM complaints WHERE id = ?', [id]);
    backup.scheduleBackup();
    res.json({ ok: true });
  }));

  /* ================= 数据面板 ================= */
  r.get('/dashboard', wrap((req, res) => {
    const { start, end } = resolveRange(String(req.query.range || 'month'));
    const dayCount = inclusiveDays(start, end);

    // 未单独登记的「员工 × 日期」默认视为「出勤」。只补到今天，不生成未来日期；
    // 在职员工且日期落在入职/离职范围内的才算默认出勤。
    const today = todayStr();
    const empAll = all('SELECT id, hire_date, leave_date, active FROM employees ORDER BY id');
    const explicitPairs = new Set(
      all('SELECT employee_id, date FROM attendance WHERE date BETWEEN ? AND ?', [start, end])
        .map((x) => `${x.employee_id}|${x.date}`)
    );
    const implicitByDay = new Map();
    const implicitByEmp = new Map();
    for (const e of empAll) {
      if (Number(e.active) !== 1) continue;
      for (let d = start; d <= end; d = addDays(d, 1)) {
        if (d > today) continue;
        if (e.hire_date && d < e.hire_date) continue;
        if (e.leave_date && d > e.leave_date) continue;
        if (explicitPairs.has(`${e.id}|${d}`)) continue;
        implicitByDay.set(d, (implicitByDay.get(d) || 0) + 1);
        implicitByEmp.set(Number(e.id), (implicitByEmp.get(Number(e.id)) || 0) + 1);
      }
    }

    const rows = all(
      `SELECT a.date, a.status, COUNT(*) AS c FROM attendance a JOIN employees e ON e.id = a.employee_id
       WHERE a.date BETWEEN ? AND ? GROUP BY a.date, a.status`,
      [start, end]
    );

    // 按天或按周（>45 天）聚合
    const weekly = dayCount > 45;
    const buckets = [];
    const bucketIndex = new Map();
    const bucketKeyOf = (dateStr) => {
      if (!weekly) return dateStr;
      const dt = parseDate(dateStr);
      const wd = (dt.getDay() + 6) % 7; // 周一 = 0
      return addDays(dateStr, -wd);
    };
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const key = bucketKeyOf(d);
      if (!bucketIndex.has(key)) {
        bucketIndex.set(key, buckets.length);
        buckets.push({ key, label: weekly ? `${key.slice(5)} 周` : d.slice(5), 出勤: 0, 迟到: 0, 请假: 0, 休班: 0 });
      }
    }
    for (const row of rows) {
      const idx = bucketIndex.get(bucketKeyOf(row.date));
      if (idx === undefined) continue;
      if (buckets[idx][row.status] !== undefined) buckets[idx][row.status] += Number(row.c);
    }
    // 合并默认出勤到对应日期（或周）桶
    for (const [d, c] of implicitByDay) {
      const idx = bucketIndex.get(bucketKeyOf(d));
      if (idx !== undefined) buckets[idx].出勤 += c;
    }

    const totals = { total: 0, present: 0, late: 0, leave: 0 };
    for (const b of buckets) {
      totals.total += b.出勤 + b.迟到 + b.请假 + b.休班;
      totals.present += b.出勤 + b.迟到;
      totals.late += b.迟到;
      totals.leave += b.请假 + b.休班;
    }
    // 出勤率 = 实到（出勤 + 迟到）÷ 全部考勤记录（含请假、休班）
    const expected = totals.total;
    const attendanceRate = expected > 0 ? Math.round((totals.present / expected) * 1000) / 10 : 0;

    // 客户投诉：统计区间内的投诉条数
    const complaintCount = Number(
      get(
        `SELECT COUNT(*) AS c FROM complaints c LEFT JOIN employees e ON e.id = c.employee_id
         WHERE c.happened_at BETWEEN ? AND ?`,
        [start, end]
      ).c
    );
    const todayAbnormal = all(
      `SELECT a.id, a.date, a.status, a.note, e.name AS employee_name
       FROM attendance a JOIN employees e ON e.id = a.employee_id
       WHERE a.date = ? AND a.status = '迟到'       ORDER BY e.id`,
      [today]
    );
    const recentComplaints = all(
      `SELECT c.*, e.name AS employee_name FROM complaints c LEFT JOIN employees e ON e.id = c.employee_id
       WHERE 1=1 ORDER BY c.happened_at DESC, c.id DESC LIMIT 5`,
      []
    );
    const leaveTypes = all(
      `SELECT l.type, SUM(l.days) AS days FROM leave_records l JOIN employees e ON e.id = l.employee_id
       WHERE l.start_date <= ? AND l.end_date >= ? GROUP BY l.type ORDER BY days DESC`,
      [end, start]
    );
    // 休班/请假天数 = leave_records.days 合计
    const leaveDaysTotal = Math.round(leaveTypes.reduce((s, x) => s + Number(x.days || 0), 0) * 100) / 100;

    // ===== 员工维度统计（当前区间）：每人出勤 / 迟到 / 休班请假天数 / 客户投诉数 =====
    const empRows = all(`SELECT e.id, e.name, e.active FROM employees e ORDER BY e.id`);
    const attAgg = all(
      `SELECT a.employee_id,
              COUNT(*) AS total,
              SUM(CASE WHEN a.status IN ('出勤','迟到') THEN 1 ELSE 0 END) AS present,
              SUM(CASE WHEN a.status = '迟到' THEN 1 ELSE 0 END) AS late,
              SUM(CASE WHEN a.status IN ('请假','休班') THEN 1 ELSE 0 END) AS leave_att
       FROM attendance a JOIN employees e ON e.id = a.employee_id
       WHERE a.date BETWEEN ? AND ? GROUP BY a.employee_id`,
      [start, end]
    );
    const leaveAgg = all(
      `SELECT l.employee_id, SUM(l.days) AS days FROM leave_records l JOIN employees e ON e.id = l.employee_id
       WHERE l.start_date <= ? AND l.end_date >= ? GROUP BY l.employee_id`,
      [end, start]
    );
    const compAgg = all(
      `SELECT c.employee_id, COUNT(*) AS cnt FROM complaints c JOIN employees e ON e.id = c.employee_id
       WHERE c.happened_at BETWEEN ? AND ? GROUP BY c.employee_id`,
      [start, end]
    );
    const attMap = new Map(attAgg.map((x) => [Number(x.employee_id), x]));
    const leaveMap = new Map(leaveAgg.map((x) => [Number(x.employee_id), Number(x.days || 0)]));
    const compMap = new Map(compAgg.map((x) => [Number(x.employee_id), Number(x.cnt || 0)]));
    const employeeStats = empRows.map((e) => {
      const a = attMap.get(Number(e.id)) || {};
      const implicit = implicitByEmp.get(Number(e.id)) || 0;
      const total = Number(a.total || 0) + implicit;
      const present = Number(a.present || 0) + implicit;
      return {
        employee_id: Number(e.id),
        name: e.name,
        active: Number(e.active) === 1,
        presentDays: present,
        lateCount: Number(a.late || 0),
        leaveDays: Math.round((leaveMap.get(Number(e.id)) || 0) * 100) / 100,
        complaintCount: compMap.get(Number(e.id)) || 0,
        attendanceRate: total > 0 ? Math.round((present / total) * 1000) / 10 : null,
        totalRecords: total,
      };
    });

    res.json({
      range: { start, end, days: dayCount },
      kpi: {
        attendanceRate,
        presentDays: totals.present,
        lateCount: totals.late,
        leaveDays: leaveDaysTotal,
        complaintCount,
        totalRecords: totals.total,
      },
      daily: buckets,
      leaveTypes: leaveTypes.map((x) => ({ name: x.type, value: Number(x.days) })),
      employeeStats,
      alerts: { today, todayAbnormal, recentComplaints },
    });
  }));

  /* ================= 导出 / 备份 / 恢复 ================= */
  function csvCell(v) {
    let s = v === null || v === undefined ? '' : String(v);
    // 防 CSV 公式注入：以 = + - @ 或制表符/回车开头的单元格加前缀单引号
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  function toCsv(headers, rows) {
    return '\ufeff' + [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  }
  function sendCsv(res, filename, headers, rows) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.send(toCsv(headers, rows));
  }

  r.get('/export/csv', wrap((req, res) => {
    const type = String(req.query.type || 'attendance');
    const { start, end, employee_id, status, q, category } = req.query;
    const today = todayStr();
    if (type === 'attendance') {
      let sql = `SELECT a.*, e.name AS employee_name FROM attendance a JOIN employees e ON e.id = a.employee_id WHERE 1=1`;
      const p = [];
      if (start) { sql += ' AND a.date >= ?'; p.push(start); }
      if (end) { sql += ' AND a.date <= ?'; p.push(end); }
      if (employee_id) { sql += ' AND a.employee_id = ?'; p.push(Number(employee_id)); }
      if (status) { sql += ' AND a.status = ?'; p.push(status); }
      sql += ' ORDER BY a.date DESC, e.id';
      const rows = all(sql, p).map((x) => [x.date, x.employee_name, x.status, x.note]);
      return sendCsv(res, `考勤记录_${start || '全部'}_${end || '全部'}.csv`, ['日期', '员工', '状态', '备注'], rows);
    }
    if (type === 'leaves') {
      let sql = `SELECT l.*, e.name AS employee_name FROM leave_records l JOIN employees e ON e.id = l.employee_id WHERE 1=1`;
      const p = [];
      if (employee_id) { sql += ' AND l.employee_id = ?'; p.push(Number(employee_id)); }
      if (status) { sql += ' AND l.type = ?'; p.push(status); }
      if (start) { sql += ' AND l.end_date >= ?'; p.push(start); }
      if (end) { sql += ' AND l.start_date <= ?'; p.push(end); }
      if (q) { sql += ' AND (e.name LIKE ? OR l.note LIKE ?)'; p.push(`%${q}%`, `%${q}%`); }
      sql += ' ORDER BY l.start_date DESC, l.id DESC';
      const rows = all(sql, p).map((x) => [x.employee_name, x.type, x.start_date, x.end_date, x.days, x.note]);
      return sendCsv(res, `休班记录_${today}.csv`, ['员工', '类型', '开始日期', '结束日期', '天数', '备注'], rows);
    }
    if (type === 'complaints') {
      let sql = `${COMPLAINT_SELECT} WHERE 1=1`;
      const p = [];
      if (start) { sql += ' AND c.happened_at >= ?'; p.push(start); }
      if (end) { sql += ' AND c.happened_at <= ?'; p.push(end); }
      if (employee_id) { sql += ' AND c.employee_id = ?'; p.push(Number(employee_id)); }
      if (q) {
        sql += ' AND (c.content LIKE ? OR c.note LIKE ? OR c.customer_name LIKE ? OR IFNULL(e.name, \'\') LIKE ?)';
        p.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
      }
      sql += ' ORDER BY c.happened_at DESC, c.id DESC';
      const rows = all(sql, p).map((x) => [x.customer_name, x.employee_name || '', x.happened_at, x.content, x.note]);
      return sendCsv(
        res,
        `客户投诉记录_${today}.csv`,
        ['投诉客户', '被投诉员工', '投诉日期', '事由', '备注'],
        rows
      );
    }
    return bad(res, '不支持的导出类型');
  }));

  r.get('/backup', wrap((req, res) => {
    res.json({
      app: 'team-ledger',
      version: 1,
      exported_at: localNow(),
      employees: all('SELECT * FROM employees ORDER BY id'),
      attendance: all('SELECT * FROM attendance ORDER BY id'),
      leave_records: all('SELECT * FROM leave_records ORDER BY id'),
      complaints: all('SELECT * FROM complaints ORDER BY id'),
    });
  }));

  // 仅员工资料备份：敏感字段为密文，需同一套账号密码体系才能恢复明文
  r.get('/backup/employees', wrap((req, res) => {
    recordAudit({ event: 'employee_backup_export' });
    res.json({
      app: 'team-ledger',
      kind: 'employees',
      version: 1,
      exported_at: localNow(),
      employees: all('SELECT * FROM employees ORDER BY id'),
    });
  }));

  // 仅恢复员工资料：按 id 合并覆盖，不删除员工，也不改动考勤/休班/投诉
  r.post('/restore/employees', wrap((req, res) => {
    const data = (req.body && req.body.data) || req.body;
    if (!data || !Array.isArray(data.employees)) return bad(res, '员工资料备份格式不正确');
    const ts = localNow();
    const result = tx(() => {
      const upsert = db.prepare(
        `INSERT INTO employees(id, name, note, active, created_at, phone_enc, address_enc, id_number_enc, emergency_phone_enc, hire_date, leave_date, employee_no)
         VALUES(@id,@name,@note,@active,@created_at,@phone_enc,@address_enc,@id_number_enc,@emergency_phone_enc,@hire_date,@leave_date,@employee_no)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, note=excluded.note, active=excluded.active,
           phone_enc=excluded.phone_enc, address_enc=excluded.address_enc, id_number_enc=excluded.id_number_enc,
           emergency_phone_enc=excluded.emergency_phone_enc, hire_date=excluded.hire_date, leave_date=excluded.leave_date, employee_no=excluded.employee_no`
      );
      let added = 0;
      let updated = 0;
      for (const e of data.employees) {
        if (!e || typeof e !== 'object') continue;
        const id = Number(e.id);
        if (!Number.isInteger(id) || id <= 0) throw badRequest('员工资料包含无效的 id');
        const exists = get('SELECT 1 AS x FROM employees WHERE id = ?', [id]);
        upsert.run({
          id,
          name: String(e.name || '').trim() || `员工${id}`,
          note: String(e.note || ''),
          active: e.active === undefined || e.active === null || e.active === '' ? 1 : (Number(e.active) ? 1 : 0),
          created_at: e.created_at || ts,
          phone_enc: String(e.phone_enc || ''),
          address_enc: String(e.address_enc || ''),
          id_number_enc: String(e.id_number_enc || ''),
          emergency_phone_enc: String(e.emergency_phone_enc || ''),
          hire_date: String(e.hire_date || ''),
          leave_date: String(e.leave_date || ''),
          employee_no: String(e.employee_no || ''),
        });
        if (exists) updated++; else added++;
      }
      return { added, updated, total: Number(get('SELECT COUNT(*) AS c FROM employees').c) };
    });
    recordAudit({ event: 'employee_restore', detail: `新增${result.added} 更新${result.updated}` });
    backup.scheduleBackup();
    res.json({ ok: true, ...result });
  }));

  r.post('/restore', wrap((req, res) => {
    const data = (req.body && req.body.data) || req.body;
    if (!data || !Array.isArray(data.employees) || !Array.isArray(data.attendance)) {
      return bad(res, '备份文件格式不正确');
    }
    const ts = localNow();
    tx(() => {
      db.exec('DELETE FROM attendance; DELETE FROM leave_records; DELETE FROM complaints; DELETE FROM employees;');
      const insEmp = db.prepare('INSERT INTO employees(id, name, note, active, created_at) VALUES(?,?,?,?,?)');
      for (const e of data.employees) {
        insEmp.run(Number(e.id), String(e.name || ''), String(e.note || ''), e.active ? 1 : 0, e.created_at || ts);
      }
      const insAtt = db.prepare('INSERT INTO attendance(id, employee_id, date, status, note, created_at, updated_at, leave_id) VALUES(?,?,?,?,?,?,?,?)');
      for (const a of data.attendance) {
        insAtt.run(Number(a.id), Number(a.employee_id), String(a.date), String(a.status), String(a.note || ''), a.created_at || ts, a.updated_at || ts, a.leave_id === undefined || a.leave_id === null ? null : Number(a.leave_id));
      }
      const insLeave = db.prepare('INSERT INTO leave_records(id, employee_id, start_date, end_date, days, type, note, created_at) VALUES(?,?,?,?,?,?,?,?)');
      for (const l of data.leave_records || []) {
        insLeave.run(Number(l.id), Number(l.employee_id), String(l.start_date), String(l.end_date), Number(l.days), String(l.type), String(l.note || ''), l.created_at || ts);
      }
      const insComplaint = db.prepare(
        'INSERT INTO complaints(id, customer_name, employee_id, happened_at, content, note, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)'
      );
      for (const c of data.complaints || []) {
        insComplaint.run(
          Number(c.id),
          String(c.customer_name || c.target || ''),
          c.employee_id === undefined || c.employee_id === null || c.employee_id === '' ? null : Number(c.employee_id),
          String(c.happened_at || todayStr()),
          String(c.content || c.title || ''),
          String(c.note !== undefined ? c.note : c.handle_note || ''),
          c.created_at || ts,
          c.updated_at || ts
        );
      }
    });
    const counts = {
      employees: all('SELECT id FROM employees').length,
      attendance: all('SELECT id FROM attendance').length,
      leaves: all('SELECT id FROM leave_records').length,
      complaints: all('SELECT id FROM complaints').length,
    };
    backup.scheduleBackup();
    res.json({ ok: true, counts });
  }));

  r.post('/seed/reset', wrap((req, res) => {
    seed(db, { reset: true });
    backup.scheduleBackup();
    res.json({ ok: true });
  }));

  r.get('/meta', wrap((req, res) => {
    const counts = {
      employees: Number(get('SELECT COUNT(*) AS c FROM employees').c),
      attendance: Number(get('SELECT COUNT(*) AS c FROM attendance').c),
      leaves: Number(get('SELECT COUNT(*) AS c FROM leave_records').c),
      complaints: Number(get('SELECT COUNT(*) AS c FROM complaints').c),
    };
    res.json({ db_path: DB_PATH, counts, today: todayStr() });
  }));

  return r;
}
