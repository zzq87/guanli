import { useEffect, useRef, useState } from 'react';
import Modal from './Modal.jsx';
import { useToast } from './Toast.jsx';
import { api } from '../api.js';
import { todayStr, calcDays } from '../lib/date.js';

const TABS = [
  { key: 'attendance', label: '记考勤' },
  { key: 'leave', label: '记休班' },
  { key: 'complaint', label: '记投诉' },
];
const ATT_STATUSES = ['出勤', '迟到', '请假', '休班'];
const LEAVE_TYPES = ['休班', '事假', '病假', '年假', '其他'];

// 首页「快速添加记录」弹窗：不跳页，直接在当前页登记考勤 / 休班 / 投诉
export default function QuickAddModal({ open, onClose, employees, onSaved }) {
  const toast = useToast();
  const [tab, setTab] = useState('attendance');
  const [saving, setSaving] = useState(false);

  const [att, setAtt] = useState({ employee_id: '', date: '', status: '出勤', note: '' });
  const [lv, setLv] = useState({ employee_id: '', type: '休班', start_date: '', end_date: '', days: 1, note: '', sync: true });
  const [cp, setCp] = useState({ customer_name: '', employee_id: '', happened_at: '', content: '', note: '' });
  const lastDates = useRef('');

  useEffect(() => {
    if (!open) return;
    const t = todayStr();
    const first = employees[0] ? String(employees[0].id) : '';
    setTab('attendance');
    setAtt({ employee_id: first, date: t, status: '出勤', note: '' });
    lastDates.current = '';
    setLv({ employee_id: first, type: '休班', start_date: t, end_date: t, days: 1, note: '', sync: true });
    setCp({ customer_name: '', employee_id: '', happened_at: t, content: '', note: '' });
  }, [open, employees]);

  // 休班：用户改动起止日期时自动重算天数
  useEffect(() => {
    const key = `${lv.start_date}|${lv.end_date}`;
    if (lastDates.current && lastDates.current !== key && lv.start_date && lv.end_date && lv.start_date <= lv.end_date) {
      setLv((f) => ({ ...f, days: calcDays(lv.start_date, lv.end_date) }));
    }
    lastDates.current = key;
  }, [lv.start_date, lv.end_date]);

  const submit = async () => {
    setSaving(true);
    try {
      if (tab === 'attendance') {
        if (!att.employee_id) throw new Error('请选择成员');
        if (!att.date) throw new Error('请选择日期');
        await api.post('/api/attendance', { ...att, employee_id: Number(att.employee_id) });
        toast('已保存考勤记录');
      } else if (tab === 'leave') {
        if (!lv.employee_id) throw new Error('请选择成员');
        if (!lv.start_date || !lv.end_date || lv.start_date > lv.end_date) throw new Error('起止日期不正确');
        if (!(Number(lv.days) > 0)) throw new Error('天数必须大于 0');
        await api.post('/api/leaves', { ...lv, employee_id: Number(lv.employee_id), days: Number(lv.days) });
        toast(lv.sync ? '已保存休班记录，并同步标记了对应日期的考勤' : '已保存休班记录');
      } else {
        if (!cp.content.trim()) throw new Error('请填写投诉事由');
        await api.post('/api/complaints', { ...cp, employee_id: cp.employee_id ? Number(cp.employee_id) : null });
        toast('已保存客户投诉记录');
      }
      onSaved();
      onClose();
    } catch (e) {
      toast(e.message || '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title="快速添加记录"
      onClose={onClose}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>取消</button>
          <button className="btn-primary" onClick={submit} disabled={saving}>{saving ? '保存中…' : '保存'}</button>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 mb-4">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-lg py-2 text-sm font-medium transition ${
              tab === t.key ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'attendance' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
          <div>
            <label className="label">日期</label>
            <input type="date" className="input" value={att.date} onChange={(e) => setAtt({ ...att, date: e.target.value })} />
          </div>
          <div>
            <label className="label">成员</label>
            <select className="input" value={att.employee_id} onChange={(e) => setAtt({ ...att, employee_id: e.target.value })}>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.name}</option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label">状态</label>
            <div className="flex flex-wrap gap-2">
              {ATT_STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setAtt({ ...att, status: s })}
                  className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition ${
                    att.status === s ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="label">备注（可选）</label>
            <input className="input" placeholder="如：迟到 15 分钟 / 客户临时有事" value={att.note} onChange={(e) => setAtt({ ...att, note: e.target.value })} />
          </div>
          <p className="sm:col-span-2 text-xs text-slate-400">同一成员同一天只保留一条记录，重复登记会覆盖原记录。</p>
        </div>
      )}

      {tab === 'leave' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
          <div>
            <label className="label">成员</label>
            <select className="input" value={lv.employee_id} onChange={(e) => setLv({ ...lv, employee_id: e.target.value })}>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">类型</label>
            <select className="input" value={lv.type} onChange={(e) => setLv({ ...lv, type: e.target.value })}>
              {LEAVE_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">开始日期</label>
            <input type="date" className="input" value={lv.start_date} onChange={(e) => setLv({ ...lv, start_date: e.target.value })} />
          </div>
          <div>
            <label className="label">结束日期</label>
            <input type="date" className="input" value={lv.end_date} onChange={(e) => setLv({ ...lv, end_date: e.target.value })} />
          </div>
          <div>
            <label className="label">天数（自动计算，可修改）</label>
            <input type="number" step="0.5" min="0.5" className="input" value={lv.days} onChange={(e) => setLv({ ...lv, days: e.target.value })} />
          </div>
          <div>
            <label className="label">备注</label>
            <input className="input" placeholder="如：回老家 / 调休" value={lv.note} onChange={(e) => setLv({ ...lv, note: e.target.value })} />
          </div>
          <label className="sm:col-span-2 flex items-start gap-2 text-sm text-slate-600 cursor-pointer rounded-lg bg-indigo-50/60 border border-indigo-100 p-3">
            <input type="checkbox" className="mt-0.5 accent-indigo-600" checked={lv.sync} onChange={(e) => setLv({ ...lv, sync: e.target.checked })} />
            <span>
              同步把这几天的考勤标记为「{lv.type === '休班' ? '休班' : '请假'}」
              <span className="block text-xs text-slate-400 mt-0.5">会覆盖区间内已有考勤状态；删除这条记录时，自动标记的考勤也会一并清除。</span>
            </span>
          </label>
        </div>
      )}

      {tab === 'complaint' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
          <div>
            <label className="label">投诉客户</label>
            <input className="input" placeholder="如：王先生 / 某公司-李经理" value={cp.customer_name} onChange={(e) => setCp({ ...cp, customer_name: e.target.value })} />
          </div>
          <div>
            <label className="label">被投诉员工</label>
            <select className="input" value={cp.employee_id} onChange={(e) => setCp({ ...cp, employee_id: e.target.value })}>
              <option value="">未指定 / 不明确</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">日期</label>
            <input type="date" className="input" value={cp.happened_at} onChange={(e) => setCp({ ...cp, happened_at: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">事由</label>
            <textarea rows={3} className="input resize-y" placeholder="客户投诉的具体事由" value={cp.content} onChange={(e) => setCp({ ...cp, content: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">备注（可选）</label>
            <textarea rows={2} className="input resize-y" placeholder="处理情况、补充说明等" value={cp.note} onChange={(e) => setCp({ ...cp, note: e.target.value })} />
          </div>
        </div>
      )}
    </Modal>
  );
}
