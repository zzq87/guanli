import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { IconDashboard, IconCalendar, IconLeave, IconComplaint, IconSettings, IconLock } from './Icons.jsx';
import { api } from '../api.js';

const NAV = [
  { to: '/', label: '数据面板', short: '面板', icon: IconDashboard, end: true },
  { to: '/attendance', label: '考勤记录', short: '考勤', icon: IconCalendar },
  { to: '/leave', label: '休班记录', short: '休班', icon: IconLeave },
  { to: '/complaints', label: '投诉记录', short: '投诉', icon: IconComplaint },
  { to: '/settings', label: '成员与设置', short: '设置', icon: IconSettings },
];

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="h-9 w-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold text-base shadow-sm shrink-0">台</div>
      <div>
        <div className="text-[15px] font-semibold text-slate-800 leading-tight">团队台账</div>
        <div className="text-[11px] text-slate-400 mt-0.5">个人记录版</div>
      </div>
    </div>
  );
}

export default function Layout() {
  const navigate = useNavigate();

  const lockNow = async () => {
    try {
      await api.post('/api/auth/lock', {});
    } catch {
      // 即便锁定请求失败也跳转到解锁页
    }
    navigate('/unlock', { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* 移动端顶栏 */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between h-14 px-4 bg-white/95 backdrop-blur border-b border-slate-200/80">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-sm">台</div>
          <div className="text-[15px] font-semibold text-slate-800">团队台账</div>
        </div>
        <button
          onClick={lockNow}
          className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 active:bg-slate-100"
          aria-label="锁定台账"
        >
          <IconLock className="w-4 h-4" />
          锁定
        </button>
      </header>

      {/* 桌面端固定侧边栏 */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 z-30 w-56 bg-white border-r border-slate-200/80 flex-col">
        <div className="px-5 pt-6 pb-5">
          <Brand />
        </div>
        <nav className="px-3 space-y-1 flex-1 overflow-y-auto">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-800'
                }`
              }
            >
              <Icon className="w-[18px] h-[18px]" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="px-4 py-4 border-t border-slate-100">
          <p className="text-[11px] leading-relaxed text-slate-400 mb-2.5">
            安全提示：空闲 30 分钟将自动锁定；离开时建议手动锁定，避免他人查看本机敏感数据。
          </p>
          <button onClick={lockNow} className="btn-secondary w-full justify-center text-xs py-2">
            <IconLock className="w-[15px] h-[15px]" />
            锁定台账
          </button>
          <div className="mt-3 text-[11px] leading-relaxed text-slate-400">
            本地存储 · 数据在
            <br />
            <span className="text-slate-500">data/app.db</span>
          </div>
        </div>
      </aside>

      <main className="lg:ml-56 min-w-0">
        <div className="max-w-[1280px] mx-auto px-3.5 sm:px-6 pt-4 sm:pt-6 pb-24 lg:pb-6">
          <Outlet />
        </div>
      </main>

      {/* 移动端底部 Tab 导航 */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200/90 shadow-[0_-4px_16px_rgba(15,23,42,0.06)]"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        aria-label="底部导航"
      >
        <div className="flex items-stretch">
          {NAV.map(({ to, short, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex-1 flex flex-col items-center justify-center gap-0.5 py-2 min-h-[56px] transition-colors active:bg-slate-50 active:scale-95 ${
                  isActive ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-600'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className={`w-[22px] h-[22px] ${isActive ? 'stroke-[2.1]' : ''}`} />
                  <span className={`text-[11px] leading-none ${isActive ? 'font-semibold' : 'font-medium'}`}>{short}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
