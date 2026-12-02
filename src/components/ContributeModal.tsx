import { useState, type FormEvent } from 'react';
import { Sparkles, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { calculateGoalProgress } from '../lib/finance';
import { formatCurrency, parseCurrencyInput } from '../lib/format';
import type { GoalWithContributions } from '../types/database';

interface ContributeModalProps {
  goal: GoalWithContributions | null;
  onClose: () => void;
}

const PRESETS = [50, 100, 250, 500];

export function ContributeModal({ goal, onClose }: ContributeModalProps) {
  const { contributeToGoal, showToast } = useApp();
  const [amountRaw, setAmountRaw] = useState('100,00');
  const [submitting, setSubmitting] = useState(false);

  if (!goal) return null;

  const progress = calculateGoalProgress(goal);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!goal) return;
    const amount = parseCurrencyInput(amountRaw);
    if (amount <= 0) {
      showToast('Informe um valor válido para contribuir.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await contributeToGoal(goal.id, amount);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao contribuir.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-safe space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Contribuir para Meta</h2>
            <p className="text-xs text-slate-500 truncate max-w-[260px]">{goal.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-2 rounded-full bg-slate-100 text-slate-500 hover:text-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-slate-50 rounded-2xl p-3.5 text-xs space-y-1">
          <div className="flex justify-between">
            <span className="text-slate-500">Acumulado atual</span>
            <span className="font-bold text-slate-900 tabular-nums">
              {formatCurrency(goal.current_amount)} ({progress.percent.toFixed(0)}%)
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Falta para atingir</span>
            <span className="font-semibold text-emerald-700 tabular-nums">
              {formatCurrency(progress.remaining)}
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-4 gap-2">
            {PRESETS.map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setAmountRaw(`${val},00`)}
                className="py-2 rounded-xl border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-400 text-xs font-bold text-slate-700 transition-all"
              >
                +R$ {val}
              </button>
            ))}
          </div>

          <div className="bg-slate-50 rounded-2xl border border-slate-200 px-4 py-3">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Valor da contribuição
            </label>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-lg font-bold text-slate-400">R$</span>
              <input
                type="text"
                inputMode="decimal"
                value={amountRaw}
                onChange={(e) => setAmountRaw(e.target.value)}
                className="w-full bg-transparent text-2xl font-extrabold text-slate-900 tabular-nums focus:outline-none"
                required
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all"
          >
            <Sparkles className="w-4 h-4" />
            <span>{submitting ? 'Registrando...' : 'Confirmar Contribuição'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
