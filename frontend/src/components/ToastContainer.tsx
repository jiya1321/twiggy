import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2.5 sm:right-6 sm:bottom-6"
      role="region"
      aria-label="Notifications"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const styles =
          toast.type === 'success'
            ? { border: 'border-emerald-200', bg: 'bg-white', icon: <CheckCircle2 className="h-5 w-5 text-emerald-600" /> }
            : toast.type === 'error'
              ? { border: 'border-red-200', bg: 'bg-white', icon: <AlertCircle className="h-5 w-5 text-red-600" /> }
              : toast.type === 'warning'
                ? { border: 'border-amber-200', bg: 'bg-white', icon: <AlertCircle className="h-5 w-5 text-amber-600" /> }
                : { border: 'border-[#E8E0D5]', bg: 'bg-white', icon: <Info className="h-5 w-5 text-[#EA580C]" /> };

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-2xl border ${styles.border} ${styles.bg} p-3.5 shadow-lg shadow-stone-900/8`}
          >
            <div className="mt-0.5 shrink-0">{styles.icon}</div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#1F1D1A]">{toast.title}</p>
              {toast.message ? (
                <p className="mt-0.5 text-xs leading-relaxed text-[#5C564E]">{toast.message}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="rounded-lg p-1 text-[#8C847A] transition hover:bg-[#F4EFE6] hover:text-[#1F1D1A]"
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
