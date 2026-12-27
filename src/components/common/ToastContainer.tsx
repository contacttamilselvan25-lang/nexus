import React from 'react';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useToast } from '../../context/ToastContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useToast();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="fixed bottom-4 right-4 z-[70] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
    >
      {toasts.map((toast) => {
        const icon =
          toast.variant === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-accent shrink-0" />
          ) : toast.variant === 'error' ? (
            <XCircle className="w-4 h-4 text-danger shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-info shrink-0" />
          );

        const borderCls =
          toast.variant === 'success'
            ? 'border-[var(--border-glow)]'
            : toast.variant === 'error'
              ? 'border-danger/40'
              : 'border-info/40';

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto nexus-glass-elevated rounded-xl px-4 py-3 shadow-glass border ${borderCls} flex items-start gap-3`}
          >
            <div className="mt-0.5">{icon}</div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium text-text-primary">{toast.title}</div>
              {toast.message && (
                <div className="mt-0.5 text-xs text-text-secondary break-words">{toast.message}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="p-1 rounded text-text-muted hover:text-text-primary transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
