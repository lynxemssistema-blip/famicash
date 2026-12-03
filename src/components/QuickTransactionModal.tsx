import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Lock, Share2, Trash2, Users, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getTodayISO, parseCurrencyInput } from '../lib/format';
import type { TransactionType, TransactionWithRelations } from '../types/database';
import { CategoryIcon } from './CategoryIcon';

interface QuickTransactionModalProps {
  open: boolean;
  editingTransaction: TransactionWithRelations | null;
  onClose: () => void;
}

export function QuickTransactionModal({
  open,
  editingTransaction,
  onClose,
}: QuickTransactionModalProps) {
  const {
    workspace,
    groups,
    categories,
    user,
    isGroupAdmin,
    isSuperAdmin,
    addTransaction,
    editTransaction,
    removeTransaction,
    showToast,
  } = useApp();

  const [destination, setDestination] = useState<'personal' | 'group'>('personal');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [alsoShare, setAlsoShare] = useState(false);
  const [shareGroupId, setShareGroupId] = useState<string>('');
  const [type, setType] = useState<TransactionType>('expense');
  const [amountRaw, setAmountRaw] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [date, setDate] = useState(getTodayISO());
  const [submitting, setSubmitting] = useState(false);

  const isEditing = Boolean(editingTransaction);
  const canModify =
    !editingTransaction ||
    isSuperAdmin ||
    editingTransaction.user_id === user?.id ||
    (editingTransaction.group_id !== null && isGroupAdmin);

  useEffect(() => {
    if (!open) return;

    if (editingTransaction) {
      setDestination(editingTransaction.group_id ? 'group' : 'personal');
      setSelectedGroupId(editingTransaction.group_id ?? groups[0]?.group.id ?? '');
      setAlsoShare(false);
      setType(editingTransaction.type);
      setAmountRaw(String(editingTransaction.amount).replace('.', ','));
      setDescription(editingTransaction.description);
      setCategoryId(editingTransaction.category_id ?? '');
      setDate(editingTransaction.transaction_date);
    } else {
      const defaultIsGroup = workspace.type === 'group';
      setDestination(defaultIsGroup ? 'group' : 'personal');
      const firstGroupId =
        workspace.type === 'group' ? workspace.group.id : groups[0]?.group.id ?? '';
      setSelectedGroupId(firstGroupId);
      setShareGroupId(firstGroupId);
      setAlsoShare(false);
      setType('expense');
      setAmountRaw('');
      setDescription('');
      setCategoryId('');
      setDate(getTodayISO());
    }
  }, [open, editingTransaction, workspace, groups]);

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === type),
    [categories, type]
  );

  // Auto-select first category of matching type if current isn't valid
  useEffect(() => {
    if (!open) return;
    const valid = filteredCategories.some((c) => c.id === categoryId);
    if (!valid && filteredCategories.length > 0) {
      setCategoryId(filteredCategories[0].id);
    }
  }, [open, filteredCategories, categoryId]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canModify) return;

    const amount = parseCurrencyInput(amountRaw);
    if (amount <= 0) {
      showToast('Informe um valor maior que R$ 0,00.', 'error');
      return;
    }
    if (!description.trim()) {
      showToast('Informe uma descrição para o lançamento.', 'error');
      return;
    }

    const targetGroupId = destination === 'group' ? selectedGroupId || null : null;
    if (destination === 'group' && !targetGroupId) {
      showToast('Selecione um grupo familiar.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        group_id: targetGroupId,
        category_id: categoryId || null,
        type,
        amount,
        description: description.trim(),
        transaction_date: date,
      };

      if (editingTransaction) {
        await editTransaction(editingTransaction.id, payload);
      } else {
        const mirrorGroupId =
          destination === 'personal' && alsoShare && shareGroupId ? shareGroupId : null;
        await addTransaction(payload, mirrorGroupId);
      }
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar lançamento.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!editingTransaction || !canModify) return;
    setSubmitting(true);
    try {
      await removeTransaction(editingTransaction.id);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao excluir lançamento.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-safe space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">
            {isEditing ? 'Detalhes do Lançamento' : 'Lançamento Rápido'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar lançamento"
            className="p-2 rounded-full bg-slate-100 text-slate-500 hover:text-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!canModify && (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-xl px-3.5 py-2.5">
            Apenas o autor do lançamento ou o administrador do grupo pode editar ou excluir este registro.
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* 1. Destination: Individual vs Família */}
          {!isEditing && (
            <div className="space-y-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Onde registrar?
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDestination('personal')}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    destination === 'personal'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Individual</span>
                </button>

                <button
                  type="button"
                  disabled={groups.length === 0}
                  onClick={() => setDestination('group')}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all disabled:opacity-40 ${
                    destination === 'group'
                      ? 'border-sky-600 bg-sky-50 text-sky-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Família</span>
                </button>
              </div>

              {destination === 'group' && groups.length > 0 && (
                <select
                  value={selectedGroupId}
                  onChange={(e) => setSelectedGroupId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-slate-50"
                >
                  {groups.map(({ group }) => (
                    <option key={group.id} value={group.id}>
                      Grupo: {group.name}
                    </option>
                  ))}
                </select>
              )}

              {destination === 'personal' && groups.length > 0 && (
                <label className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2.5 cursor-pointer">
                  <span className="flex items-center gap-2 text-xs font-medium text-slate-700">
                    <Share2 className="w-3.5 h-3.5 text-sky-600" />
                    <span>Também refletir no grupo familiar</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={alsoShare}
                    onChange={(e) => setAlsoShare(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 rounded"
                  />
                </label>
              )}

              {destination === 'personal' && alsoShare && groups.length > 1 && (
                <select
                  value={shareGroupId}
                  onChange={(e) => setShareGroupId(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  {groups.map(({ group }) => (
                    <option key={group.id} value={group.id}>
                      Compartilhar em: {group.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* 2. Type: Despesa vs Receita */}
          <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-2xl text-xs font-bold">
            <button
              type="button"
              disabled={!canModify}
              onClick={() => setType('expense')}
              className={`py-2.5 rounded-xl transition-all ${
                type === 'expense'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Despesa
            </button>
            <button
              type="button"
              disabled={!canModify}
              onClick={() => setType('income')}
              className={`py-2.5 rounded-xl transition-all ${
                type === 'income'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Receita
            </button>
          </div>

          {/* 3. Value (numeric keypad) */}
          <div className="bg-slate-50 rounded-2xl border border-slate-200 px-4 py-3">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Valor
            </label>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-lg font-bold text-slate-400">R$</span>
              <input
                type="text"
                inputMode="decimal"
                disabled={!canModify}
                value={amountRaw}
                onChange={(e) => setAmountRaw(e.target.value)}
                placeholder="0,00"
                className="w-full bg-transparent text-3xl font-extrabold text-slate-900 tabular-nums focus:outline-none"
                required
              />
            </div>
          </div>

          {/* 4. Description & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Descrição</label>
              <input
                type="text"
                disabled={!canModify}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex.: Supermercado, Salário..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Data</label>
              <input
                type="date"
                disabled={!canModify}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>
          </div>

          {/* 5. Category Icon Grid */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">Categoria</label>
            <div className="grid grid-cols-3 gap-2 max-h-40 overflow-y-auto pr-0.5">
              {filteredCategories.map((cat) => {
                const selected = categoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    disabled={!canModify}
                    onClick={() => setCategoryId(cat.id)}
                    className={`flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl border text-center transition-all ${
                      selected
                        ? type === 'expense'
                          ? 'border-rose-500 bg-rose-50 text-rose-700'
                          : 'border-emerald-500 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <CategoryIcon name={cat.icon} className="w-4 h-4" />
                    <span className="text-[11px] font-medium truncate w-full">{cat.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actions */}
          {canModify && (
            <div className="flex items-center gap-2 pt-1">
              {isEditing && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={submitting}
                  aria-label="Excluir lançamento"
                  className="p-3.5 rounded-2xl bg-rose-50 text-rose-600 hover:bg-rose-100 transition-colors"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm transition-all shadow-md shadow-emerald-600/20"
              >
                {submitting
                  ? 'Salvando...'
                  : isEditing
                  ? 'Salvar Alterações'
                  : 'Confirmar Lançamento'}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
