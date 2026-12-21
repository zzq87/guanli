import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import Modal from '../components/Modal.jsx';
import { useToast } from '../components/Toast.jsx';
import { IconPlus, IconDownload, IconUpload } from '../components/Icons.jsx';
import { downloadBlob } from '../lib/export.js';
import { todayStr } from '../lib/date.js';

function MemberModal({ open, editing, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', note: '', active: true });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) setForm({ name: editing.name, note: editing.note || '', active: !!editing.active });
    else setForm({ name: '', note: '', active: true });
  }, [open, editing]);

  const submit = async () => {
    if (!form.name.trim()) return toast('请填写姓名', 'error');
    setSaving(true);
    try {
      if (editing) await api.put(`/api/employees/${editing.id}`, form);
      else await api.post('/api/employees', form);
      toast(editing ? '已更新成员信息' : '已新增成员');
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
      title={editing ? '编辑成员' : '新增成员'}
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
          <label className="label">姓名</label>
          <input className="input" placeholder="如：张伟" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div className="col-span-1 sm:col-span-2">
          <label className="label">备注（可选）</label>
          <input className="input" placeholder="职位、联系方式等" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </div>
      </div>
      {editing && (
        <label className="mt-4 flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
          <input type="checkbox" className="accent-indigo-600" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
          启用（停用后不出现在考勤登记名单中，历史记录保留）
        </label>
      )}
    </Modal>
  );
}

