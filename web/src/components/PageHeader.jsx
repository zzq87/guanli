export default function PageHeader({ title, desc, children }) {
  return (
    <div className="flex flex-col gap-3 mb-4 sm:mb-5 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-lg sm:text-xl font-semibold text-slate-800 tracking-tight">{title}</h1>
        {desc && <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed">{desc}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
