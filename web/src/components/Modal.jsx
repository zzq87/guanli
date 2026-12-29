import { useEffect, useId, useRef, useState } from 'react';

const EXIT_MS = 120;
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function Modal({ open, title, onClose, children, footer, width = 'max-w-lg' }) {
  const [mounted, setMounted] = useState(Boolean(open));
  const [state, setState] = useState('closed');
  const panelRef = useRef(null);
  const rafRef = useRef(0);
  const timerRef = useRef(0);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  onCloseRef.current = onClose;

  // 进出场：打开时先挂载，下一帧置 open 触发过渡；关闭时先淡出，EXIT_MS 后卸载
  useEffect(() => {
    if (open) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = 0;
      }
      setMounted(true);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        setState('open');
      });
    } else {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      setState('closed');
      timerRef.current = setTimeout(() => {
        timerRef.current = 0;
        setMounted(false);
      }, EXIT_MS);
    }
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = 0;
      }
    };
  }, [open]);

  // 打开期间锁定 body 滚动，卸载时还原
  useEffect(() => {
    if (!mounted) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mounted]);

  // 进入时焦点移入面板，关闭卸载后归位到打开前的元素
  useEffect(() => {
    if (!mounted) return undefined;
    const prev = document.activeElement;
    const panel = panelRef.current;
    if (panel) {
      const first = panel.querySelector(FOCUSABLE);
      (first || panel).focus({ preventScroll: true });
    }
    return () => {
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [mounted]);

  // Esc 关闭 + Tab / Shift+Tab 焦点陷阱
  useEffect(() => {
    if (!mounted) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (e.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const nodes = Array.from(panel.querySelectorAll(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement
      );
      if (nodes.length === 0) {
        e.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !panel.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !panel.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [mounted]);

  if (!mounted) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4" data-state={state}>
      <div
        className="ui-modal-backdrop absolute inset-0 bg-slate-900/40 backdrop-blur-[1px]"
        data-state={state}
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-state={state}
        className={`ui-modal-panel relative w-full ${width} max-h-[92vh] sm:max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 focus:outline-none`}
      >
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-100 shrink-0">
          <h3 id={titleId} className="text-base font-semibold text-slate-800 truncate pr-2">{title}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 leading-none shrink-0" aria-label="关闭">
            ✕
          </button>
        </div>
        <div className="px-4 sm:px-5 py-4 overflow-y-auto">{children}</div>
        {footer && (
          <div className="px-4 sm:px-5 py-3 sm:py-3.5 border-t border-slate-100 flex flex-wrap justify-end gap-2 bg-slate-50/60 rounded-b-2xl shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
