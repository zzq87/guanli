import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import Modal from '../components/Modal.jsx';
import { Badge } from '../components/StatusBadge.jsx';
import { useToast } from '../components/Toast.jsx';
import { IconPlus, IconDownload } from '../components/Icons.jsx';
import { exportXlsx, downloadUrl } from '../lib/export.js';
import { todayStr, calcDays } from '../lib/date.js';

const TYPES = ['休班', '事假', '病假', '年假', '其他'];

function LeaveModal({ open, editing, employees, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ employee_id: '', type: '休班', start_date: '', end_date: '', days: 1, note: '', sync: true });
  const [saving, setSaving] = useState(false);
  const lastDates = useRef('');

  useEffect(() => {
    if (!open) return;
    lastDates.current = '';
    if (editing) {
      setForm({
        employee_id: String(editing.employee_id),
        type: editing.type,
        start_date: editing.start_date,
        end_date: editing.end_date,
        days: editing.days,
        note: editing.note || '',
        sync: true,
      });
    } else {
      const t = todayStr();
      setForm({ employee_id: employees[0] ? String(employees[0].id) : '', type: '休班', start_date: t, end_date: t, days: 1, note: '', sync: true });
    }
  }, [open, editing, employees]);

  // 用户改动起止日期时自动重算天数（编辑打开时首次不覆盖已保存的天数）
  useEffect(() => {
    const key = `${form.start_date}|${form.end_date}`;
    if (lastDates.current && lastDates.current !== key && form.start_date && form.end_date && form.start_date <= form.end_date) {
      setForm((f) => ({ ...f, days: calcDays(form.start_date, form.end_date) }));
    }
    lastDates.current = key;
  }, [form.start_date, form.end_date]);

  const submit = async () => {
    if (!form.employee_id) return toast('请选择成员', 'error');
    if (!form.start_date || !form.end_date || form.start_date > form.end_date) return toast('起止日期不正确', 'error');
    if (!(Number(form.days) > 0)) return toast('天数必须大于 0', 'error');
    setSaving(true);
    try {
      const payload = {
        employee_id: Number(form.employee_id),
        type: form.type,
        start_date: form.start_date,
        end_date: form.end_date,
        days: Number(form.days),
        note: form.note,
        sync: form.sync,
      };
      if (editing) await api.put(`/api/leaves/${editing.id}`, payload);
      else await api.post('/api/leaves', payload);
      toast(editing ? '已更新休班记录' : form.sync ? '已保存，并同步标记了对应日期的考勤' : '已保存休班记录');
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
      title={editing ? '编辑休班记录' : '新增休班记录'}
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
          <label className="label">成员</label>
          <select className="input" value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })}>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>{e.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">类型</label>
          <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            {TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">开始日期</label>
          <input type="date" className="input" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
        </div>
        <div>
          <label className="label">结束日期</label>
          <input type="date" className="input" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
        </div>
        <div>
          <label className="label">天数（自动计算，可修改）</label>
          <input type="number" step="0.5" min="0.5" className="input" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} />
        </div>
        <div>
          <label className="label">备注</label>
          <input className="input" placeholder="如：回老家 / 调休" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </div>
      </div>
      <label className="mt-4 flex items-start gap-2 text-sm text-slate-600 cursor-pointer rounded-lg bg-indigo-50/60 border border-indigo-100 p-3">
        <input type="checkbox" className="mt-0.5 accent-indigo-600" checked={form.sync} onChange={(e) => setForm({ ...form, sync: e.target.checked })} />
        <span>
          同步把这几天的考勤标记为「{form.type === '休班' ? '休班' : '请假'}」
          <span className="block text-xs text-slate-400 mt-0.5">会覆盖区间内已有考勤状态；删除这条记录时，自动标记的考勤也会一并清除。</span>
        </span>
      </label>
    </Modal>
  );
}

