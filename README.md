# 团队台账（单用户 · 本地记录版）

一个给自己用的本地团队记录工具：登记成员每天的**考勤**、**休班/请假**、**投诉/反馈**，并用**数据面板**看趋势。没有账号体系、没有审批流、没有服务器依赖——数据全部存在本机 `data/app.db` 一个文件里。

## 快速开始

需要 Node.js 22+（当前环境 v22.23.4，使用内置 `node:sqlite`，无需安装数据库）。

```bash
npm install        # 首次安装依赖
npm run build      # 构建前端（生成 web/dist）
npm start          # 启动服务
```

打开浏览器访问：<http://127.0.0.1:3000>

Windows 下也可以直接双击 `start.bat`（自动完成安装、构建、启动）。

> 首次启动会自动生成一套演示数据：10 名成员、近 60 天考勤、8 条休班记录、6 条投诉，方便直接看到数据面板效果。
> 想清空重来：在「成员与设置」里点「重置为演示数据」，或删除 `data/app.db` 后重启。

## 页面与功能

| 页面 | 路径 | 能做什么 |
|---|---|---|
| 数据面板 | `/` | 右上角「**快速添加记录**」弹窗内切换 Tab 直接记考勤 / 记休班 / 记投诉（不跳页，保存后自动刷新面板）；2 张图（考勤状态堆叠柱、迟到趋势）+ 最近客户投诉；支持 本月 / 上月 / 近 90 天；**员工维度统计表**：按员工列出 出勤天数 / 迟到 / 休班请假天数 / 客户投诉数 / 出勤率，表头可排序、点姓名进入该员工明细页（同时显示其考勤记录与客户投诉记录） |
| 考勤记录 | `/attendance` | 默认当月日历（每人每天一格，按状态着色，点击格子即可登记/修改/删除）；可切列表视图按日期/成员/状态筛选；快速登记、批量补录（日期区间 × 多成员，可选仅工作日、跳过已有记录）；导出 CSV / Excel |
| 休班记录 | `/leave` | 登记休班/事假/病假/年假/其他，自动算天数（可手改）；保存时可同步把区间内考勤标为休班/请假（默认勾选）；删除记录时自动标记的考勤一并清除；导出 CSV / Excel |
| 投诉记录 | `/complaints` | **客户投诉员工记录**，只保留 5 项：投诉客户、被投诉员工（关联成员名单）、日期、事由、备注；支持按员工、日期区间、关键词筛选；导出 CSV / Excel |
| 成员与设置 | `/settings` | 成员增删改、启用/停用；查看数据文件路径与记录数；导出全量 JSON 备份、从备份恢复（覆盖式，二次确认）；重置演示数据 |

### 移动端适配

- 手机访问同一地址（同一局域网可把启动时的 `HOST=0.0.0.0` 打开）：宽度 < 1024px 时侧边栏隐藏，改为顶部栏 + **底部 Tab 导航**（面板 / 考勤 / 休班 / 投诉 / 设置，当前页高亮，适配 iPhone 安全区），主内容全宽显示
- 筛选栏、表单自动折行/单列排布；数据表格保持列宽可横向滑动；考勤日历可左右滑动查看整月
- 输入框在手机上字号 16px，避免 iOS 聚焦自动放大；弹窗适配小屏高度
- 首页「快速添加记录」为底部 Tab 之上的弹窗，三段 Tab 切换表单，触屏可直接填写保存

### 状态枚举

- 考勤状态：`出勤` / `迟到` / `请假` / `休班`（同一成员同一天只保留一条记录，重复登记为覆盖更新）
- 休班类型：`休班` / `事假` / `病假` / `年假` / `其他`（同步考勤时：`休班` → 考勤「休班」，其余 → 考勤「请假」）
- 投诉字段：`投诉客户`、`被投诉员工`、`日期`、`事由`（必填）、`备注`（可选）

### 统计口径

- 出勤率 = 实到（出勤 + 迟到）÷ 全部考勤记录（含请假、休班）
- 出勤天数 = 出勤 + 迟到 的考勤条数（人次）
- 休班/请假天数 = 统计区间内休班记录（`leave_records.days`）合计
- 客户投诉 = 统计区间内的投诉记录条数
- 所有统计量均在查询时聚合，不单独落库，避免与明细不一致

## 数据与备份

- 数据文件：`data/app.db`（SQLite，WAL 模式）。**复制这个文件就是备份**；恢复时停掉服务再覆盖即可。
- 页面内备份：「成员与设置 → 导出全量备份（JSON）」导出全部 4 张表；「从备份文件恢复」会清空当前数据后导入备份，有二次确认。
- 导出明细：各页面右上角「CSV / Excel」只导出**当前筛选结果**（CSV 带 UTF-8 BOM，Excel 可直接打开中文不乱码）。

## 目录结构

```
H:/Aitest/guanli/
├─ package.json              # 依赖与脚本（server + web 共用）
├─ start.bat                 # Windows 一键启动
├─ data/app.db               # SQLite 数据文件（运行后生成）
├─ server/
│  ├─ index.js               # Express 启动 + 静态托管 web/dist
│  ├─ api.js                 # 全部 REST 接口
│  ├─ db.js                  # 建表 SQL 与枚举常量
│  ├─ seed.js                # 演示数据（node server/seed.js --reset）
│  └─ dates.js               # 本地日期工具
├─ web/
│  ├─ src/pages/             # Dashboard / Attendance / Leave / Complaints / Settings
│  ├─ src/components/        # Layout / Modal / Chart / Toast / Badge / Icons
│  ├─ src/lib/               # 日期与导出工具
│  └─ dist/                  # 前端构建产物
└─ scripts/
   ├─ api-test.py            # 后端接口冒烟测试（35 项）
   ├─ interact.mjs           # 浏览器交互冒烟（需 Chrome 调试端口）
   └─ shot.mjs               # 页面截图
```

## 接口速览

| 方法 | 路径 | 说明 |
|---|---|---|
| GET / POST / PUT / DELETE | `/api/employees[/:id]` | 成员管理（`?all=1` 含停用成员） |
| GET | `/api/attendance?start=&end=&employee_id=&status=` | 考勤查询 |
| POST | `/api/attendance` | 单条登记（按 成员+日期 覆盖更新） |
| POST | `/api/attendance/batch` | 批量补录 |
| PUT / DELETE | `/api/attendance/:id` | 修改 / 删除 |
| GET / POST / PUT / DELETE | `/api/leaves[/:id]` | 休班记录（POST/PUT 支持 `sync` 同步考勤） |
| GET / POST / PUT / DELETE | `/api/complaints[/:id]` | 客户投诉员工记录（`customer_name` / `employee_id` / `happened_at` / `content` 事由 / `note` 备注；支持 `employee_id` / 日期 / `q` 筛选） |
| GET | `/api/dashboard?range=month\|last_month\|90d` | 面板聚合数据 |
| GET | `/api/export/csv?type=attendance\|leaves\|complaints&...` | CSV 导出 |
| GET / POST | `/api/backup`、`/api/restore` | 全量备份 / 恢复 |
| GET | `/api/meta` | 数据文件路径与记录数 |

## 开发与测试

```bash
npm run dev:server     # 后端 3000 端口
npm run dev:web        # 前端 Vite 开发服务 5173 端口（/api 代理到 3000）
npm run seed           # 重置演示数据
python scripts/api-test.py   # 后端接口冒烟（需服务已启动）
```

## 后续可扩展（二期）

排班表、假期余额与年度结转、数据导出 PDF 报表、可选本地访问口令、按年归档、图表下钻明细。
