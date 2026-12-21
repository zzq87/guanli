import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../api.js';
import Chart from '../components/Chart.jsx';
import PageHeader from '../components/PageHeader.jsx';
import QuickAddModal from '../components/QuickAddModal.jsx';
import { useToast } from '../components/Toast.jsx';
import { IconPlus } from '../components/Icons.jsx';

const RANGES = [
  { key: 'month', label: '本月' },
  { key: 'last_month', label: '上月' },
  { key: '90d', label: '近 90 天' },
];
const STATUSES = ['出勤', '迟到', '请假', '休班'];
const COLORS = { 出勤: '#34d399', 迟到: '#fbbf24', 请假: '#60a5fa', 休班: '#a78bfa' };
const AXIS_LABEL = { color: '#94a3b8', fontSize: 11, hideOverlap: true };
const SPLIT_LINE = { lineStyle: { color: '#f1f5f9' } };

// 员工维度统计列（点击表头排序）
const EMP_COLS = [
  { key: 'presentDays', label: '出勤天数' },
  { key: 'lateCount', label: '迟到' },
  { key: 'leaveDays', label: '休班/请假(天)' },
  { key: 'complaintCount', label: '客户投诉' },
  { key: 'attendanceRate', label: '出勤率' },
];

export default function Dashboard() {
  const [range, setRange] = useState('month');
  const [employees, setEmployees] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [sort, setSort] = useState({ key: null, dir: 'desc' });
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => {
    api
      .get('/api/employees?all=1')
      .then(setEmployees)
      .catch(() => {});
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .get('/api/dashboard' + qs({ range }))
      .then((d) => {
        if (alive) setData(d);
      })
      .catch((e) => toast(e.message, 'error'))
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [range, reloadKey, toast]);

  const daily = data?.daily || [];

  const stackedOption = useMemo(
    () => ({
      grid: { left: 8, right: 12, top: 34, bottom: 4, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: { top: 0, right: 0, itemWidth: 10, itemHeight: 10, textStyle: { color: '#64748b', fontSize: 12 } },
      xAxis: { type: 'category', data: daily.map((d) => d.label), axisLine: { lineStyle: { color: '#e2e8f0' } }, axisTick: { show: false }, axisLabel: AXIS_LABEL },
      yAxis: { type: 'value', minInterval: 1, splitLine: SPLIT_LINE, axisLabel: AXIS_LABEL },
      series: STATUSES.map((s) => ({
        name: s,
        type: 'bar',
        stack: 'total',
        barMaxWidth: 22,
        itemStyle: { color: COLORS[s] },
        emphasis: { focus: 'series' },
        data: daily.map((d) => d[s]),
      })),
    }),
    [daily]
  );

  const lateOption = useMemo(
    () => ({
      grid: { left: 8, right: 16, top: 20, bottom: 4, containLabel: true },
      tooltip: { trigger: 'axis' },
      xAxis: { type: 'category', data: daily.map((d) => d.label), axisLine: { lineStyle: { color: '#e2e8f0' } }, axisTick: { show: false }, axisLabel: AXIS_LABEL },
      yAxis: { type: 'value', minInterval: 1, splitLine: SPLIT_LINE, axisLabel: AXIS_LABEL },
      series: [
        {
          name: '迟到次数',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          data: daily.map((d) => d.迟到),
          itemStyle: { color: '#f59e0b' },
          lineStyle: { width: 2.5, color: '#f59e0b' },
          areaStyle: { color: 'rgba(245,158,11,0.12)' },
        },
      ],
    }),
    [daily]
  );

  const alerts = data?.alerts;

  const toggleSort = (key) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }));

  const employeeStats = useMemo(() => {
    const list = [...(data?.employeeStats || [])];
    if (sort.key) {
      list.sort((a, b) => {
        const av = a[sort.key] === null ? -1 : a[sort.key];
        const bv = b[sort.key] === null ? -1 : b[sort.key];
        return sort.dir === 'desc' ? bv - av : av - bv;
      });
    }
    return list;
  }, [data, sort]);

  // 员工维度总计：出勤率按整体实到/全部记录计算，不是各行平均
  const totalStats = useMemo(() => {
    const sum = (key) => employeeStats.reduce((acc, s) => acc + (Number(s[key]) || 0), 0);
    const present = sum('presentDays');
    const totalRecords = sum('totalRecords');
    return {
      presentDays: present,
      lateCount: sum('lateCount'),
      leaveDays: Math.round(sum('leaveDays') * 100) / 100,
      complaintCount: sum('complaintCount'),
      attendanceRate: totalRecords > 0 ? Math.round((present / totalRecords) * 1000) / 10 : null,
    };
  }, [employeeStats]);

  return (
    <div>
      <PageHeader title="数据面板" desc={data ? `统计区间：${data.range.start} ~ ${data.range.end}` : '统计区间加载中…'}>
        {/* 手机端改用底部悬浮按钮，页头按钮只在桌面显示 */}
        <button type="button" className="btn-primary hidden lg:inline-flex" onClick={() => setAddOpen(true)}>
          <IconPlus className="w-4 h-4" />快速添加记录
        </button>
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
          {RANGES.map((r) => (
            <button
              key={r.key}
              onClick={() => setRange(r.key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                range === r.key ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </PageHeader>

      {!data ? (
        <div className="card p-10 text-center text-sm text-slate-400">{loading ? '数据加载中…' : '暂无数据'}</div>
      ) : (
        <div className={`space-y-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          {/* 员工维度统计 */}
          <div className="card overflow-hidden">
            <div className="px-4 pt-4 pb-3 flex flex-col items-center gap-2 text-center md:flex-row md:flex-wrap md:items-center md:justify-between md:text-left">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-700">员工维度统计</h2>
                <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                  每人在这段时间内的出勤、迟到、休班/请假天数与客户投诉数
                  <span className="hidden md:inline"> · 点击表头排序，点击姓名查看其考勤</span>
                  <span className="md:hidden"> · 点击卡片查看其考勤</span>
                </p>
              </div>
              <div className="flex items-center justify-center gap-2">
                <select
                  className="input md:hidden !w-auto !py-1.5 !text-xs"
                  aria-label="员工维度排序"
                  value={sort.key || ''}
                  onChange={(e) => setSort(e.target.value ? { key: e.target.value, dir: 'desc' } : { key: null, dir: 'desc' })}
                >
                  <option value="">默认排序</option>
                  <option value="lateCount">按迟到次数</option>
                  <option value="leaveDays">按休班/请假天数</option>
                  <option value="complaintCount">按客户投诉数</option>
                  <option value="presentDays">按出勤天数</option>
                  <option value="attendanceRate">按出勤率</option>
                </select>
                <span className="text-[11px] text-slate-400 shrink-0">共 {employeeStats.length} 人</span>
              </div>
            </div>

            {/* 手机端：每个员工一行，紧凑单行列表（无需横向滑动，内容居中） */}
            <div className="md:hidden border-t border-slate-100">
              <div className="grid grid-cols-[minmax(0,1fr)_34px_30px_54px_30px_46px] items-center gap-1 px-3 py-2 bg-slate-50 border-b border-slate-100 text-[10px] text-slate-400 text-center">
                <span>员工</span>
                <span>出勤</span>
                <span>迟到</span>
                <span>休班/请假</span>
                <span>投诉</span>
                <span>出勤率</span>
              </div>
              <div className="divide-y divide-slate-100">
                {employeeStats.map((s) => (
                  <button
                    key={s.employee_id}
                    type="button"
                    onClick={() => navigate(`/attendance?employee_id=${s.employee_id}`)}
                    className="w-full grid grid-cols-[minmax(0,1fr)_34px_30px_54px_30px_46px] items-center gap-1 px-3 py-2.5 text-center hover:bg-slate-50/60 active:bg-slate-50"
                  >
                    <span className="min-w-0 truncate text-[13px] font-medium text-slate-800">
                      {s.name}
                    </span>
                    <span className="text-[13px] tabular-nums text-slate-700">{s.presentDays}</span>
                    <span className={`text-[13px] tabular-nums ${s.lateCount > 0 ? 'text-amber-600 font-semibold' : 'text-slate-700'}`}>{s.lateCount}</span>
                    <span className="text-[13px] tabular-nums text-slate-700">
                      {s.leaveDays}
                      <span className="text-[10px] font-normal text-slate-400">天</span>
                    </span>
                    <span className={`text-[13px] tabular-nums ${s.complaintCount > 0 ? 'text-rose-600 font-semibold' : 'text-slate-700'}`}>{s.complaintCount}</span>
                    <span className="text-[12px] tabular-nums font-semibold text-indigo-600">{s.attendanceRate === null ? '—' : `${s.attendanceRate}%`}</span>
                  </button>
                ))}
                {employeeStats.length === 0 && <div className="py-10 text-center text-sm text-slate-400">暂无员工，请先到「成员与设置」添加</div>}
              </div>
              {employeeStats.length > 0 && (
                <div className="grid grid-cols-[minmax(0,1fr)_34px_30px_54px_30px_46px] items-center gap-1 px-3 py-2.5 bg-slate-50 border-t-2 border-slate-200 text-center text-[13px] font-semibold text-slate-700">
                  <span>总计</span>
                  <span className="tabular-nums">{totalStats.presentDays}</span>
                  <span className="tabular-nums text-amber-600">{totalStats.lateCount}</span>
                  <span className="tabular-nums">
                    {totalStats.leaveDays}
                    <span className="text-[10px] font-normal text-slate-400">天</span>
                  </span>
                  <span className="tabular-nums text-rose-600">{totalStats.complaintCount}</span>
                  <span className="text-[12px] tabular-nums text-indigo-600">{totalStats.attendanceRate === null ? '—' : `${totalStats.attendanceRate}%`}</span>
                </div>
              )}
            </div>

            {/* 桌面端：表格（内容居中） */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[680px]">
                <thead className="bg-slate-50 border-y border-slate-100">
                  <tr>
                    <th className="th sticky left-0 bg-slate-50 z-10 min-w-[130px] text-center">员工</th>
                    {EMP_COLS.map((col) => (
                      <th key={col.key} className="th text-center">
                        <button type="button" onClick={() => toggleSort(col.key)} className="inline-flex items-center justify-center gap-1 hover:text-slate-700">
                          {col.label}
                          <span className={`text-[10px] ${sort.key === col.key ? 'text-indigo-600' : 'text-slate-300'}`}>
                            {sort.key === col.key ? (sort.dir === 'desc' ? '▼' : '▲') : '↕'}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employeeStats.map((s) => (
                    <tr key={s.employee_id} className="hover:bg-slate-50/60">
                      <td className="td sticky left-0 bg-white z-10 text-center">
                        <button type="button" onClick={() => navigate(`/attendance?employee_id=${s.employee_id}`)} className="text-center group">
                          <div className="font-medium text-slate-800 group-hover:text-indigo-600 whitespace-nowrap">
                            {s.name}
                            {!s.active && <span className="ml-1.5 text-[10px] font-normal text-slate-400">已停用</span>}
                          </div>
                        </button>
                      </td>
                      <td className="td text-center tabular-nums">{s.presentDays}</td>
                      <td className={`td text-center tabular-nums ${s.lateCount > 0 ? 'text-amber-600 font-medium' : 'text-slate-400'}`}>{s.lateCount}</td>
                      <td className="td text-center tabular-nums">{s.leaveDays}</td>
                      <td className="td text-center tabular-nums">
                        {s.complaintCount > 0 ? (
                          <span className="inline-flex min-w-[24px] justify-center rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-xs font-semibold text-rose-600">{s.complaintCount}</span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="td text-center tabular-nums whitespace-nowrap">
                        {s.attendanceRate === null ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span className="inline-flex items-center justify-center gap-2">
                            <span className="hidden lg:inline-block w-14 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <span className="block h-full rounded-full bg-indigo-500" style={{ width: `${Math.min(100, s.attendanceRate)}%` }} />
                            </span>
                            <span className="inline-block w-11 text-center">{s.attendanceRate}%</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {employeeStats.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-sm text-slate-400">暂无员工，请先到「成员与设置」添加</td>
                    </tr>
                  )}
                </tbody>
                {employeeStats.length > 0 && (
                  <tfoot className="bg-slate-50/80 border-t-2 border-slate-200">
                    <tr>
                      <td className="td sticky left-0 bg-slate-50 z-10 text-center font-semibold text-slate-700">总计</td>
                      <td className="td text-center tabular-nums font-semibold text-slate-800">{totalStats.presentDays}</td>
                      <td className="td text-center tabular-nums font-semibold text-amber-600">{totalStats.lateCount}</td>
                      <td className="td text-center tabular-nums font-semibold text-slate-800">{totalStats.leaveDays}</td>
                      <td className="td text-center tabular-nums font-semibold text-rose-600">{totalStats.complaintCount}</td>
                      <td className="td text-center tabular-nums whitespace-nowrap font-semibold text-indigo-600">
                        {totalStats.attendanceRate === null ? '—' : `${totalStats.attendanceRate}%`}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* 图表 */}
          <div className="grid grid-cols-1 gap-4">
            <div className="card p-4">
              <div className="flex items-center justify-between mb-1">
                <h2 className="text-sm font-semibold text-slate-700">考勤状态分布</h2>
                <span className="text-[11px] text-slate-400">{data.range.days > 45 ? '按周汇总' : '按天统计'}</span>
              </div>
              <Chart option={stackedOption} height={280} />
            </div>

            <div className="card p-4">
              <h2 className="text-sm font-semibold text-slate-700 mb-1">迟到次数趋势</h2>
              <Chart option={lateOption} height={240} />
            </div>
          </div>

          {/* 提醒 */}
          <div className="grid grid-cols-1 gap-4">
            <div className="card p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-700">最近客户投诉</h2>
                <button onClick={() => navigate('/complaints')} className="text-xs text-indigo-600 hover:text-indigo-700 font-medium">
                  查看全部 →
                </button>
              </div>
              {alerts.recentComplaints.length === 0 ? (
                <div className="py-6 text-center text-sm text-slate-400">暂无客户投诉记录</div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {alerts.recentComplaints.map((c) => (
                    <li key={c.id} className="py-2.5 cursor-pointer group" onClick={() => navigate('/complaints')}>
                      <div className="text-sm font-medium text-slate-700 truncate group-hover:text-indigo-600">{c.content}</div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {c.happened_at}
                        {c.customer_name ? ` · 客户：${c.customer_name}` : ''}
                        {c.employee_name ? ` · 被投诉：${c.employee_name}` : ''}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 手机端单手可达：底部导航栏上方的悬浮按钮 */}
      <button
        type="button"
        onClick={() => setAddOpen(true)}
        style={{ bottom: 'calc(5rem + env(safe-area-inset-bottom))' }}
        className="fixed right-4 z-40 inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-5 py-3.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/30 active:bg-indigo-700 lg:hidden"
        aria-label="快速添加记录"
      >
        <IconPlus className="w-5 h-5" />
        快速记录
      </button>

      <QuickAddModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        employees={employees}
        onSaved={() => setReloadKey((k) => k + 1)}
      />
    </div>
  );
}
