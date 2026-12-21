import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, initSchema, DB_PATH } from './db.js';
import { seedIfEmpty } from './seed.js';
import { createApi } from './api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';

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
  res.status(500).json({ error: err.message || '服务器内部错误' });
});

app.listen(PORT, HOST, () => {
  console.log(`[team-ledger] 服务已启动: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`[team-ledger] 数据文件: ${DB_PATH}`);
  if (!fs.existsSync(dist)) {
    console.log('[team-ledger] 未找到 web/dist，请先执行 npm run build（或使用 npm run dev:web 开发模式）');
  }
});
