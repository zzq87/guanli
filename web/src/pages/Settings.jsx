import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import Modal from '../components/Modal.jsx';
import { useToast } from '../components/Toast.jsx';
import { IconPlus, IconDownload, IconUpload } from '../components/Icons.jsx';
import { downloadBlob } from '../lib/export.js';
import { todayStr } from '../lib/date.js';

const SENSITIVE_FIELDS = [
  { key: 'phone', label: '手机号', masked: 'phone_masked' },
  { key: 'address', label: '家庭住址', masked: 'address_masked' },
  { key: 'id_number', label: '身份证号', masked: 'id_number_masked' },
  { key: 'emergency_phone', label: '紧急联系人电话', masked: 'emergency_phone_masked' },
];

const emptySensitive = () => ({ phone: '', address: '', id_number: '', emergency_phone: '' });
const emptyFlags = () => ({ phone: false, address: false, id_number: false, emergency_phone: false });

function SectionTitle({ children }) {
  return (
    <div className="text-xs font-semibold text-slate-700 mb-2.5 pb-1.5 border-b border-slate-100">
      {children}
    </div>
  );
}

function humanSize(size) {
  if (size == null) return '—';
  if (typeof size === 'string') return size;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function MemberModal({ open, editing, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', employee_no: '', note: '', active: true, hire_date: '', leave_date: '' });
  const [sensitive, setSensitive] = useState(emptySensitive);
  const [dirty, setDirty] = useState(emptyFlags);
  const [revealed, setRevealed] = useState(emptyFlags);
  const [saving, setSaving] = useState(false);
  const timersRef = useRef({});

  const clearTimers = () => {
    Object.values(timersRef.current).forEach((t) => clearTimeout(t));
    timersRef.current = {};
  };

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({
        name: editing.name || '',
        employee_no: editing.employee_no || '',
        note: editing.note || '',
        active: !!editing.active,
        hire_date: editing.hire_date || '',
        leave_date: editing.leave_date || '',
      });
    } else {
      setForm({ name: '', employee_no: '', note: '', active: true, hire_date: '', leave_date: '' });
    }
    setSensitive(emptySensitive());
    setDirty(emptyFlags());
    setRevealed(emptyFlags());
    clearTimers();
  }, [open, editing]);

  useEffect(() => {
    if (!open) clearTimers();
    return () => clearTimers();
  }, [open]);

  // 显示明文：调用后端按需查看，明文填入输入框，30 秒后自动清空，并留下审计记录
  const reveal = async (field) => {
    if (!editing) return;
    try {
      const data = await api.get(`/api/employees/${editing.id}/reveal?fields=${encodeURIComponent(field.key)}`);
      const value = data && data[field.key] != null ? data[field.key] : '';
      setSensitive((s) => ({ ...s, [field.key]: value }));
      setRevealed((r) => ({ ...r, [field.key]: true }));
      clearTimeout(timersRef.current[field.key]);
      timersRef.current[field.key] = setTimeout(() => {
        setSensitive((s) => ({ ...s, [field.key]: '' }));
        setRevealed((r) => ({ ...r, [field.key]: false }));
      }, 30000);
      toast('已显示，30 秒后自动清空', 'success');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  // 用户手动编辑敏感字段：视作新值，取消自动清空
  const changeSensitive = (key, value) => {
    clearTimeout(timersRef.current[key]);
    setSensitive((s) => ({ ...s, [key]: value }));
    setDirty((d) => ({ ...d, [key]: true }));
    setRevealed((r) => ({ ...r, [key]: false }));
  };

  const submit = async () => {
    if (!form.name.trim()) return toast('请填写姓名', 'error');
    if (form.hire_date && form.leave_date && form.leave_date < form.hire_date) {
      return toast('离职日期不能早于入职日期', 'error');
    }
    const body = {
      name: form.name.trim(),
      employee_no: form.employee_no.trim(),
      note: form.note,
      active: form.active,
      hire_date: form.hire_date,
      leave_date: form.leave_date,
    };
    // 只提交用户实际填写的新值；留空表示不修改
    SENSITIVE_FIELDS.forEach(({ key }) => {
      if (dirty[key] && sensitive[key] !== '') body[key] = sensitive[key];
    });
    setSaving(true);
    try {
      if (editing) await api.put(`/api/employees/${editing.id}`, body);
      else await api.post('/api/employees', body);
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
      width="max-w-2xl"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>取消</button>
          <button className="btn-primary" onClick={submit} disabled={saving}>{saving ? '保存中…' : '保存'}</button>
        </>
      }
    >
      <div className="space-y-5">
        {/* 第一段：基本信息 */}
        <section>
          <SectionTitle>基本信息</SectionTitle>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label className="label">姓名 <span className="text-rose-500">*</span></label>
              <input className="input" placeholder="如：张伟" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="label">工号</label>
              <input className="input" placeholder="如：A001" value={form.employee_no} onChange={(e) => setForm({ ...form, employee_no: e.target.value })} />
            </div>
            <div className="col-span-1 sm:col-span-2">
              <label className="label">备注（可选）</label>
              <input className="input" placeholder="职位、联系方式等" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </div>
            <div className="col-span-1 sm:col-span-2">
              <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
                <input type="checkbox" className="accent-indigo-600" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
                启用（停用后不出现在考勤登记名单中，历史记录保留）
              </label>
            </div>
          </div>
        </section>

        {/* 第二段：证件与联系 */}
        <section>
          <SectionTitle>证件与联系</SectionTitle>
          <div className="mb-3 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-[11px] leading-relaxed text-amber-800">
            敏感信息以加密方式存储，列表仅显示脱敏值。点击「显示」可查看明文，查看行为会被记录到审计日志；明文仅展示 30 秒后自动清空。留空表示不修改。
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            {SENSITIVE_FIELDS.map((field) => {
              const canReveal = editing && editing[field.masked];
              return (
                <div key={field.key}>
                  <div className="flex items-center justify-between gap-2">
                    <label className="label mb-0">{field.label}</label>
                    {canReveal && !revealed[field.key] && (
                      <button type="button" className="text-[11px] font-medium text-indigo-600 hover:text-indigo-700" onClick={() => reveal(field)}>
                        显示
                      </button>
                    )}
                    {revealed[field.key] && (
                      <span className="text-[11px] text-amber-700 font-medium">30 秒后清空</span>
                    )}
                  </div>
                  <input
                    type="text"
                    className="input"
                    placeholder={editing ? '已保存，留空表示不修改' : '选填'}
                    value={sensitive[field.key]}
                    onChange={(e) => changeSensitive(field.key, e.target.value)}
                  />
                  {canReveal && !revealed[field.key] && (
                    <div className="mt-1 text-[11px] text-slate-400 font-mono truncate" title={editing[field.masked]}>{editing[field.masked]}</div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* 第三段：在职信息 */}
        <section>
          <SectionTitle>在职信息</SectionTitle>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label className="label">入职日期</label>
              <input type="date" className="input" value={form.hire_date} onChange={(e) => setForm({ ...form, hire_date: e.target.value })} />
            </div>
            <div>
              <label className="label">离职日期</label>
              <input type="date" className="input" value={form.leave_date} onChange={(e) => setForm({ ...form, leave_date: e.target.value })} />
            </div>
          </div>
        </section>
      </div>
    </Modal>
  );
}

export default function Settings() {
  const toast = useToast();
  const [tab, setTab] = useState('roster');
  const [employees, setEmployees] = useState([]);
  const [meta, setMeta] = useState(null);
  const [modal, setModal] = useState({ open: false, editing: null });
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const empFileRef = useRef(null);

  const [backups, setBackups] = useState({ list: [], settings: { auto_backup: false, retention: 7 } });
  const [backupSettings, setBackupSettings] = useState({ auto_backup: false, retention: 7 });
  const [savingSettings, setSavingSettings] = useState(false);
  const [audit, setAudit] = useState([]);
  const [accountName, setAccountName] = useState('');
  const [newAccountName, setNewAccountName] = useState('');
  const [accountPassword, setAccountPassword] = useState('');

  const load = async () => {
    try {
      const [emps, m] = await Promise.all([api.get('/api/employees?all=1'), api.get('/api/meta')]);
      setEmployees(emps);
      setMeta(m);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const loadBackups = async () => {
    try {
      const data = await api.get('/api/backups');
      setBackups(data);
      if (data && data.settings) {
        setBackupSettings({
          auto_backup: !!data.settings.auto_backup,
          retention: data.settings.retention || 7,
        });
      }
    } catch {
      // 后端备份接口未就绪时静默处理，不影响页面渲染
    }
  };

  const loadAudit = async () => {
    try {
      setAudit(await api.get('/api/audit'));
    } catch {
      // 后端审计接口未就绪时静默处理
    }
  };

  const saveAccountName = async () => {
    if (!newAccountName.trim()) return toast('请输入新账号名', 'error');
    if (!accountPassword) return toast('请输入当前密码', 'error');
    setBusy(true);
    try {
      const r = await api.put('/api/auth/username', { username: newAccountName.trim(), password: accountPassword });
      setAccountName(r.username);
      setNewAccountName('');
      setAccountPassword('');
      toast('账号名已修改');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    load();
    loadBackups();
    loadAudit();
    api.get('/api/auth/status').then((s) => setAccountName(s && s.username ? s.username : '')).catch(() => {});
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

  // 原有：导出全量 JSON 备份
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

  // 原有：从 JSON 备份恢复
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

  // 仅备份员工资料
  const backupEmployees = async () => {
    setBusy(true);
    try {
      const data = await api.get('/api/backup/employees');
      downloadBlob(`员工资料备份_${todayStr()}.json`, new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      toast(`已导出员工资料（${data.employees.length} 人）`);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onPickEmployeeFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.employees)) {
        return toast('文件不是有效的员工资料备份', 'error');
      }
      if (!window.confirm(
        `将按编号导入 ${data.employees.length} 位员工资料：\n已有编号 → 覆盖该员工资料；新编号 → 新增员工。\n不会删除现有员工，也不会改动考勤、休班、投诉记录。\n\n确定继续吗？`
      )) return;
      const res = await api.post('/api/restore/employees', { data });
      toast(`员工资料导入完成：新增 ${res.added}、更新 ${res.updated}`);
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

  // 新增：自动备份设置
  const saveBackupSettings = async () => {
    const retention = Number(backupSettings.retention);
    if (!Number.isInteger(retention) || retention < 1 || retention > 50) {
      return toast('保留份数需为 1~50 的整数', 'error');
    }
    setSavingSettings(true);
    try {
      await api.post('/api/backups/settings', { auto_backup: !!backupSettings.auto_backup, retention });
      toast('备份设置已保存');
      loadBackups();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  // 新增：立即备份
  const doBackup = async () => {
    setBusy(true);
    try {
      await api.post('/api/backups');
      toast('已创建备份');
      loadBackups();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  // 新增：回滚备份（二次确认）
  const restoreBackup = async (name) => {
    if (!window.confirm(`确定回滚到备份「${name}」吗？\n当前数据将被该备份覆盖，且不可撤销。`)) return;
    try {
      await api.post(`/api/backups/${encodeURIComponent(name)}/restore`);
      toast('已回滚到所选备份');
      loadBackups();
      load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <div>
      <PageHeader title="成员与设置" desc="管理成员名册、数据备份与系统安全设置">
        {tab === 'roster' && (
          <button className="btn-primary" onClick={() => setModal({ open: true, editing: null })}>
            <IconPlus className="w-4 h-4" />新增成员
          </button>
        )}
      </PageHeader>

      {/* 双 Tab */}
      <div className="flex items-center gap-1 border-b border-slate-200 mb-4">
        {[
          ['roster', '成员名册'],
          ['system', '系统设置'],
        ].map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`relative px-4 py-2.5 text-sm font-medium transition-colors ${
              tab === key ? 'text-indigo-700' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {label}
            {tab === key && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-indigo-600" />}
          </button>
        ))}
      </div>

      {tab === 'roster' ? (
        <div>
          <div className="card overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-700">成员名单</h2>
              <span className="text-xs text-slate-400">共 {employees.length} 人</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px]">
                <thead className="bg-slate-50 border-b border-slate-100">
                  <tr>
                    <th className="th">姓名</th>
                    <th className="th">工号</th>
                    <th className="th">手机（脱敏）</th>
                    <th className="th">状态</th>
                    <th className="th text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.map((e) => (
                    <tr
                      key={e.id}
                      className={`hover:bg-slate-50/60 cursor-pointer ${e.active ? '' : 'opacity-60'}`}
                      onClick={() => setModal({ open: true, editing: e })}
                    >
                      <td className="td font-medium text-slate-800 whitespace-nowrap">{e.name}</td>
                      <td className="td text-slate-500 whitespace-nowrap">{e.employee_no || '—'}</td>
                      <td className="td text-slate-500 whitespace-nowrap font-mono text-xs">{e.phone_masked || '—'}</td>
                      <td className="td">
                        {e.active ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />启用中</span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-slate-400"><span className="w-1.5 h-1.5 rounded-full bg-slate-300" />已停用</span>
                        )}
                      </td>
                      <td className="td text-right whitespace-nowrap" onClick={(ev) => ev.stopPropagation()}>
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
          <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
            提示：证件与联系方式仅以脱敏形式展示；如需查看明文，请在编辑中点击字段旁的「显示」，查看行为会被记录到审计日志。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="space-y-4">
            {/* 账号安全 */}
            <div className="card p-4">
              <h2 className="text-sm font-semibold text-slate-700 mb-3">账号安全</h2>
              <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-500 mb-3">
                当前账号：<span className="font-semibold text-slate-800">{accountName || '—'}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label">新账号名</label>
                  <input className="input" placeholder="输入新账号名" value={newAccountName} onChange={(e) => setNewAccountName(e.target.value)} />
                </div>
                <div>
                  <label className="label">当前密码</label>
                  <input type="password" className="input" autoComplete="current-password" placeholder="验证后生效" value={accountPassword} onChange={(e) => setAccountPassword(e.target.value)} />
                </div>
              </div>
              <button className="btn-secondary mt-3" onClick={saveAccountName} disabled={busy}>修改账号名</button>
              <p className="mt-2 text-[11px] text-slate-400">仅改账号名，密码不变。忘记密码仍需在本机清空数据重来。</p>
            </div>

            {/* 数据概览 */}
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
              </div>
            </div>

            {/* 备份设置 */}
            <div className="card p-4">
              <h2 className="text-sm font-semibold text-slate-700 mb-3">备份设置</h2>
              <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-indigo-600"
                  checked={backupSettings.auto_backup}
                  onChange={(e) => setBackupSettings((s) => ({ ...s, auto_backup: e.target.checked }))}
                />
                开启自动备份
              </label>
              <div className="mt-3">
                <label className="label">保留份数（1~50）</label>
                <input
                  type="number"
                  min="1"
                  max="50"
                  className="input max-w-[160px]"
                  value={backupSettings.retention}
                  onChange={(e) => setBackupSettings((s) => ({ ...s, retention: e.target.value }))}
                />
              </div>
              <button className="btn-primary mt-3" onClick={saveBackupSettings} disabled={savingSettings}>
                {savingSettings ? '保存中…' : '保存设置'}
              </button>
            </div>

            {/* 仅员工资料备份与恢复 */}
            <div className="card p-4">
              <h2 className="text-sm font-semibold text-slate-700 mb-3">员工资料单独备份</h2>
              <div className="flex flex-col gap-2">
                <button className="btn-secondary justify-start" onClick={backupEmployees} disabled={busy}>
                  <IconDownload className="w-4 h-4" />导出员工资料（JSON）
                </button>
                <button className="btn-secondary justify-start" onClick={() => empFileRef.current && empFileRef.current.click()} disabled={busy}>
                  <IconUpload className="w-4 h-4" />导入员工资料备份
                </button>
                <input ref={empFileRef} type="file" accept=".json,application/json" className="hidden" onChange={onPickEmployeeFile} />
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
                仅含成员名册（含手机号、身份证等密文），不含考勤/休班/投诉；恢复按员工编号合并，不删除员工、不动其他记录。密文需在同一账号密码体系下才能解开。
              </p>
            </div>

            {/* 原有：全量备份与恢复 */}
            <div className="card p-4">
              <h2 className="text-sm font-semibold text-slate-700 mb-3">全量备份与恢复</h2>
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

          <div className="space-y-4">
            {/* 备份列表 */}
            <div className="card overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-700">备份列表</h2>
                <button className="btn-secondary btn-sm" onClick={doBackup} disabled={busy}>立即备份</button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[440px]">
                  <thead className="bg-slate-50 border-b border-slate-100">
                    <tr>
                      <th className="th">备份文件</th>
                      <th className="th">创建时间</th>
                      <th className="th">大小</th>
                      <th className="th text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {backups.list.map((b) => (
                      <tr key={b.name}>
                        <td className="td text-xs text-slate-700 font-mono max-w-[180px] truncate" title={b.name}>{b.name}</td>
                        <td className="td text-xs text-slate-500 whitespace-nowrap">{b.created_at || '—'}</td>
                        <td className="td text-xs text-slate-500 whitespace-nowrap">{humanSize(b.size)}</td>
                        <td className="td text-right whitespace-nowrap">
                          <button className="text-rose-600 hover:text-rose-700 text-xs font-medium" onClick={() => restoreBackup(b.name)}>回滚</button>
                        </td>
                      </tr>
                    ))}
                    {backups.list.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-10 text-center text-sm text-slate-400">暂无备份，点击「立即备份」创建</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 审计日志 */}
            <div className="card overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-700">查看日志</h2>
                <button className="text-xs text-indigo-600 hover:text-indigo-700" onClick={loadAudit}>刷新</button>
              </div>
              <div className="overflow-x-auto max-h-[320px] overflow-y-auto">
                <table className="w-full min-w-[440px]">
                  <thead className="bg-slate-50 border-b border-slate-100 sticky top-0">
                    <tr>
                      <th className="th">时间</th>
                      <th className="th">事件</th>
                      <th className="th">字段</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {audit.slice(0, 50).map((a, i) => (
                      <tr key={`${a.at || ''}-${i}`}>
                        <td className="td text-xs text-slate-500 whitespace-nowrap">{a.at || '—'}</td>
                        <td className="td text-xs text-slate-700">{a.event || '—'}</td>
                        <td className="td text-xs text-slate-500">{a.field || '—'}</td>
                      </tr>
                    ))}
                    {audit.length === 0 && (
                      <tr>
                        <td colSpan={3} className="py-10 text-center text-sm text-slate-400">暂无审计记录</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <p className="px-4 py-2.5 text-[11px] text-slate-400 border-t border-slate-100">
                日志仅记录操作事件（时间 / 事件 / 字段），不包含明文数据。
              </p>
            </div>
          </div>
        </div>
      )}

      <MemberModal
        open={modal.open}
        editing={modal.editing}
        onClose={() => setModal({ open: false, editing: null })}
        onSaved={load}
      />
    </div>
  );
}
