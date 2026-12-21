import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, '..', 'data');
export const DB_PATH = path.join(DATA_DIR, 'app.db');

export const ATTENDANCE_STATUSES = ['出勤', '迟到', '请假', '休班'];
export const LEAVE_TYPES = ['休班', '事假', '病假', '年假', '其他'];

export function openDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  return db;
}

export function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      phone_enc TEXT NOT NULL DEFAULT '',
      address_enc TEXT NOT NULL DEFAULT '',
      id_number_enc TEXT NOT NULL DEFAULT '',
      emergency_phone_enc TEXT NOT NULL DEFAULT '',
      hire_date TEXT NOT NULL DEFAULT '',
      leave_date TEXT NOT NULL DEFAULT '',
      employee_no TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      leave_id INTEGER,
      UNIQUE(employee_id, date)
    );
    CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(date);
    CREATE INDEX IF NOT EXISTS idx_attendance_emp ON attendance(employee_id);

    CREATE TABLE IF NOT EXISTS leave_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      days REAL NOT NULL,
      type TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_leave_emp ON leave_records(employee_id);

    -- 投诉 = 客户投诉员工的记录（只保留：投诉客户、被投诉员工、日期、事由、备注）
    CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_name TEXT NOT NULL DEFAULT '',
      employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
      happened_at TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_complaint_emp ON complaints(employee_id);
    CREATE INDEX IF NOT EXISTS idx_complaint_date ON complaints(happened_at);
  `);

  // 兼容旧库：移除已取消的分组字段
  const empCols = db.prepare('PRAGMA table_info(employees)').all();
  if (empCols.some((c) => c.name === 'group_label')) {
    db.exec('ALTER TABLE employees DROP COLUMN group_label');
  }

  // 兼容旧库：补齐员工资料字段（敏感字段存密文，日期/工号明文）
  const empColNames = new Set(db.prepare('PRAGMA table_info(employees)').all().map((c) => c.name));
  const newEmpCols = [
    ['phone_enc', "TEXT NOT NULL DEFAULT ''"],
    ['address_enc', "TEXT NOT NULL DEFAULT ''"],
    ['id_number_enc', "TEXT NOT NULL DEFAULT ''"],
    ['emergency_phone_enc', "TEXT NOT NULL DEFAULT ''"],
    ['hire_date', "TEXT NOT NULL DEFAULT ''"],
    ['leave_date', "TEXT NOT NULL DEFAULT ''"],
    ['employee_no', "TEXT NOT NULL DEFAULT ''"],
  ];
  for (const [col, def] of newEmpCols) {
    if (!empColNames.has(col)) db.exec(`ALTER TABLE employees ADD COLUMN ${col} ${def}`);
  }

  // 兼容旧库：补 leave_id 列（记录该条考勤由哪条休班记录自动标记）
  const attCols = db.prepare('PRAGMA table_info(attendance)').all();
  if (!attCols.some((c) => c.name === 'leave_id')) {
    db.exec('ALTER TABLE attendance ADD COLUMN leave_id INTEGER');
  }

  // 兼容旧库：把旧版投诉表（带 title/category/severity/handle_status 等）迁移为精简结构
  const compCols = db.prepare('PRAGMA table_info(complaints)').all();
  const compColNames = new Set(compCols.map((c) => c.name));
  if (compColNames.has('title')) {
    db.exec('BEGIN');
    try {
      db.exec(`
        CREATE TABLE complaints_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          customer_name TEXT NOT NULL DEFAULT '',
          employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
          happened_at TEXT NOT NULL,
          content TEXT NOT NULL DEFAULT '',
          note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO complaints_new (id, customer_name, employee_id, happened_at, content, note, created_at, updated_at)
        SELECT id,
               COALESCE(customer_name, ''),
               employee_id,
               happened_at,
               CASE
                 WHEN TRIM(COALESCE(title, '')) = '' THEN COALESCE(content, '')
                 WHEN TRIM(COALESCE(content, '')) = '' THEN title
                 ELSE title || '：' || content
               END,
               COALESCE(handle_note, ''),
               created_at,
               updated_at
        FROM complaints;
        DROP TABLE complaints;
        ALTER TABLE complaints_new RENAME TO complaints;
        CREATE INDEX IF NOT EXISTS idx_complaint_emp ON complaints(employee_id);
        CREATE INDEX IF NOT EXISTS idx_complaint_date ON complaints(happened_at);
      `);
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw e;
    }
  }
}
