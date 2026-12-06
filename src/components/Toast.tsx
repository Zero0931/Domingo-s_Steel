import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { errorText } from '@/lib/errors';

type Kind = 'success' | 'error';
interface Toast {
  id: number;
  kind: Kind;
  text: string;
}

interface ToastApi {
  success: (text: string) => void;
  error: (errOrText: unknown) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const push = useCallback(
    (kind: Kind, text: string) => {
      const id = nextId.current++;
      setToasts((t) => [...t.slice(-2), { id, kind, text }]);
      window.setTimeout(() => dismiss(id), kind === 'error' ? 6000 : 3500);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (text) => push('success', text),
      error: (e) => push('error', typeof e === 'string' ? e : errorText(e)),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="pointer-events-none fixed left-0 right-0 top-0 z-[60] flex flex-col items-center px-3 pt-3"
        aria-live="polite"
        aria-atomic="false"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto mb-2 flex w-full max-w-md animate-slide-up items-start rounded-lg px-3 py-3 text-sm shadow-lg ${
              t.kind === 'error' ? 'bg-red-700 text-white' : 'bg-steel-900 text-white'
            }`}
          >
            {t.kind === 'error' ? (
              <CircleAlert className="mr-2 mt-0.5 h-4 w-4 flex-none" aria-hidden />
            ) : (
              <CircleCheck className="mr-2 mt-0.5 h-4 w-4 flex-none text-green-400" aria-hidden />
            )}
            <span className="min-w-0 flex-1">{t.text}</span>
            <button className="-my-1 ml-2 flex-none rounded p-1 opacity-80 hover:opacity-100" onClick={() => dismiss(t.id)} aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
