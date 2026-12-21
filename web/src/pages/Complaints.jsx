import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import Modal from '../components/Modal.jsx';
import { useToast } from '../components/Toast.jsx';
import { IconPlus, IconDownload } from '../components/Icons.jsx';
import { exportXlsx, downloadUrl } from '../lib/export.js';
import { todayStr } from '../lib/date.js';

function ComplaintModal({ open, editing, employees, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ customer_name: '', employee_id: '', happened_at: '', content: '', note: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({
        customer_name: editing.customer_name || '',
        employee_id: editing.employee_id ? String(editing.employee_id) : '',
        happened_at: editing.happened_at || todayStr(),
        content: editing.content || '',
        note: editing.note || '',
      });
    } else {
      setForm({ customer_name: '', employee_id: '', happened_at: todayStr(), content: '', note: '' });
    }
  }, [open, editing]);

  const submit = async () => {
    if (!form.content.trim()) return toast('请填写投诉事由', 'error');
    setSaving(true);
    try {
      const payload = { ...form, employee_id: form.employee_id ? Number(form.employee_id) : null };
      if (editing) await api.put(`/api/complaints/${editing.id}`, payload);
      else await api.post('/api/complaints', payload);
      toast(editing ? '已更新投诉记录' : '已新增投诉记录');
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
      title={editing ? '编辑客户投诉' : '新增客户投诉'}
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
          <label className="label">投诉客户</label>
          <input className="input" placeholder="如：王先生 / 某公司-李经理" value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} />
        </div>
        <div>
          <label className="label">被投诉员工</label>
          <select className="input" value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })}>
            <option value="">未指定 / 不明确</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>{e.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">日期</label>
          <input type="date" className="input" value={form.happened_at} onChange={(e) => setForm({ ...form, happened_at: e.target.value })} />
        </div>
        <div className="col-span-1 sm:col-span-2">
          <label className="label">事由</label>
          <textarea rows={4} className="input resize-y" placeholder="客户投诉的具体事由" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} />
        </div>
        <div className="col-span-1 sm:col-span-2">
          <label className="label">备注（可选）</label>
          <textarea rows={2} className="input resize-y" placeholder="处理情况、补充说明等" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </div>
      </div>
    </Modal>
  );
}

