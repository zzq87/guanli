// 本地敏感数据保护：密码派生、字段加密、会话、恢复码、脱敏
// 设计要点：密钥不落盘，仅驻留内存；锁定后清零；所有敏感字段服务端脱敏
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, DB_PATH } from './db.js';

const AUTH_PATH = path.join(DATA_DIR, 'auth.json');
const AUDIT_PATH = path.join(DATA_DIR, 'audit.log');
const MAX_AUDIT = 200;
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const IDLE_MS = 30 * 60 * 1000;

// v1.<base64 nonce12>.<base64(ciphertext||tag16)>
const ENC_PREFIX = 'v1.';

const state = {
  auth: null,
  masterKey: null,
  sessions: new Map(), // token -> { lastSeen }
};
let failedAttempts = 0;

const b64 = (buf) => buf.toString('base64');
const unb64 = (s) => Buffer.from(s, 'base64');

function scryptSync(password, salt, keylen) {
  return crypto.scryptSync(String(password), salt, keylen, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024 });
}

function safeEqual(a, b) {
  const x = Buffer.isBuffer(a) ? a : Buffer.from(String(a));
  const y = Buffer.isBuffer(b) ? b : Buffer.from(String(b));
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

// 同步阻塞式延迟（本地单用户工具）：无可用 Atomics 时退化为忙等
function sleepSync(ms) {
  try {
    const sab = new SharedArrayBuffer(4);
    Atomics.wait(new Int32Array(sab), 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) { /* busy wait */ }
  }
}

function encryptWith(key, plaintext) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  const enc = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${b64(nonce)}.${b64(Buffer.concat([enc, tag]))}`;
}

function decryptWith(key, payload) {
  if (typeof payload !== 'string' || !payload.startsWith(ENC_PREFIX)) throw new Error('加密数据格式不正确');
  const parts = payload.slice(ENC_PREFIX.length).split('.');
  if (parts.length !== 2) throw new Error('加密数据格式不正确');
  const nonce = unb64(parts[0]);
  const raw = unb64(parts[1]);
  if (nonce.length !== 12 || raw.length < 16) throw new Error('加密数据已损坏');
  const enc = raw.subarray(0, raw.length - 16);
  const tag = raw.subarray(raw.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]);
}

export function hasPassword() {
  return fs.existsSync(AUTH_PATH);
}

export function isUnlocked() {
  return !!state.masterKey;
}

export function loadAuth() {
  if (!fs.existsSync(AUTH_PATH)) return null;
  try {
    state.auth = JSON.parse(fs.readFileSync(AUTH_PATH, 'utf8'));
    // 从「仅密码」旧版平滑迁移：补一个默认账号名，不改动密钥与用户名无关的数据。
    if (!state.auth.username) {
      state.auth.username = 'admin';
      fs.writeFileSync(AUTH_PATH, JSON.stringify(state.auth, null, 2), { mode: 0o600 });
    }
    return state.auth;
  } catch {
    return null;
  }
}

export function getUsername() {
  return state.auth && state.auth.username ? state.auth.username : '';
}

function normalizeUsername(raw) {
  const u = String(raw == null ? '' : raw).trim();
  if (!u) throw new Error('账号不能为空');
  if (u.length > 32) throw new Error('账号最多 32 个字符');
  if (/[\r\n\t]/.test(u)) throw new Error('账号不能包含换行或制表符');
  return u;
}

/** 首次设置账号密码：生成主密钥并用密码封装。无恢复码——忘记密码意味着数据不可恢复 */
export function setupAccount(username, password) {
  if (hasPassword()) throw new Error('账号已设置，请勿重复初始化');
  const u = normalizeUsername(username);
  if (String(password).length < 8) throw new Error('密码至少 8 位');
  fs.mkdirSync(DATA_DIR, { recursive: true });

  const masterKey = crypto.randomBytes(32);
  const pwSalt = crypto.randomBytes(16);
  const pwMat = scryptSync(password, pwSalt, 64);

  const auth = {
    version: 1,
    username: u,
    created_at: new Date().toISOString(),
    pw_salt: b64(pwSalt),
    pw_verifier: b64(pwMat.subarray(0, 32)),
    sealed_master_pw: encryptWith(pwMat.subarray(32, 64), masterKey),
  };
  fs.writeFileSync(AUTH_PATH, JSON.stringify(auth, null, 2), { mode: 0o600 });
  state.auth = auth;
  state.masterKey = masterKey;
  return { ok: true };
}

/** 用账号密码解锁：账号与密码同时校验，解封主密钥 */
export function unlockWithAccount(username, password) {
  loadAuth();
  if (!state.auth) throw new Error('尚未设置账号');
  const u = String(username == null ? '' : username).trim();
  const derived = scryptSync(password, unb64(state.auth.pw_salt), 64);
  const verifier = derived.subarray(0, 32);
  if (u !== state.auth.username || !safeEqual(verifier, unb64(state.auth.pw_verifier))) {
    failedAttempts++;
    derived.fill(0);
    recordAudit({ event: 'unlock_failed', detail: '账号或密码错误' });
    sleepSync(Math.min(failedAttempts * 500, 5000));
    throw new Error('账号或密码错误');
  }
  try {
    state.masterKey = decryptWith(derived.subarray(32, 64), state.auth.sealed_master_pw);
  } catch {
    derived.fill(0);
    throw new Error('解锁失败：密钥解封异常');
  }
  derived.fill(0);
  failedAttempts = 0;
  recordAudit({ event: 'unlock', detail: '账号密码解锁成功' });
  return { ok: true };
}

/** 修改账号名：需验证当前密码；密码不变，主密钥封装无需重做 */
export function changeUsername(username, password) {
  loadAuth();
  if (!state.auth) throw new Error('尚未设置账号');
  const derived = scryptSync(password, unb64(state.auth.pw_salt), 64);
  const ok = safeEqual(derived.subarray(0, 32), unb64(state.auth.pw_verifier));
  derived.fill(0);
  if (!ok) {
    recordAudit({ event: 'username_change_failed', detail: '密码错误' });
    throw new Error('当前密码错误');
  }
  state.auth.username = normalizeUsername(username);
  fs.writeFileSync(AUTH_PATH, JSON.stringify(state.auth, null, 2), { mode: 0o600 });
  recordAudit({ event: 'username_change', detail: '账号名已修改' });
  return { ok: true };
}

/** 仅供本机 CLI 在显式确认后调用：清除密码配置。不在 Web/API 暴露 */
export function resetPasswordConfig(db) {
  lock();
  // 1) 先把当前库另存到 data/ 下（被 .gitignore 覆盖）。副本中的敏感字段仍是旧密码派生的密文，
  //    只有用户后来想起旧密码才有意义，不是可直接恢复的明文备份。
  const ts = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  if (db) {
    try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* ignore */ }
  }
  if (fs.existsSync(DB_PATH)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.copyFileSync(DB_PATH, path.join(DATA_DIR, `app.db.bak-${ts}`));
  }
  // 2) 真正清空全部业务表，并 VACUUM 尽量擦除页内残留
  if (db) {
    try {
      db.exec('DELETE FROM attendance; DELETE FROM leave_records; DELETE FROM complaints; DELETE FROM employees;');
      db.exec("DELETE FROM sqlite_sequence WHERE name IN ('employees','attendance','leave_records','complaints');");
    } catch { /* ignore：表可能尚未创建 */ }
    try { db.exec('VACUUM'); } catch { /* ignore */ }
  }
  // 3) 删密码配置；4) masterKey 已在 lock() 中 fill(0)
  if (fs.existsSync(AUTH_PATH)) fs.unlinkSync(AUTH_PATH);
  state.auth = null;
  recordAudit({ event: 'reset_all', detail: 'CLI：清空数据并重新设置密码' });
  return { ok: true };
}

export function lock() {
  if (state.masterKey) state.masterKey.fill(0);
  state.masterKey = null;
  state.sessions.clear();
}

export function requireUnlocked() {
  if (!state.masterKey) throw Object.assign(new Error('请先解锁'), { status: 401 });
}

export function getKey() {
  requireUnlocked();
  return state.masterKey;
}

export function encryptField(value) {
  if (value === null || value === undefined || value === '') return '';
  return encryptWith(state.masterKey, Buffer.from(String(value), 'utf8'));
}

export function decryptField(payload) {
  if (!payload) return '';
  return decryptWith(state.masterKey, payload).toString('utf8');
}

export function createSession() {
  const token = crypto.randomBytes(32).toString('hex');
  state.sessions.set(token, { lastSeen: Date.now() });
  return token;
}

export function verifySession(token) {
  if (!token || !state.masterKey) return false;
  const s = state.sessions.get(token);
  if (!s) return false;
  if (Date.now() - s.lastSeen > IDLE_MS) {
    state.sessions.delete(token);
    return false;
  }
  s.lastSeen = Date.now();
  return true;
}

export function destroySession(token) {
  if (token) state.sessions.delete(token);
}

export function recordAudit(entry) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // 只记时间/事件/员工id/字段名，绝不写明文值
    const line = JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n';
    fs.appendFileSync(AUDIT_PATH, line, { mode: 0o600 });
  } catch (e) {
    console.error('[security] 审计写入失败:', e.message);
  }
}

export function getAudit() {
  try {
    const lines = fs.readFileSync(AUDIT_PATH, 'utf8').split('\n').filter(Boolean);
    return lines.slice(-MAX_AUDIT).reverse().map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

/** 服务端脱敏，绝不把明文交给前端 */
export function maskField(field, value) {
  const s = String(value || '');
  if (!s) return '';
  if (field === 'phone') return s.length >= 7 ? `${s.slice(0, 3)}****${s.slice(-4)}` : '****';
  if (field === 'id_number') return s.length >= 8 ? `${s.slice(0, 3)}***********${s.slice(-4)}` : '****';
  if (field === 'address') return s.length <= 2 ? '****' : `${s.slice(0, 6)}****`; // 只到区/街道级，不暴露门牌号
  if (field === 'emergency_phone') return s.length >= 7 ? `${s.slice(0, 3)}****${s.slice(-4)}` : '****';
  return s;
}
