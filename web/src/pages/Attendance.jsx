import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import Modal from '../components/Modal.jsx';
import { Badge } from '../components/StatusBadge.jsx';
import { useToast } from '../components/Toast.jsx';
import { IconPlus, IconDownload } from '../components/Icons.jsx';
import { exportXlsx, downloadUrl } from '../lib/export.js';
import { curMonth, monthBounds, todayStr, pad, parseDate, shiftMonth } from '../lib/date.js';

const STATUSES = ['出勤', '迟到', '请假', '休班'];
const CELL = {
  出勤: 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200',
  迟到: 'bg-amber-100 text-amber-700 hover:bg-amber-200',
  请假: 'bg-blue-100 text-blue-700 hover:bg-blue-200',
  休班: 'bg-violet-100 text-violet-700 hover:bg-violet-200',
};
const SHORT = { 出勤: '出', 迟到: '迟', 请假: '假', 休班: '休' };
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const DOT = { 出勤: 'bg-emerald-500', 迟到: 'bg-amber-500', 请假: 'bg-blue-500', 休班: 'bg-violet-500' };

/* ---------- 快速登记 ---------- */
function QuickModal({ open, onClose, employees, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ date: todayStr(), employee_id: '', status: '迟到', note: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setForm({ date: todayStr(), employee_id: employees[0] ? String(employees[0].id) : '', status: '迟到', note: '' });
  }, [open, employees]);

  const submit = async () => {
    if (!form.employee_id) return toast('请选择成员', 'error');
    setSaving(true);
    try {
      await api.post('/api/attendance', { ...form, employee_id: Number(form.employee_id) });
      toast('已保存考勤记录');
      onSaved();
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title="快速登记"
      onClose={onClose}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>取消</button>
          <button className="btn-primary" onClick={submit} disabled={saving}>{saving ? '保存中…' : '保存'}</button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        <div>
          <label className="label">日期</label>
          <input type="date" className="input" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </div>
        <div>
          <label className="label">成员</label>
          <select className="input" value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })}>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>{e.name}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="mt-4">
        <label className="label">状态</label>
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setForm({ ...form, status: s })}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition ${
                form.status === s ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4">
        <label className="label">备注（可选）</label>
        <input className="input" placeholder="如：迟到 15 分钟 / 客户临时有事" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
      </div>
      <p className="mt-3 text-xs text-slate-400">同一成员同一天只保留一条记录，重复登记会覆盖原记录。</p>
    </Modal>
  );
}

