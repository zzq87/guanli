const ATT = {
  出勤: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  迟到: 'bg-amber-50 text-amber-700 border-amber-200',
  请假: 'bg-blue-50 text-blue-700 border-blue-200',
  休班: 'bg-violet-50 text-violet-700 border-violet-200',
};

const COMPLAINT = {
  待处理: 'bg-rose-50 text-rose-700 border-rose-200',
  处理中: 'bg-amber-50 text-amber-700 border-amber-200',
  已处理: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

const LEAVE = {
  休班: 'bg-violet-50 text-violet-700 border-violet-200',
  事假: 'bg-blue-50 text-blue-700 border-blue-200',
  病假: 'bg-rose-50 text-rose-700 border-rose-200',
  年假: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  其他: 'bg-slate-100 text-slate-600 border-slate-200',
};

const FALLBACK = 'bg-slate-100 text-slate-600 border-slate-200';

export function badgeClass(text, kind = 'att') {
  const map = kind === 'complaint' ? COMPLAINT : kind === 'leave' ? LEAVE : ATT;
  return map[text] || FALLBACK;
}

export function Badge({ text, kind = 'att', className = '' }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${badgeClass(text, kind)} ${className}`}>
      {text}
    </span>
  );
}
