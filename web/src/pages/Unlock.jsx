import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';

export default function Unlock() {
  const navigate = useNavigate();
  const [mode, setMode] = useState(null); // 'setup' | 'unlock' | null
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api.get('/api/auth/status')
      .then((s) => {
        if (!alive) return;
        // 只有「本会话已认证」才跳首页；全局 unlocked 不代表手机端已解锁。
        const ok = s && (s.authenticated === true || (s.authenticated === undefined && s.unlocked === true));
        if (ok) {
          navigate('/', { replace: true });
          return;
        }
        setMode(s && s.has_password ? 'unlock' : 'setup');
        if (s && s.username) setUsername(s.username);
      })
      .catch(() => {
        // 认证接口尚未就绪时默认进入首次设置，保证页面可渲染
        if (alive) setMode('setup');
      });
    return () => { alive = false; };
  }, [navigate]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!username.trim()) {
      setError('请输入账号');
      return;
    }
    if (!password) {
      setError('请输入密码');
      return;
    }
    if (mode === 'setup') {
      if (password.length < 8) {
        setError('密码至少需要 8 位');
        return;
      }
      if (password !== confirm) {
        setError('两次输入的密码不一致');
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === 'setup') await api.post('/api/auth/setup', { username: username.trim(), password });
      await api.post('/api/auth/unlock', { username: username.trim(), password });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message || '操作失败，请重试');
    } finally {
      setBusy(false);
    }
  };

  const isSetup = mode === 'setup';

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/50 to-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <div className="inline-flex h-14 w-14 rounded-2xl bg-indigo-600 text-white items-center justify-center font-bold text-2xl shadow-lg shadow-indigo-600/25">台</div>
          <h1 className="mt-4 text-xl font-semibold text-slate-800">团队台账</h1>
          <p className="mt-1 text-xs text-slate-400">个人记录版 · 本地数据保护</p>
        </div>

        <div className="card p-6 sm:p-7">
          {mode === null ? (
            <div className="py-10 text-center text-sm text-slate-400">正在检查会话状态…</div>
          ) : (
            <form onSubmit={submit}>
              <h2 className="text-base font-semibold text-slate-800">{isSetup ? '首次设置密码' : '输入密码解锁'}</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                {isSetup ? '请设置账号名与至少 8 位的密码，用于保护本机敏感数据。' : '请输入账号与密码以访问成员资料与系统设置。'}
              </p>

              <div className="mt-5 space-y-4">
                <div>
                  <label className="label">{isSetup ? '设置账号' : '账号'}</label>
                  <input
                    type="text"
                    autoFocus
                    autoComplete="username"
                    className="input"
                    placeholder="输入账号名"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">{isSetup ? '设置密码' : '密码'}</label>
                  <input
                    type="password"
                    autoComplete={isSetup ? 'new-password' : 'current-password'}
                    className="input"
                    placeholder={isSetup ? '至少 8 位' : '请输入密码'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                {isSetup && (
                  <div>
                    <label className="label">确认密码</label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      className="input"
                      placeholder="再次输入密码"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                    />
                  </div>
                )}
              </div>

              {error && (
                <div className="mt-4 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                  {error}
                </div>
              )}

              {isSetup && (
                <div className="mt-4 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-3 text-xs leading-relaxed text-amber-800">
                  <strong className="font-semibold">重要提醒：</strong>密码仅保存在本机，忘记密码后数据无法找回，请务必记住。
                </div>
              )}

              <button type="submit" className="btn-primary w-full mt-5 py-2.5" disabled={busy}>
                {busy ? '处理中…' : isSetup ? '设置并解锁' : '解锁'}
              </button>
            </form>
          )}
        </div>

        <div className="mt-5 rounded-xl bg-white/70 border border-slate-200 px-4 py-3 text-[11px] leading-relaxed text-slate-500">
          忘记密码数据无法找回，请在本机运行 <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">重置密码.bat</code> 清空数据并重新设置密码（会丢失全部数据）。
        </div>
        <p className="mt-4 text-center text-[11px] text-slate-400">数据仅存储于本机 · 无网络上传</p>
      </div>
    </div>
  );
}
