import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { openDb, initSchema, DB_PATH } from './db.js';
import { seedIfEmpty } from './seed.js';
import { createApi } from './api.js';
import { loadAuth, resetPasswordConfig, hasPassword } from './security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';

/* ================= CLI：清空数据并重新设置密码 ================= */
if (process.argv.includes('--reset-password')) {
  // 禁止管道喂输入：必须由本机交互式终端输入，且不接受 --yes / 预置确认值
  if (!process.stdin.isTTY) {
    console.error('[reset] 拒绝执行：必须在交互式终端运行（禁止管道喂输入或 --yes 等预置确认）。');
    process.exit(1);
  }
  console.log([
    '',
    '============================================================',
    ' 警告：此操作会清空全部数据且不可恢复',
    ' 当前数据库会先另存为 data/app.db.bak-时间戳；该副本用旧密码',
    ' 加密，只有你后来想起旧密码才有意义，不是可直接恢复的明文备份。',
    ' 随后 employees / attendance / leave_records / complaints 全部清空，',
    ' 密码配置被删除，必须重新启动并重新设置密码。',
    '============================================================',
    '',
  ].join('\n'));

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.question('请输入 RESET 确认（区分大小写）：', (answer) => {
    rl.close();
    if (String(answer).trim() !== 'RESET') {
      console.log('[reset] 输入不匹配，已取消。');
      process.exit(0);
    }
    let db;
    try {
      db = openDb();
      initSchema(db);
      resetPasswordConfig(db);
      console.log('[reset] 归档库已另存到 data/app.db.bak-时间戳（旧密码加密）。');
      console.log('[reset] 全部数据已清空，请重新启动并设置新密码。');
    } catch (e) {
      console.error('[reset] 失败:', e.message);
      process.exit(1);
    } finally {
      try { if (db) db.close(); } catch { /* ignore */ }
    }
    process.exit(0);
  });
} else {
  /* ================= 正常启动服务 ================= */
  loadAuth();

  const db = openDb();
  initSchema(db);
  seedIfEmpty(db);

  const app = express();
  app.use(express.json({ limit: '30mb' }));
  app.use('/api', createApi(db));

  // 生产：静态托管前端构建产物 web/dist
  const dist = path.join(__dirname, '..', 'web', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api')) {
        return res.sendFile(path.join(dist, 'index.html'));
      }
      next();
    });
  }

  // 404 / 错误处理
  app.use('/api', (req, res) => res.status(404).json({ error: '接口不存在' }));
  app.use((err, req, res, next) => {
    if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
      return res.status(400).json({ error: '请求体 JSON 格式错误' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: '请求体过大' });
    }
    console.error('[server]', err);
    res.status(500).json({ error: '服务器内部错误' });
  });

  app.listen(PORT, HOST, () => {
    console.log(`[team-ledger] 服务已启动: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
    console.log(`[team-ledger] 数据文件: ${DB_PATH}`);
    if (!hasPassword()) {
      console.log('[team-ledger] 尚未设置账号：所有 API 需先通过 /api/auth/setup 设置账号密码并解锁。');
    }
    if (!fs.existsSync(dist)) {
      console.log('[team-ledger] 未找到 web/dist，请先执行 npm run build（或使用 npm run dev:web 开发模式）');
    }
  });
}
