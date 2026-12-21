import { useEffect, useState } from 'react';
import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import { ToastProvider } from './components/Toast.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Attendance from './pages/Attendance.jsx';
import Leave from './pages/Leave.jsx';
import Complaints from './pages/Complaints.jsx';
import Settings from './pages/Settings.jsx';
import Unlock from './pages/Unlock.jsx';
import { api } from './api.js';

function RequireUnlock({ children }) {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let alive = true;
    api.get('/api/auth/status')
      .then((s) => {
        if (!alive) return;
        // authenticated 是本次会话是否有效；unlocked 只是全局密钥状态。
        // 只看 unlocked 会让未持有 cookie 的设备在 / 和 /unlock 之间反复跳转。
        if (s && (s.authenticated === false || s.unlocked === false)) navigate('/unlock', { replace: true });
      })
      .catch(() => {
        // 认证接口未就绪时不阻断页面，保证兼容旧后端
      })
      .finally(() => {
        if (alive) setChecking(false);
      });
    return () => { alive = false; };
  }, [navigate]);

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-400">
        正在检查会话状态…
      </div>
    );
  }
  return children;
}

export default function App() {
  return (
    <ToastProvider>
      <Routes>
        <Route path="/unlock" element={<Unlock />} />
        <Route element={<RequireUnlock><Layout /></RequireUnlock>}>
          <Route index element={<Dashboard />} />
          <Route path="attendance" element={<Attendance />} />
          <Route path="leave" element={<Leave />} />
          <Route path="complaints" element={<Complaints />} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ToastProvider>
  );
}