export default function Settings() {
  const toast = useToast();
  const [employees, setEmployees] = useState([]);
  const [meta, setMeta] = useState(null);
  const [modal, setModal] = useState({ open: false, editing: null });
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const load = async () => {
    try {
      const [emps, m] = await Promise.all([api.get('/api/employees?all=1'), api.get('/api/meta')]);
      setEmployees(emps);
      setMeta(m);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleActive = async (emp) => {
    try {
      await api.put(`/api/employees/${emp.id}`, { active: !emp.active });
      toast(emp.active ? `已停用 ${emp.name}` : `已启用 ${emp.name}`);
      load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const remove = async (emp) => {
    if (!window.confirm(`确定删除成员「${emp.name}」吗？\n其名下的 ${emp.record_count || 0} 条考勤记录和全部休班记录会一并删除，且不可恢复。`)) return;
    try {
      await api.del(`/api/employees/${emp.id}`);
      toast('已删除成员');
      load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const backup = async () => {
    setBusy(true);
    try {
      const data = await api.get('/api/backup');
      downloadBlob(`团队台账备份_${todayStr()}.json`, new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      toast('已导出全量备份 JSON');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onPickFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data || !Array.isArray(data.employees) || !Array.isArray(data.attendance)) {
        return toast('文件不是有效的备份（缺少 employees / attendance）', 'error');
      }
      const ok = window.confirm(
        `即将用备份覆盖当前全部数据：\n成员 ${data.employees.length} 人、考勤 ${data.attendance.length} 条、休班 ${(data.leave_records || []).length} 条、投诉 ${(data.complaints || []).length} 条。\n\n当前数据将被清空，确定继续吗？`
      );
      if (!ok) return;
      const res = await api.post('/api/restore', { data });
      toast(`恢复完成：成员 ${res.counts.employees}、考勤 ${res.counts.attendance}、休班 ${res.counts.leaves}、投诉 ${res.counts.complaints}`);
      load();
    } catch (err) {
      toast(err.message === 'Unexpected token' ? '备份文件解析失败' : err.message, 'error');
    }
  };

  const resetDemo = async () => {
    if (!window.confirm('将清空现有全部数据，并重新生成一套演示数据（10 名成员、近 60 天考勤、休班与投诉示例）。\n\n确定继续吗？')) return;
    setBusy(true);
    try {
      await api.post('/api/seed/reset', {});
      toast('已重置为演示数据');
      load();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="成员与设置" desc="管理被记录的成员名单，导出备份或恢复数据">
        <button className="btn-primary" onClick={() => setModal({ open: true, editing: null })}><IconPlus className="w-4 h-4" />新增成员</button>
      </PageHeader>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="card overflow-hidden xl:col-span-2">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700">成员名单</h2>
            <span className="text-xs text-slate-400">共 {employees.length} 人</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px]">
              <thead className="bg-slate-50 border-b border-slate-100">
                <tr>
                  <th className="th">姓名</th>
                  <th className="th">备注</th>
                  <th className="th">状态</th>
                  <th className="th text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {employees.map((e) => (
                  <tr key={e.id} className={`hover:bg-slate-50/60 ${e.active ? '' : 'opacity-60'}`}>
                    <td className="td font-medium text-slate-800 whitespace-nowrap">{e.name}</td>
                    <td className="td text-slate-500 max-w-[180px] truncate" title={e.note}>{e.note || '—'}</td>
                    <td className="td">
                      {e.active ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />启用中</span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-400"><span className="w-1.5 h-1.5 rounded-full bg-slate-300" />已停用</span>
                      )}
                    </td>
                    <td className="td text-right whitespace-nowrap">
                      <button className="text-indigo-600 hover:text-indigo-700 text-xs font-medium mr-3" onClick={() => setModal({ open: true, editing: e })}>编辑</button>
                      <button className="text-slate-500 hover:text-slate-700 text-xs font-medium mr-3" onClick={() => toggleActive(e)}>{e.active ? '停用' : '启用'}</button>
                      <button className="text-rose-500 hover:text-rose-600 text-xs font-medium" onClick={() => remove(e)}>删除</button>
                    </td>
                  </tr>
                ))}
                {employees.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-sm text-slate-400">还没有成员，点击右上角「新增成员」添加</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card p-4">
            <h2 className="text-sm font-semibold text-slate-700 mb-3">数据概览</h2>
            <div className="grid grid-cols-2 gap-3">
              {meta &&
                [
                  ['成员', meta.counts.employees, '人'],
                  ['考勤记录', meta.counts.attendance, '条'],
                  ['休班记录', meta.counts.leaves, '条'],
                  ['投诉记录', meta.counts.complaints, '条'],
                ].map(([label, value, unit]) => (
                  <div key={label} className="rounded-xl bg-slate-50 px-3 py-2.5">
                    <div className="text-xs text-slate-500">{label}</div>
                    <div className="mt-0.5 text-lg font-semibold text-slate-800 tabular-nums">
                      {value}
                      <span className="ml-1 text-[11px] font-normal text-slate-400">{unit}</span>
                    </div>
                  </div>
                ))}
            </div>
            <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2.5">
              <div className="text-xs text-slate-500 mb-0.5">数据文件路径</div>
              <div className="text-[11px] text-slate-600 break-all font-mono leading-relaxed">{meta ? meta.db_path : '—'}</div>
              <div className="text-[11px] text-slate-400 mt-1">复制该文件即可手动备份；也可以直接用下面的按钮导出。</div>
            </div>
          </div>

          <div className="card p-4">
            <h2 className="text-sm font-semibold text-slate-700 mb-3">备份与恢复</h2>
            <div className="flex flex-col gap-2">
              <button className="btn-secondary justify-start" onClick={backup} disabled={busy}>
                <IconDownload className="w-4 h-4" />导出全量备份（JSON）
              </button>
              <button className="btn-secondary justify-start" onClick={() => fileRef.current && fileRef.current.click()} disabled={busy}>
                <IconUpload className="w-4 h-4" />从备份文件恢复
              </button>
              <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={onPickFile} />
              <button className="btn-danger justify-start" onClick={resetDemo} disabled={busy}>
                重置为演示数据
              </button>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
              恢复会用备份内容覆盖当前全部数据，操作前会有二次确认；各页面的「导出 CSV / Excel」只导出当前筛选结果。
            </p>
          </div>
        </div>
      </div>

      <MemberModal open={modal.open} editing={modal.editing} onClose={() => setModal({ open: false, editing: null })} onSaved={load} />
    </div>
  );
}