export default function Complaints() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [list, setList] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState({ employee_id: searchParams.get('employee_id') || '', start: '', end: '', q: '' });
  const [qInput, setQInput] = useState('');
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
    api.get('/api/employees?all=1').then(setEmployees).catch((e) => toast(e.message, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.get('/api/complaints' + qs(filters));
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
  }, [filters.employee_id, filters.start, filters.end, filters.q]);

  const remove = async (r) => {
    if (!window.confirm(`确定删除 ${r.customer_name || '该客户'} 对 ${r.employee_name || '员工'} 的投诉记录吗？`)) return;
    try {
      await api.del(`/api/complaints/${r.id}`);
      toast('已删除投诉记录');
      load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const exportCsv = () => {
    downloadUrl('/api/export/csv' + qs({ type: 'complaints', ...filters }));
    toast('已开始下载 CSV');
  };

  const exportExcel = () => {
    if (list.length === 0) return toast('当前没有可导出的记录', 'error');
    const rows = list.map((r) => ({
      投诉客户: r.customer_name || '',
      被投诉员工: r.employee_name || '',
      投诉日期: r.happened_at,
      事由: r.content || '',
      备注: r.note || '',
    }));
    exportXlsx(`客户投诉记录_${todayStr()}.xlsx`, '客户投诉记录', rows);
    toast('已导出 Excel');
  };

  const applySearch = () => setFilters((f) => ({ ...f, q: qInput.trim() }));

  return (
    <div>
      <PageHeader title="投诉记录" desc="记录客户对员工的投诉：哪位客户、投诉了哪位员工、日期、事由和备注">
        <button className="btn-secondary" onClick={exportCsv}><IconDownload className="w-4 h-4" />CSV</button>
        <button className="btn-secondary" onClick={exportExcel}><IconDownload className="w-4 h-4" />Excel</button>
        <button className="btn-primary" onClick={() => setModal({ open: true, editing: null })}><IconPlus className="w-4 h-4" />新增投诉</button>
      </PageHeader>

      <div className="card p-3 sm:p-3.5 mb-4 flex flex-wrap items-center gap-2.5 sm:gap-3">
        <select className="input flex-1 min-w-[110px] sm:flex-none sm:w-32" value={filters.employee_id} onChange={(e) => setFilters({ ...filters, employee_id: e.target.value })}>
          <option value="">全部员工</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>{e.name}</option>
          ))}
        </select>
        <div className="flex items-center gap-1.5 w-full sm:w-auto">
          <span className="text-xs text-slate-400 shrink-0">日期</span>
          <input type="date" className="input flex-1 min-w-0 sm:flex-none sm:w-36" value={filters.start} onChange={(e) => setFilters({ ...filters, start: e.target.value })} />
          <span className="text-xs text-slate-400 shrink-0">至</span>
          <input type="date" className="input flex-1 min-w-0 sm:flex-none sm:w-36" value={filters.end} onChange={(e) => setFilters({ ...filters, end: e.target.value })} />
        </div>
        <div className="flex items-center gap-1.5 w-full sm:w-auto">
          <input
            className="input flex-1 min-w-0 sm:flex-none sm:w-56"
            placeholder="搜索客户 / 员工 / 事由 / 备注"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && applySearch()}
          />
          <button className="btn-secondary btn-sm shrink-0" onClick={applySearch}>搜索</button>
          {filters.q && (
            <button
              className="text-xs text-slate-400 hover:text-slate-600 shrink-0"
              onClick={() => {
                setQInput('');
                setFilters({ ...filters, q: '' });
              }}
            >
              清除
            </button>
          )}
        </div>
        <span className="w-full sm:w-auto sm:ml-auto text-right text-xs text-slate-400">{loading ? '加载中…' : `共 ${list.length} 条`}</span>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] table-fixed">
            <thead className="bg-slate-50 border-b border-slate-100">
              <tr>
                <th className="th w-28">日期</th>
                <th className="th w-40">投诉客户</th>
                <th className="th w-32">被投诉员工</th>
                <th className="th">事由</th>
                <th className="th w-48">备注</th>
                <th className="th w-24 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/60 align-top">
                  <td className="td whitespace-nowrap tabular-nums">{r.happened_at}</td>
                  <td className="td text-slate-700">{r.customer_name || <span className="text-slate-400">—</span>}</td>
                  <td className="td whitespace-nowrap">
                    {r.employee_name ? (
                      <>
                        <span className="font-medium text-slate-800">{r.employee_name}</span>
                      </>
                    ) : (
                      <span className="text-slate-400">未指定</span>
                    )}
                  </td>
                  <td className="td text-slate-700 leading-relaxed whitespace-pre-wrap break-words">{r.content}</td>
                  <td className="td text-slate-500 leading-relaxed whitespace-pre-wrap break-words">{r.note || <span className="text-slate-300">—</span>}</td>
                  <td className="td text-right whitespace-nowrap">
                    <button className="text-indigo-600 hover:text-indigo-700 text-xs font-medium mr-3" onClick={() => setModal({ open: true, editing: r })}>编辑</button>
                    <button className="text-rose-500 hover:text-rose-600 text-xs font-medium" onClick={() => remove(r)}>删除</button>
                  </td>
                </tr>
              ))}
              {list.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-slate-400">{loading ? '加载中…' : '暂无投诉记录，点击右上角「新增投诉」登记客户投诉'}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ComplaintModal
        open={modal.open}
        editing={modal.editing}
        employees={employees}
        onClose={closeModal}
        onSaved={load}
      />
    </div>
  );
}
