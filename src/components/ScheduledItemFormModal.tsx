import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CalendarClock, Car, CreditCard, Repeat, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getTodayISO, parseCurrencyInput } from '../lib/format';
import type { ScheduledItem, ScheduledItemKind, TransactionType } from '../types/database';

interface ScheduledItemFormModalProps {
  open: boolean;
  editingItem: ScheduledItem | null;
  onClose: () => void;
}

const KIND_OPTIONS: Array<{ id: ScheduledItemKind; label: string; Icon: typeof Car }> = [
  { id: 'financing', label: 'Financiamento', Icon: Car },
  { id: 'debt_installment', label: 'Parcela Dívida', Icon: CreditCard },
  { id: 'recurring', label: 'Recorrente', Icon: Repeat },
  { id: 'scheduled', label: 'Programado', Icon: CalendarClock },
];

export function ScheduledItemFormModal({
  open,
  editingItem,
  onClose,
}: ScheduledItemFormModalProps) {
  const {
    workspace,
    user,
    categories,
    bankAccounts,
    isGroupAdmin,
    isSuperAdmin,
    addScheduledItem,
    editScheduledItem,
    removeScheduledItem,
    showToast,
  } = useApp();

  const [kind, setKind] = useState<ScheduledItemKind>('financing');
  const [type, setType] = useState<TransactionType>('expense');
  const [title, setTitle] = useState('');
  const [amountRaw, setAmountRaw] = useState('');
  const [totalInstallments, setTotalInstallments] = useState('');
  const [paidInstallments, setPaidInstallments] = useState('0');
  const [dueDay, setDueDay] = useState('');
  const [nextDueDate, setNextDueDate] = useState(getTodayISO());
  const [categoryId, setCategoryId] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isEditing = Boolean(editingItem);
  const canModify =
    !editingItem ||
    isSuperAdmin ||
    editingItem.user_id === user?.id ||
    (editingItem.group_id !== null && isGroupAdmin);

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === type),
    [categories, type]
  );

  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    if (editingItem) {
      setKind(editingItem.kind);
      setType(editingItem.type);
      setTitle(editingItem.title);
      setAmountRaw(String(editingItem.amount).replace('.', ','));
      setTotalInstallments(
        editingItem.total_installments ? String(editingItem.total_installments) : ''
      );
      setPaidInstallments(String(editingItem.paid_installments ?? 0));
      setDueDay(editingItem.due_day ? String(editingItem.due_day) : '');
      setNextDueDate(editingItem.next_due_date);
      setCategoryId(editingItem.category_id ?? '');
      setBankAccountId(editingItem.bank_account_id ?? '');
      setNotes(editingItem.notes ?? '');
    } else {
      setKind('financing');
      setType('expense');
      setTitle('');
      setAmountRaw('');
      setTotalInstallments('');
      setPaidInstallments('0');
      setDueDay('');
      setNextDueDate(getTodayISO());
      setCategoryId('');
      setBankAccountId('');
      setNotes('');
    }
  }, [open, editingItem]);

  useEffect(() => {
    if (!open) return;
    const valid = filteredCategories.some((c) => c.id === categoryId);
    if (!valid && filteredCategories.length > 0) {
      setCategoryId(filteredCategories[0].id);
    }
  }, [open, filteredCategories, categoryId]);

  if (!open) return null;

  const showInstallments = kind === 'financing' || kind === 'debt_installment';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canModify) return;

    const amount = parseCurrencyInput(amountRaw);
    if (amount <= 0) {
      showToast('Informe um valor válido maior que R$ 0,00.', 'error');
      return;
    }
    if (!title.trim()) {
      showToast('Informe o nome da conta, financiamento ou recebimento.', 'error');
      return;
    }

    const totNum = showInstallments && Number(totalInstallments) > 0 ? Math.floor(Number(totalInstallments)) : null;
    const paidNum = showInstallments ? Math.max(0, Math.floor(Number(paidInstallments) || 0)) : 0;
    const dueNum = Number(dueDay) >= 1 && Number(dueDay) <= 31 ? Math.floor(Number(dueDay)) : null;

    setSubmitting(true);
    try {
      const payload = {
        group_id:
          editingItem?.group_id ?? (workspace.type === 'group' ? workspace.group.id : null),
        bank_account_id: bankAccountId || null,
        category_id: categoryId || null,
        kind,
        type,
        title: title.trim(),
        amount,
        total_installments: totNum,
        paid_installments: paidNum,
        due_day: dueNum,
        next_due_date: nextDueDate,
        notes: notes.trim(),
      };

      if (editingItem) {
        await editScheduledItem(editingItem.id, payload);
      } else {
        await addScheduledItem(payload);
      }
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar programação.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!editingItem || !canModify) return;
    setSubmitting(true);
    try {
      await removeScheduledItem(editingItem.id);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao remover programação.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-900">
            {isEditing ? 'Editar Programação' : 'Novo Financiamento / Conta / Programação'}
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

        <form id="sched-item-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Kind Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {KIND_OPTIONS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                disabled={!canModify}
                onClick={() => {
                  setKind(id);
                  if (id === 'financing' || id === 'debt_installment') setType('expense');
                }}
                className={`p-2 rounded-xl border text-[11px] font-bold flex flex-col items-center gap-1 transition-all ${
                  kind === id
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="truncate w-full text-center">{label}</span>
              </button>
            ))}
          </div>

          {/* Type: Despesa vs Receita */}
          <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-2xl text-xs font-bold">
            <button
              type="button"
              disabled={!canModify}
              onClick={() => setType('expense')}
              className={`py-2 rounded-xl transition-all ${
                type === 'expense' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-500'
              }`}
            >
              A Pagar (Saída)
            </button>
            <button
              type="button"
              disabled={!canModify}
              onClick={() => setType('income')}
              className={`py-2 rounded-xl transition-all ${
                type === 'income' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-500'
              }`}
            >
              A Receber (Entrada)
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Descrição / Título</label>
            <input
              type="text"
              disabled={!canModify}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Financiamento Casa, Parcela Cartão, Salário..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Valor da Parcela / Conta (R$)</label>
              <input
                type="text"
                inputMode="decimal"
                disabled={!canModify}
                value={amountRaw}
                onChange={(e) => setAmountRaw(e.target.value)}
                placeholder="0,00"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Próximo Vencimento</label>
              <input
                type="date"
                disabled={!canModify}
                value={nextDueDate}
                onChange={(e) => setNextDueDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
            </div>
          </div>

          {showInstallments && (
            <div className="grid grid-cols-2 gap-2.5 bg-slate-50 rounded-2xl p-3 border border-slate-200/80">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Total de parcelas
                </label>
                <input
                  type="number"
                  min={1}
                  disabled={!canModify}
                  value={totalInstallments}
                  onChange={(e) => setTotalInstallments(e.target.value)}
                  placeholder="Ex.: 48"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Parcelas já pagas
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={!canModify}
                  value={paidInstallments}
                  onChange={(e) => setPaidInstallments(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Categoria</label>
              <select
                disabled={!canModify}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-white text-slate-700"
              >
                {filteredCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Dia fixo todo mês</label>
              <input
                type="number"
                min={1}
                max={31}
                disabled={!canModify}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                placeholder="Ex.: 10"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {bankAccounts.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Conta / Cartão vinculado (opcional)
              </label>
              <select
                disabled={!canModify}
                value={bankAccountId}
                onChange={(e) => setBankAccountId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-white text-slate-700"
              >
                <option value="">Sem conta vinculada</option>
                {bankAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.nickname || acc.bank_name}
                    {acc.account_number ? ` (${acc.account_number})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Observações</label>
            <input
              type="text"
              disabled={!canModify}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Débito automático ou boleto enviado por e-mail"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </form>

        {canModify && (
          <div className="shrink-0 px-5 py-3.5 pb-safe border-t border-slate-200 bg-white space-y-2">
            {confirmDelete ? (
              <div className="flex items-center justify-between gap-2 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                <span className="text-xs font-semibold text-rose-800">Remover esta programação?</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleDelete}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold"
                  >
                    Confirmar
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {isEditing && (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    disabled={submitting}
                    className="px-3.5 py-3.5 rounded-2xl bg-rose-50 text-rose-600 hover:bg-rose-100 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Excluir</span>
                  </button>
                )}
                <button
                  type="submit"
                  form="sched-item-form"
                  disabled={submitting}
                  className="flex-1 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm shadow-md shadow-emerald-600/20"
                >
                  {submitting ? 'Salvando...' : isEditing ? 'Salvar Alterações' : 'Cadastrar Programação'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
