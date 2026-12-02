import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function Toast() {
  const { toast, clearToast } = useApp();
  if (!toast) return null;

  const styles =
    toast.type === 'error'
      ? 'bg-rose-900 text-white border-rose-700'
      : toast.type === 'info'
      ? 'bg-slate-900 text-white border-slate-700'
      : 'bg-emerald-900 text-white border-emerald-700';

  const Icon = toast.type === 'error' ? AlertCircle : toast.type === 'info' ? Info : CheckCircle2;

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md pointer-events-none">
      <div
        role="status"
        className={`${styles} pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-xl border text-sm font-medium animate-in fade-in`}
      >
        <Icon className="w-4 h-4 shrink-0" />
        <span className="flex-1 leading-snug">{toast.text}</span>
        <button
          type="button"
          onClick={clearToast}
          aria-label="Fechar aviso"
          className="p-1 rounded-lg opacity-75 hover:opacity-100"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
