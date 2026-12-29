import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const Ctx = createContext(null);
const HOLD_MS = 2800;
const FADE_MS = 160;

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const timers = useRef([]);

  useEffect(() => () => {
    timers.current.forEach((id) => clearTimeout(id));
    timers.current = [];
  }, []);

  const push = useCallback((msg, type = 'success') => {
    const id = `${Date.now()}-${Math.random()}`;
    setItems((l) => [...l, { id, msg, type, leaving: false }]);

    const leaveTimer = setTimeout(() => {
      timers.current = timers.current.filter((t) => t !== leaveTimer);
      setItems((l) => l.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
      const removeTimer = setTimeout(() => {
        timers.current = timers.current.filter((t) => t !== removeTimer);
        setItems((l) => l.filter((x) => x.id !== id));
      }, FADE_MS);
      timers.current.push(removeTimer);
    }, HOLD_MS);
    timers.current.push(leaveTimer);
  }, []);

  return (
    <Ctx.Provider value={push}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="fixed top-4 left-4 right-4 sm:left-auto sm:right-4 z-[60] flex flex-col gap-2 pointer-events-none"
      >
        {items.map((t) => (
          <div
            key={t.id}
            data-state={t.leaving ? 'closed' : 'open'}
            className={`ui-toast-item pointer-events-auto rounded-xl px-4 py-2.5 text-sm font-medium shadow-lg border ${
              t.type === 'error' ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            {t.msg}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  return useContext(Ctx);
}
