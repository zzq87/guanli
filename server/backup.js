// 自动备份与回滚：把全库数据读成 JSON，用主密钥 AES-256-GCM 加密后落盘
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db.js';
import { encryptField, decryptField, getKey } from './security.js';
import { localNow } from './dates.js';

const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const SETTINGS_PATH = path.join(DATA_DIR, 'backup-settings.json');
const NAME_RE = /^backup-\d{8}-\d{6}\.enc$/;
const DEFAULT_SETTINGS = { auto_backup: true, retention: 10 };

function clampRetention(n) {
  const v = Number(n);
  if (!Number.isInteger(v)) return DEFAULT_SETTINGS.retention;
  return Math.min(50, Math.max(1, v));
}

function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
    return {
      auto_backup: raw.auto_backup !== false,
      retention: clampRetention(raw.retention),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function createBackupService(db) {
  let settings = loadSettings();
  let timer = null;
  const all = (sql, p = []) => db.prepare(sql).all(...p);

  function dump() {
    return {
      app: 'team-ledger',
      version: 1,
      exported_at: localNow(),
      employees: all('SELECT * FROM employees ORDER BY id'),
      attendance: all('SELECT * FROM attendance ORDER BY id'),
      leave_records: all('SELECT * FROM leave_records ORDER BY id'),
      complaints: all('SELECT * FROM complaints ORDER BY id'),
    };
  }

  function rotate() {
    const names = fs.readdirSync(BACKUP_DIR).filter((n) => NAME_RE.test(n)).sort();
    const extra = names.length - settings.retention;
    for (let i = 0; i < extra; i++) fs.unlinkSync(path.join(BACKUP_DIR, names[i]));
  }

  function backupNow() {
    getKey(); // 确保已解锁（middleware 已校验，这里显式依赖主密钥）
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    let sec = d.getSeconds();
    let name;
    while (true) {
      const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(sec)}`;
      name = `backup-${stamp}.enc`;
      if (!fs.existsSync(path.join(BACKUP_DIR, name))) break;
      sec = (sec + 1) % 60;
    }
    fs.writeFileSync(path.join(BACKUP_DIR, name), encryptField(JSON.stringify(dump())), { mode: 0o600 });
    rotate();
    return name;
  }

  function scheduleBackup() {
    if (!settings.auto_backup) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      try { backupNow(); } catch (e) { console.error('[backup] 自动备份失败:', e.message); }
    }, 5000);
    if (timer.unref) timer.unref();
  }

  function list() {
    const arr = [];
    if (fs.existsSync(BACKUP_DIR)) {
      for (const n of fs.readdirSync(BACKUP_DIR).filter((x) => NAME_RE.test(x)).sort().reverse()) {
        const st = fs.statSync(path.join(BACKUP_DIR, n));
        const m = n.match(/^backup-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.enc$/);
        const created_at = m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}` : st.mtime.toISOString();
        arr.push({ name: n, created_at, size: st.size });
      }
    }
    return { list: arr, settings: { ...settings } };
  }

  function updateSettings(input) {
    const next = {
      auto_backup: input.auto_backup === undefined ? settings.auto_backup : !!input.auto_backup,
      retention: input.retention === undefined ? settings.retention : clampRetention(input.retention),
    };
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(next, null, 2));
    settings = next;
    rotate();
    return { ...settings };
  }

  function restore(name) {
    if (!NAME_RE.test(name)) throw Object.assign(new Error('备份文件名不合法'), { status: 400 });
    const file = path.join(BACKUP_DIR, name);
    if (!fs.existsSync(file)) throw Object.assign(new Error('备份文件不存在'), { status: 404 });

    const data = JSON.parse(decryptField(fs.readFileSync(file, 'utf8')));
    if (!data || !Array.isArray(data.employees) || !Array.isArray(data.attendance)
      || !Array.isArray(data.leave_records) || !Array.isArray(data.complaints)) {
      throw Object.assign(new Error('备份文件内容结构不正确'), { status: 400 });
    }

    // 回滚前先把当前库另存一份备份
    backupNow();

    const ts = localNow();
    db.exec('BEGIN');
    try {
      db.exec('DELETE FROM attendance; DELETE FROM leave_records; DELETE FROM complaints; DELETE FROM employees;');

      const insEmp = db.prepare(
        `INSERT INTO employees(id, name, note, active, created_at, phone_enc, address_enc, id_number_enc, emergency_phone_enc, hire_date, leave_date, employee_no)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
      );
      for (const e of data.employees) {
        insEmp.run(
          Number(e.id), String(e.name || ''), String(e.note || ''), e.active ? 1 : 0, e.created_at || ts,
          String(e.phone_enc || ''), String(e.address_enc || ''), String(e.id_number_enc || ''), String(e.emergency_phone_enc || ''),
          String(e.hire_date || ''), String(e.leave_date || ''), String(e.employee_no || '')
        );
      }

      const insAtt = db.prepare('INSERT INTO attendance(id, employee_id, date, status, note, created_at, updated_at, leave_id) VALUES(?,?,?,?,?,?,?,?)');
      for (const a of data.attendance) {
        insAtt.run(
          Number(a.id), Number(a.employee_id), String(a.date), String(a.status), String(a.note || ''),
          a.created_at || ts, a.updated_at || ts, a.leave_id == null ? null : Number(a.leave_id)
        );
      }

      const insLeave = db.prepare('INSERT INTO leave_records(id, employee_id, start_date, end_date, days, type, note, created_at) VALUES(?,?,?,?,?,?,?,?)');
      for (const l of data.leave_records) {
        insLeave.run(
          Number(l.id), Number(l.employee_id), String(l.start_date), String(l.end_date), Number(l.days),
          String(l.type), String(l.note || ''), l.created_at || ts
        );
      }

      const insComplaint = db.prepare('INSERT INTO complaints(id, customer_name, employee_id, happened_at, content, note, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)');
      for (const c of data.complaints) {
        insComplaint.run(
          Number(c.id), String(c.customer_name || ''), c.employee_id == null ? null : Number(c.employee_id),
          String(c.happened_at || ts), String(c.content || ''), String(c.note || ''), c.created_at || ts, c.updated_at || ts
        );
      }
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw e;
    }

    const counts = {
      employees: all('SELECT id FROM employees').length,
      attendance: all('SELECT id FROM attendance').length,
      leaves: all('SELECT id FROM leave_records').length,
      complaints: all('SELECT id FROM complaints').length,
    };
    return { ok: true, counts };
  }

  function registerRoutes(r, wrap) {
    r.get('/backups', wrap((req, res) => res.json(list())));
    r.post('/backups/settings', wrap((req, res) => res.json(updateSettings(req.body || {}))));
    r.post('/backups', wrap((req, res) => res.json({ ok: true, name: backupNow() })));
    r.post('/backups/:name/restore', wrap((req, res) => res.json(restore(req.params.name))));
  }

  return { backupNow, scheduleBackup, list, updateSettings, restore, registerRoutes };
}