/* ---------- 批量补录 ---------- */
function BatchModal({ open, onClose, employees, onSaved }) {
  const toast = useToast();
  const [ids, setIds] = useState([]);
  const [form, setForm] = useState({ start_date: '', end_date: '', status: '迟到', note: '', weekdays_only: false, skip_existing: true });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      const b = monthBounds(curMonth());
      setIds(employees.map((e) => e.id));
      setForm({ start_date: b.start, end_date: todayStr(), status: '迟到', note: '', weekdays_only: false, skip_existing: true });
    }
  }, [open, employees]);

  const toggle = (id) => setIds((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const allChecked = employees.length > 0 && ids.length === employees.length;

  const submit = async () => {
    if (ids.length === 0) return toast('请至少选择一名成员', 'error');
    if (!form.start_date || !form.end_date || form.start_date > form.end_date) return toast('日期范围不正确', 'error');
    setSaving(true);
    try {
      const res = await api.post('/api/attendance/batch', {
        employee_ids: ids,
        start_date: form.start_date,
        end_date: form.end_date,
        status: form.status,
        note: form.note,
        weekdays_only: form.weekdays_only,
        overwrite: !form.skip_existing,
      });
      toast(`已写入 ${res.affected} 条记录${res.skipped ? `，跳过已有 ${res.skipped} 条` : ''}`);
      onSaved();
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title="批量补录考勤"
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>取消</button>
          <button className="btn-primary" onClick={submit} disabled={saving}>{saving ? '写入中…' : '开始写入'}</button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        <div>
          <label className="label">开始日期</label>
          <input type="date" className="input" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
        </div>
        <div>
          <label className="label">结束日期</label>
          <input type="date" className="input" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
        </div>
      </div>
      <div className="mt-4">
        <label className="label">状态</label>
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setForm({ ...form, status: s })}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition ${
                form.status === s ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4">
        <div className="flex items-center justify-between mb-1.5">
          <label className="label mb-0">选择成员（已选 {ids.length} / {employees.length}）</label>
          <button
            type="button"
            className="text-xs text-indigo-600 hover:text-indigo-700 font-medium"
            onClick={() => setIds(allChecked ? [] : employees.map((e) => e.id))}
          >
            {allChecked ? '清空' : '全选'}
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-44 overflow-y-auto rounded-lg border border-slate-200 p-2">
          {employees.map((e) => (
            <label key={e.id} className="flex items-center gap-2 text-sm text-slate-700 px-1.5 py-1 rounded hover:bg-slate-50 cursor-pointer">
              <input type="checkbox" className="accent-indigo-600" checked={ids.includes(e.id)} onChange={() => toggle(e.id)} />
              <span className="truncate">{e.name}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="mt-4">
        <label className="label">备注（可选）</label>
        <input className="input" placeholder="如：统一补录月初考勤" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
      </div>
      <div className="mt-4 space-y-2">
        <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
          <input type="checkbox" className="accent-indigo-600" checked={form.weekdays_only} onChange={(e) => setForm({ ...form, weekdays_only: e.target.checked })} />
          仅写入工作日（跳过周六、周日）
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
          <input type="checkbox" className="accent-indigo-600" checked={form.skip_existing} onChange={(e) => setForm({ ...form, skip_existing: e.target.checked })} />
          跳过已有记录（不覆盖已登记的考勤）
        </label>
      </div>
    </Modal>
  );
}

/* ---------- 单元格编辑 ---------- */
function EditCellModal({ cell, onClose, onSaved }) {
  const toast = useToast();
  const [status, setStatus] = useState('迟到');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (cell) {
      setStatus(cell.status);
      setNote(cell.note || '');
    }
  }, [cell]);

  if (!cell) return null;

  const save = async () => {
    setSaving(true);
    try {
      await api.post('/api/attendance', { employee_id: cell.employee_id, date: cell.date, status, note });
      toast(`已保存：${cell.employee_name} ${cell.date} ${status}`);
      onSaved();
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!cell.record) return;
    if (!window.confirm(`确定删除 ${cell.employee_name} ${cell.date} 的考勤记录吗？`)) return;
    try {
      await api.del(`/api/attendance/${cell.record.id}`);
      toast('已删除考勤记录');
      onSaved();
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <Modal
      open={!!cell}
      title={`登记考勤 · ${cell.employee_name}`}
      onClose={onClose}
      footer={
        <>
          {cell.record && (
            <button className="btn-danger mr-auto" onClick={remove}>删除记录</button>
          )}
          <button className="btn-secondary" onClick={onClose}>取消</button>
          <button className="btn-primary" onClick={save} disabled={saving}>{saving ? '保存中…' : '保存'}</button>
        </>
      }
    >
      <div className="text-xs text-slate-400 mb-3">{cell.date}{cell.record ? ' · 已有记录，保存将覆盖' : ' · 尚未登记'}</div>
      <div>
        <label className="label">状态</label>
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatus(s)}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition ${
                status === s ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4">
        <label className="label">备注（可选）</label>
        <input className="input" placeholder="如：迟到 15 分钟 / 已请假" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}

/* ---------- 主页面 ---------- */
export default function Attendance() {
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialStatus = searchParams.get('status') || '';
  const initialEmployee = searchParams.get('employee_id') || '';
  const [view, setView] = useState(initialStatus || initialEmployee ? 'list' : 'calendar');
  const [month, setMonth] = useState(curMonth());
  const [employees, setEmployees] = useState([]);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState({
    start: monthBounds(curMonth()).start,
    end: todayStr(),
    employee_id: initialEmployee,
    status: initialStatus,
  });
  const [quickOpen, setQuickOpen] = useState(searchParams.get('new') === '1');
  const [batchOpen, setBatchOpen] = useState(false);
  const [editCell, setEditCell] = useState(null);
  const [complaints, setComplaints] = useState([]);

  const closeQuick = () => {
    setQuickOpen(false);
    if (searchParams.get('new')) {
      const sp = new URLSearchParams(searchParams);
      sp.delete('new');
      setSearchParams(sp, { replace: true });
    }
  };

  useEffect(() => {
    api.get('/api/employees').then(setEmployees).catch((e) => toast(e.message, 'error'));
  }, [toast]);

  const detailEmployee = useMemo(
    () => employees.find((e) => String(e.id) === String(filters.employee_id)),
    [employees, filters.employee_id]
  );

  useEffect(() => {
    if (!filters.employee_id) {
      setComplaints([]);
      return;
    }
    let alive = true;
    api
      .get('/api/complaints' + qs({ employee_id: filters.employee_id }))
      .then((d) => { if (alive) setComplaints(d); })
      .catch((e) => toast(e.message, 'error'));
    return () => { alive = false; };
  }, [filters.employee_id, toast]);

  const load = async () => {
    setLoading(true);
    try {
      let q;
      if (view === 'calendar') {
        const b = monthBounds(month);
        q = { start: b.start, end: b.end };
      } else {
        q = {
          start: filters.start || undefined,
          end: filters.end || undefined,
          employee_id: filters.employee_id || undefined,
          status: filters.status || undefined,
        };
      }
      const data = await api.get('/api/attendance' + qs(q));
      setRecords(data);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, month, filters.start, filters.end, filters.employee_id, filters.status]);

  const { days } = useMemo(() => {
    const b = monthBounds(month);
    const arr = Array.from({ length: b.days }, (_, i) => `${month}-${pad(i + 1)}`);
    return { days: arr };
  }, [month]);

  const calRows = employees;

  const recMap = useMemo(() => {
    const m = new Map();
    for (const r of records) m.set(`${r.employee_id}_${r.date}`, r);
    return m;
  }, [records]);

  const summary = useMemo(() => {
    const s = Object.fromEntries(STATUSES.map((x) => [x, 0]));
    for (const r of records) if (s[r.status] !== undefined) s[r.status] += 1;
    return s;
  }, [records]);

  const openCell = (emp, date) => {
    const rec = recMap.get(`${emp.id}_${date}`);
    setEditCell({
      employee_id: emp.id,
      employee_name: emp.name,
      date,
      record: rec || null,
      status: rec ? rec.status : '迟到',
      note: rec ? rec.note : '',
    });
  };

  const deleteRecord = async (r) => {
    if (!window.confirm(`确定删除 ${r.employee_name} ${r.date} 的考勤记录吗？`)) return;
    try {
      await api.del(`/api/attendance/${r.id}`);
      toast('已删除考勤记录');
      load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const exportParams = () => {
    if (view === 'calendar') {
      const b = monthBounds(month);
      return { type: 'attendance', start: b.start, end: b.end };
    }
    return {
      type: 'attendance',
      start: filters.start || undefined,
      end: filters.end || undefined,
      employee_id: filters.employee_id || undefined,
      status: filters.status || undefined,
    };
  };

  const exportCsv = () => {
    downloadUrl('/api/export/csv' + qs(exportParams()));
    toast('已开始下载 CSV');
  };

  const exportExcel = () => {
    if (records.length === 0) return toast('当前没有可导出的记录', 'error');
    const rows = records.map((r) => ({
      日期: r.date,
      员工: r.employee_name,
      状态: r.status,
      备注: r.note || '',
    }));
    const name = view === 'calendar' ? `考勤记录_${month}.xlsx` : `考勤记录_${filters.start || '全部'}_${filters.end || '全部'}.xlsx`;
    exportXlsx(name, '考勤记录', rows);
    toast('已导出 Excel');
  };

  return (
    <div>
      <PageHeader title="考勤记录" desc="按月查看每人每天的状态，点击格子即可登记或修改">
        <button className="btn-secondary" onClick={exportCsv}><IconDownload className="w-4 h-4" />CSV</button>
        <button className="btn-secondary" onClick={exportExcel}><IconDownload className="w-4 h-4" />Excel</button>
        <button className="btn-secondary" onClick={() => setBatchOpen(true)}>批量补录</button>
        <button className="btn-primary" onClick={() => setQuickOpen(true)}><IconPlus className="w-4 h-4" />快速登记</button>
      </PageHeader>

      {/* 工具栏 */}
      <div className="card p-3 sm:p-3.5 mb-4 flex flex-wrap items-center gap-2.5 sm:gap-3">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
          {[
            { k: 'calendar', l: '日历' },
            { k: 'list', l: '列表' },
          ].map((v) => (
            <button
              key={v.k}
              onClick={() => setView(v.k)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                view === v.k ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {v.l}
            </button>
          ))}
        </div>

        {view === 'calendar' ? (
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-secondary btn-sm" onClick={() => setMonth(shiftMonth(month, -1))}>‹ 上月</button>
            <input type="month" className="input w-36" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
            <button className="btn-secondary btn-sm" onClick={() => setMonth(shiftMonth(month, 1))}>下月 ›</button>
            <button className="btn-secondary btn-sm" onClick={() => setMonth(curMonth())}>回到本月</button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <span className="text-xs text-slate-400 shrink-0">日期</span>
              <input type="date" className="input flex-1 min-w-0 sm:flex-none sm:w-36" value={filters.start} onChange={(e) => setFilters({ ...filters, start: e.target.value })} />
              <span className="text-xs text-slate-400 shrink-0">至</span>
              <input type="date" className="input flex-1 min-w-0 sm:flex-none sm:w-36" value={filters.end} onChange={(e) => setFilters({ ...filters, end: e.target.value })} />
            </div>
            <select className="input flex-1 min-w-[110px] sm:flex-none sm:w-28" value={filters.employee_id} onChange={(e) => setFilters({ ...filters, employee_id: e.target.value })}>
              <option value="">全部成员</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.name}</option>
              ))}
            </select>
            <select className="input flex-1 min-w-[110px] sm:flex-none sm:w-28" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
              <option value="">全部状态</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </>
        )}

        <span className="w-full sm:w-auto sm:ml-auto text-right text-xs text-slate-400">{loading ? '加载中…' : `共 ${records.length} 条`}</span>
      </div>

      {/* 状态汇总 */}
      <div className="flex flex-wrap gap-2 mb-4">
        {STATUSES.map((s) => (
          <div key={s} className="inline-flex items-center gap-1.5 rounded-full bg-white border border-slate-200 px-3 py-1 text-xs text-slate-600">
            <span className={`w-2 h-2 rounded-full ${DOT[s]}`} />
            {s}
            <span className="font-semibold text-slate-800 tabular-nums">{summary[s]}</span>
          </div>
        ))}
      </div>

      {/* 按员工查看时，同时展示该员工的客户投诉记录 */}
      {detailEmployee && (
        <div className="card overflow-hidden mb-4">
          <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-700">{detailEmployee.name} 的客户投诉</h2>
              <p className="text-[11px] text-slate-400 mt-0.5">共 {complaints.length} 条 · 下方为该员工的考勤记录</p>
            </div>
            <button
              type="button"
              onClick={() => navigate(`/complaints?employee_id=${detailEmployee.id}`)}
              className="text-xs text-indigo-600 hover:text-indigo-700 font-medium shrink-0"
            >
              查看全部投诉 →
            </button>
          </div>
          {complaints.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-400">该员工暂无客户投诉记录</div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {complaints.map((c) => (
                <li key={c.id} className="px-4 py-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-sm text-slate-700 min-w-0 break-words">{c.content}</span>
                    <span className="text-xs text-slate-400 shrink-0 tabular-nums">{c.happened_at}</span>
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5 break-words">
                    {c.customer_name ? `投诉客户：${c.customer_name}` : '未填写投诉客户'}
                    {c.note ? ` · 备注：${c.note}` : ''}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {view === 'calendar' ? (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="border-collapse" style={{ minWidth: 124 + days.length * 30 }}>
              <thead>
                <tr>
                  <th className="sticky left-0 bg-white z-10 text-left px-3.5 py-2.5 text-xs font-medium text-slate-500 border-b border-slate-100 min-w-[124px]">成员</th>
                  {days.map((d) => {
                    const wd = parseDate(d).getDay();
                    const isToday = d === todayStr();
                    const weekend = wd === 0 || wd === 6;
                    return (
                      <th key={d} className={`px-0 py-1.5 text-center border-b border-slate-100 w-[30px] ${weekend ? 'bg-slate-50/70' : ''} ${isToday ? 'bg-indigo-50' : ''}`}>
                        <div className={`text-[11px] leading-tight ${isToday ? 'text-indigo-600 font-semibold' : 'text-slate-500'}`}>{Number(d.slice(8))}</div>
                        <div className="text-[10px] text-slate-400 leading-tight">{WEEK[wd]}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {calRows.map((emp) => (
                  <tr key={emp.id} className="border-b border-slate-50 last:border-0">
                    <td className="sticky left-0 bg-white z-10 px-3.5 py-1.5 border-r border-slate-50">
                      <div className="text-sm font-medium text-slate-700 whitespace-nowrap">{emp.name}</div>
                    </td>
                    {days.map((d) => {
                      const rec = recMap.get(`${emp.id}_${d}`);
                      const wd = parseDate(d).getDay();
                      const weekend = wd === 0 || wd === 6;
                      // 未登记且已到/过去的日期，默认显示「出勤」；未来日期留空。
                      const autoPresent = !rec && d <= todayStr();
                      const shown = rec ? rec.status : (autoPresent ? '出勤' : null);
                      return (
                        <td key={d} className={`p-[2px] text-center ${weekend ? 'bg-slate-50/50' : ''}`}>
                          <button
                            type="button"
                            onClick={() => openCell(emp, d)}
                            title={rec ? `${emp.name} ${d} ${rec.status}${rec.note ? ' · ' + rec.note : ''}` : (autoPresent ? `${emp.name} ${d} 默认出勤，点击修改` : `${emp.name} ${d} 未到，点击登记`)}
                            className={`w-[26px] h-[26px] rounded-md text-[11px] font-medium flex items-center justify-center mx-auto transition ${
                              shown ? (CELL[shown] || 'bg-slate-100 text-slate-600') : 'text-slate-300 hover:bg-indigo-50 hover:text-indigo-500'
                            }`}
                          >
                            {shown ? (SHORT[shown] || shown.slice(0, 1)) : '·'}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {calRows.length === 0 && (
                  <tr>
                    <td colSpan={days.length + 1} className="py-10 text-center text-sm text-slate-400">
                      暂无成员，请先到「成员与设置」添加
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
            <span>图例：</span>
            {STATUSES.map((s) => (
              <span key={s} className="inline-flex items-center gap-1">
                <span className={`inline-flex w-5 h-5 rounded items-center justify-center text-[10px] font-medium ${CELL[s].split(' ').slice(0, 2).join(' ')}`}>{SHORT[s]}</span>
                {s}
              </span>
            ))}
            <span className="ml-auto">未登记日期（含周末）默认出勤，点击格子可修改；周末列浅灰显示</span>
          </div>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead className="bg-slate-50 border-b border-slate-100">
                <tr>
                  <th className="th">日期</th>
                  <th className="th">员工</th>
                  <th className="th">状态</th>
                  <th className="th">备注</th>
                  <th className="th text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/60">
                    <td className="td whitespace-nowrap tabular-nums">{r.date}</td>
                    <td className="td font-medium text-slate-800 whitespace-nowrap">{r.employee_name}</td>
                    <td className="td"><Badge text={r.status} /></td>
                    <td className="td text-slate-500 max-w-[320px] truncate" title={r.note}>{r.note || '—'}</td>
                    <td className="td text-right whitespace-nowrap">
                      <button className="text-indigo-600 hover:text-indigo-700 text-xs font-medium mr-3" onClick={() => openCell({ id: r.employee_id, name: r.employee_name }, r.date)}>编辑</button>
                      <button className="text-rose-500 hover:text-rose-600 text-xs font-medium" onClick={() => deleteRecord(r)}>删除</button>
                    </td>
                  </tr>
                ))}
                {records.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-sm text-slate-400">{loading ? '加载中…' : '当前筛选条件下没有考勤记录'}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <QuickModal open={quickOpen} onClose={closeQuick} employees={employees} onSaved={load} />
      <BatchModal open={batchOpen} onClose={() => setBatchOpen(false)} employees={employees} onSaved={load} />
      <EditCellModal cell={editCell} onClose={() => setEditCell(null)} onSaved={load} />
    </div>
  );
}
