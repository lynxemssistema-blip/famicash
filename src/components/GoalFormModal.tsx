import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { parseCurrencyInput } from '../lib/format';
import type { GoalWithContributions } from '../types/database';

interface GoalFormModalProps {
  open: boolean;
  editingGoal: GoalWithContributions | null;
  onClose: () => void;
}

export function GoalFormModal({ open, editingGoal, onClose }: GoalFormModalProps) {
  const { workspace, addGoal, editGoal, showToast } = useApp();
  const [title, setTitle] = useState('');
  const [targetRaw, setTargetRaw] = useState('');
  const [deadline, setDeadline] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingGoal) {
      setTitle(editingGoal.title);
      setTargetRaw(String(editingGoal.target_amount).replace('.', ','));
      setDeadline(editingGoal.deadline ?? '');
    } else {
      setTitle('');
      setTargetRaw('');
      setDeadline('');
    }
  }, [open, editingGoal]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const targetAmount = parseCurrencyInput(targetRaw);
    if (!title.trim()) {
      showToast('Informe o título da meta.', 'error');
      return;
    }
    if (targetAmount <= 0) {
      showToast('Informe um valor alvo maior que R$ 0,00.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      if (editingGoal) {
        await editGoal(editingGoal.id, {
          title: title.trim(),
          target_amount: targetAmount,
          deadline: deadline || null,
        });
      } else {
        await addGoal({
          group_id: workspace.type === 'group' ? workspace.group.id : null,
          title: title.trim(),
          target_amount: targetAmount,
          deadline: deadline || null,
        });
      }
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar meta.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-safe space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">
            {editingGoal ? 'Editar Meta' : 'Nova Meta'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-2 rounded-full bg-slate-100 text-slate-500 hover:text-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Título do objetivo
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Reserva de Emergência, Viagem..."
              className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Valor alvo (R$)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={targetRaw}
                onChange={(e) => setTargetRaw(e.target.value)}
                placeholder="Ex.: 5000,00"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Prazo (opcional)
              </label>
              <input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm transition-all"
          >
            {submitting ? 'Salvando...' : editingGoal ? 'Salvar Meta' : 'Criar Meta'}
          </button>
        </form>
      </div>
    </div>
  );
}