export default function Leave() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [list, setList] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState({ employee_id: '', type: '', start: '', end: '' });
  const [modal, setModal] = useState({ open: searchParams.get('new') === '1', editing: null });

  const closeModal = () => {
    setModal({ open: false, editing: null });
    if (searchParams.get('new')) {
      const sp = new URLSearchParams(searchParams);
      sp.delete('new');
      setSearchParams(sp, { replace: true });
    }
  };

  useEffect(() => {
    api.get('/api/employees').then(setEmployees).catch((e) => toast(e.message, 'error'));
  }, [toast]);

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.get('/api/leaves' + qs(filters));
      setList(data);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.employee_id, filters.type, filters.start, filters.end]);

  const totalDays = useMemo(() => list.reduce((s, r) => s + Number(r.days || 0), 0), [list]);

  const remove = async (r) => {
    if (!window.confirm(`确定删除 ${r.employee_name} 的「${r.type}」记录（${r.start_date} ~ ${r.end_date}）吗？\n自动标记的考勤也会一并清除。`)) return;
    try {
      await api.del(`/api/leaves/${r.id}`);
      toast('已删除休班记录');
      load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const exportCsv = () => {
    downloadUrl('/api/export/csv' + qs({ type: 'leaves', ...filters }));
    toast('已开始下载 CSV');
  };

  const exportExcel = () => {
    if (list.length === 0) return toast('当前没有可导出的记录', 'error');
    const rows = list.map((r) => ({
      员工: r.employee_name,
      类型: r.type,
      开始日期: r.start_date,
      结束日期: r.end_date,
      天数: r.days,
      备注: r.note || '',
    }));
    exportXlsx(`休班记录_${todayStr()}.xlsx`, '休班记录', rows);
    toast('已导出 Excel');
  };

  return (
    <div>
      <PageHeader title="休班记录" desc="登记谁在哪几天休班或请假；保存时可同步把对应日期的考勤标为休班 / 请假">
        <button className="btn-secondary" onClick={exportCsv}><IconDownload className="w-4 h-4" />CSV</button>
        <button className="btn-secondary" onClick={exportExcel}><IconDownload className="w-4 h-4" />Excel</button>
        <button className="btn-primary" onClick={() => setModal({ open: true, editing: null })}><IconPlus className="w-4 h-4" />新增记录</button>
      </PageHeader>

      <div className="card p-3 sm:p-3.5 mb-4 flex flex-wrap items-center gap-2.5 sm:gap-3">
        <select className="input flex-1 min-w-[110px] sm:flex-none sm:w-32" value={filters.employee_id} onChange={(e) => setFilters({ ...filters, employee_id: e.target.value })}>
          <option value="">全部成员</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>{e.name}</option>
          ))}
        </select>
        <select className="input flex-1 min-w-[110px] sm:flex-none sm:w-28" value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })}>
          <option value="">全部类型</option>
          {TYPES.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <div className="flex items-center gap-1.5 w-full sm:w-auto">
          <span className="text-xs text-slate-400 shrink-0">日期</span>
          <input type="date" className="input flex-1 min-w-0 sm:flex-none sm:w-36" value={filters.start} onChange={(e) => setFilters({ ...filters, start: e.target.value })} />
          <span className="text-xs text-slate-400 shrink-0">至</span>
          <input type="date" className="input flex-1 min-w-0 sm:flex-none sm:w-36" value={filters.end} onChange={(e) => setFilters({ ...filters, end: e.target.value })} />
        </div>
        <span className="w-full sm:w-auto sm:ml-auto text-right text-xs text-slate-400">
          {loading ? '加载中…' : `共 ${list.length} 条 · 合计 ${totalDays} 天`}
        </span>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead className="bg-slate-50 border-b border-slate-100">
              <tr>
                <th className="th">员工</th>
                <th className="th">类型</th>
                <th className="th">开始日期</th>
                <th className="th">结束日期</th>
                <th className="th">天数</th>
                <th className="th">备注</th>
                <th className="th text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/60">
                  <td className="td font-medium text-slate-800 whitespace-nowrap">
                    {r.employee_name}
                  </td>
                  <td className="td"><Badge text={r.type} kind="leave" /></td>
                  <td className="td whitespace-nowrap tabular-nums">{r.start_date}</td>
                  <td className="td whitespace-nowrap tabular-nums">{r.end_date}</td>
                  <td className="td whitespace-nowrap tabular-nums font-medium">{r.days} 天</td>
                  <td className="td text-slate-500 max-w-[260px] truncate" title={r.note}>{r.note || '—'}</td>
                  <td className="td text-right whitespace-nowrap">
                    <button className="text-indigo-600 hover:text-indigo-700 text-xs font-medium mr-3" onClick={() => setModal({ open: true, editing: r })}>编辑</button>
                    <button className="text-rose-500 hover:text-rose-600 text-xs font-medium" onClick={() => remove(r)}>删除</button>
                  </td>
                </tr>
              ))}
              {list.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-slate-400">{loading ? '加载中…' : '暂无休班记录，点击右上角「新增记录」开始登记'}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <LeaveModal
        open={modal.open}
        editing={modal.editing}
        employees={employees}
        onClose={closeModal}
        onSaved={load}
      />
    </div>
  );
}
