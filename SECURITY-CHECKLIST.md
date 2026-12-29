# team-ledger 安全操作清单

> 适用范围：本机 Windows（`D:\aiwork\guanli`）、Ubuntu 设备、GitHub 公开仓库 `git@github.com:zzq87/guanli.git`。
> 核心红线：**任何形式的业务数据，任何时候都不得进入 git 提交或推送到远程仓库。**

---

## 一、红线：这些文件绝不入库

| 类别 | 路径 / 匹配 | 说明 |
|---|---|---|
| 业务数据库 | `data/app.db`、`data/app.db-wal`、`data/app.db-shm`、`*.db-*`、`*.db-journal` | 含员工姓名、考勤、休班、投诉内容 |
| 账号与密钥配置 | `data/auth.json`、`.env`、`.env.*`、`*.pem`、`*.key` | 密码哈希与封装密钥，泄露等于加密失效 |
| 加密备份 | `data/backups/*.enc`、`*.enc`、`backup-*.json`、`*-backup*.json` | 含全量业务数据 |
| 审计与日志 | `data/audit.log`、`*.log` | 记录解锁与查看明文事件 |
| 依赖与构建产物 | `node_modules/`、`web/dist/` | 非数据，但不需要入库 |

以上已由 `.gitignore` 排除。**不得因为"多设备同步方便"而把 `data/` 从 `.gitignore` 移除或 `git add -f`。**

---

## 二、每次提交 / 推送前自检（逐项打勾）

- [ ] 运行 `git status --short`，确认没有 `data/`、`*.db*`、`*.enc`、`*.log`、`auth.json` 出现在暂存区
- [ ] 运行 `git diff --cached --name-only` 逐条看文件名，确认全是代码 / 文档 / 脚本
- [ ] 运行 `git ls-files | grep -E '(^data/|\.db($|-)|\.enc$|\.log$|auth\.json)'`，输出应为空
- [ ] 不运行 `git add -f` 去强加被忽略的文件；不运行 `git add .` 盲目全加（用 `git add <具体文件>`）
- [ ] 不跳过钩子（`--no-verify` 禁用）
- [ ] 提交后如推送，确认 `git show --stat HEAD` 的文件清单无敏感项

---

## 三、技术闸门（已实装）

1. `.gitignore`：排除 `data/`、`*.db`、`*.db-*`、`*.db-journal`、`*.sqlite*`、`*.enc`、`*.log`、`backup-*.json`、`*-backup*.json`、`.env*`、`*.pem`、`*.key`。
2. `scripts/check-no-data.sh`：
   - `pre-commit` 钩子：扫描暂存区，命中敏感文件即中止提交；
   - `pre-push` 钩子：扫描待推送的全部提交，即使绕过 commit 检查也会拦在推送前。
3. `scripts/install-hooks.sh`：新设备一键安装上述两个钩子。

**新设备（含 Ubuntu）启用步骤：**

```bash
git pull
sh scripts/install-hooks.sh
npm run build
HOST=0.0.0.0 PORT=3000 npm start
```

---

## 四、多设备同步数据的正确做法

**允许：**
- 停掉服务后，手工复制整个 `data/` 目录（`app.db`、`app.db-wal`、`app.db-shm`、`auth.json`、`audit.log`、`backups/`）到目标设备对应目录；
- 用应用内「系统设置 → 全量 JSON 备份/恢复」或加密备份回滚；
- 解密敏感字段必须使用**同一账号密码**（密钥由密码派生，不落盘）。

**禁止：**
- 把 `data/` 提交进 git 或用网盘公开链接分享；
- 两台设备同时运行服务并指向同一份 `data/`（SQLite 跨主机并发写会锁冲突或损坏）；
- 把服务端口通过路由器端口转发 / DMZ 暴露到公网；
- 用 `kill -9` 强杀服务（应普通 `kill`，让 SQLite 正常关闭）。

**推荐拓扑**：只保留一台设备常开跑服务，其余设备（Windows、手机、Ubuntu）用浏览器访问 `http://<服务器局域网IP>:3000`。

---

## 五、回滚到 1.0 稳定版

- 代码标签：`v1.0-stable` → 提交 `6e54bbd`（已推送 origin）
- 完整快照（含业务数据）：`D:\guanli-v1.0-stable-20261229`（141 MB，附 `SNAPSHOT_INFO.txt`）

| 场景 | 操作 |
|---|---|
| 只回退代码 | `git checkout v1.0-stable` 或 `git reset --hard v1.0-stable` |
| 代码 + 数据整体回滚 | 停服务 → 复制快照目录回 `D:\aiwork\guanli` → 启动 |
| 只回退数据 | 停服务 → 用快照 `data/` 覆盖当前 `data/`（需同一账号密码） |

大幅改动 / 重构前，建议先基于 `v1.0-stable` 开新分支（如 `refactor/v2`），保持 main 与稳定标签干净。

---

## 六、万一误提交 / 误推送了业务数据（应急）

仓库是**公开的**，一旦推送即视为泄露，不能只靠后续删除掩盖：

1. **立刻改密码 / 轮换密钥**：在可用副本上修改账号密码，使旧密钥失效；
2. **清理远端历史**：删除误推的分支或 tag，并强制推送修正后的历史（如 `git push --force-with-lease origin main`）；
3. **联系 GitHub Support 清除缓存与 fork 中的残留**（公开仓库可能被抓取或 fork）；
4. **评估通知**：姓名、投诉内容以明文存储，按个人信息泄露评估是否需要告知相关人员；
5. **事后复盘**：确认是哪一步绕过闸门（`git add -f`？`--no-verify`？手工改了 `.gitignore`？），补上对应约束。

---

## 七、日常使用安全

- 电脑设锁屏密码；系统空闲 30 分钟会自动锁定台账，离开时手动点「锁定」；
- 访客 WiFi 与办公 WiFi 分离，不要让客人手机连进存数据的网段；
- 不要采集身份证号、银行卡号等超出业务必需的字段；当前员工资料里的敏感字段已 AES-256-GCM 加密、默认脱敏、查看明文留审计；
- 备份文件 `*.enc` 与导出的 JSON 含个人信息，U 盘收好，不放公开网盘链接或公开代码库；
- 忘记密码 = 数据不可找回（无恢复码），务必记牢。
