import { useEffect, useState } from 'react';
import Modal from './Modal.jsx';
import { useToast } from './Toast.jsx';
import { api } from '../api.js';
import { todayStr } from '../lib/date.js';

const TABS = [
  { key: 'attendance', label: '记考勤' },
  { key: 'complaint', label: '记投诉' },
];
const ATT_STATUSES = ['出勤', '迟到', '请假', '休班'];
const LEAVE_TYPES = ['事假', '病假', '年假', '其他'];

// 首页「快速添加记录」弹窗：考勤（含请假/休班）与投诉两类，休班不另设重复入口
export default function QuickAddModal({ open, onClose, employees, onSaved }) {
  const toast = useToast();
  const [tab, setTab] = useState('attendance');
  const [saving, setSaving] = useState(false);

  const [att, setAtt] = useState({ employee_id: '', date: '', status: '迟到', leave_type: '事假', note: '' });
  const [cp, setCp] = useState({ customer_name: '', employee_id: '', happened_at: '', content: '', note: '' });

  useEffect(() => {
    if (!open) return;
    const t = todayStr();
    const first = employees[0] ? String(employees[0].id) : '';
    setTab('attendance');
    setAtt({ employee_id: first, date: t, status: '迟到', leave_type: '事假', note: '' });
    setCp({ customer_name: '', employee_id: '', happened_at: t, content: '', note: '' });
  }, [open, employees]);

  const submit = async () => {
    setSaving(true);
    try {
      if (tab === 'attendance') {
        if (!att.employee_id) throw new Error('请选择成员');
        if (!att.date) throw new Error('请选择日期');
        const payload = { employee_id: Number(att.employee_id), date: att.date, status: att.status, note: att.note };
        await api.post('/api/attendance', payload);
        // 请假/休班同时补一条 1 天休班记录，保证休班天数统计与考勤一致；sync:false 避免重复覆盖考勤
        if (att.status === '休班' || att.status === '请假') {
          await api.post('/api/leaves', {
            employee_id: payload.employee_id,
            type: att.status === '休班' ? '休班' : att.leave_type,
            start_date: att.date,
            end_date: att.date,
            days: 1,
            note: att.note,
            sync: false,
          });
        }
        toast(att.status === '休班' || att.status === '请假' ? `已保存：${att.status}（1 天）` : '已保存考勤记录');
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
          <button className="btn-primary" onClick={submit} disabled={saving} aria-busy={saving}>{saving ? '保存中…' : '保存'}</button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 mb-4">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-lg py-2 text-sm font-medium transition-colors duration-100 ${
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
                  onClick={() => setAtt({ ...att, status: s, leave_type: s === '请假' ? (LEAVE_TYPES.includes(att.leave_type) ? att.leave_type : '事假') : '事假' })}
                  className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors duration-75 active:scale-[0.98] ${
                    att.status === s ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          {att.status === '请假' && (
            <div className="sm:col-span-2">
              <label className="label">请假类型</label>
              <select className="input" value={att.leave_type} onChange={(e) => setAtt({ ...att, leave_type: e.target.value })}>
                {LEAVE_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
          )}
          <div className="sm:col-span-2">
            <label className="label">备注（可选）</label>
            <input className="input" placeholder="如：迟到 15 分钟 / 客户临时有事" value={att.note} onChange={(e) => setAtt({ ...att, note: e.target.value })} />
          </div>
          <p className="sm:col-span-2 text-xs text-slate-400">
            同一成员同一天只保留一条记录，重复登记会覆盖原记录。选「请假 / 休班」会同时计入 1 天休班天数；多天或细分假别请在「休班记录」页登记。
          </p>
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
