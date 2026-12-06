import { useEffect, useState, type FormEvent } from 'react';
import { CreditCard, Landmark, PiggyBank, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BANK_PRESETS } from '../lib/bankStatement';
import { parseCurrencyInput } from '../lib/format';
import type { BankAccount, BankAccountType } from '../types/database';

interface BankAccountFormModalProps {
  open: boolean;
  editingAccount: BankAccount | null;
  initialAccountType?: BankAccountType;
  onClose: () => void;
}

const BANK_CHOICES = BANK_PRESETS.filter((b) => b !== 'Detectar automático');

export function BankAccountFormModal({
  open,
  editingAccount,
  initialAccountType = 'checking',
  onClose,
}: BankAccountFormModalProps) {
  const { workspace, user, isGroupAdmin, isSuperAdmin, addBankAccount, editBankAccount, removeBankAccount, showToast } =
    useApp();

  const [bankName, setBankName] = useState('Nubank');
  const [accountType, setAccountType] = useState<BankAccountType>('checking');
  const [accountNumber, setAccountNumber] = useState('');
  const [branch, setBranch] = useState('');
  const [nickname, setNickname] = useState('');
  const [balanceRaw, setBalanceRaw] = useState('');
  const [limitRaw, setLimitRaw] = useState('');
  const [closingDay, setClosingDay] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isEditing = Boolean(editingAccount);

  function handleBankNameChange(nextBank: string) {
    const prevBank = bankName.trim();
    setBankName(nextBank);
    const cleanNext = nextBank.trim();
    if (!prevBank || !cleanNext) return;
    const trimmedNick = nickname.trim();
    if (trimmedNick.toLowerCase().startsWith(prevBank.toLowerCase())) {
      setNickname(`${cleanNext}${trimmedNick.slice(prevBank.length)}`);
    } else if (trimmedNick.toLowerCase().startsWith(`cartão ${prevBank.toLowerCase()}`)) {
      setNickname(`Cartão ${cleanNext}${trimmedNick.slice(`Cartão ${prevBank}`.length)}`);
    }
  }
  const canModify =
    !editingAccount ||
    isSuperAdmin ||
    editingAccount.user_id === user?.id ||
    (editingAccount.group_id !== null && isGroupAdmin);

  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    if (editingAccount) {
      setBankName(editingAccount.bank_name);
      setAccountType(editingAccount.account_type);
      setAccountNumber(editingAccount.account_number);
      setBranch(editingAccount.branch);
      setNickname(editingAccount.nickname);
      setBalanceRaw(
        editingAccount.current_balance ? String(editingAccount.current_balance).replace('.', ',') : ''
      );
      setLimitRaw(
        editingAccount.credit_limit ? String(editingAccount.credit_limit).replace('.', ',') : ''
      );
      setClosingDay(editingAccount.closing_day ? String(editingAccount.closing_day) : '');
      setDueDay(editingAccount.due_day ? String(editingAccount.due_day) : '');
    } else {
      setBankName('Nubank');
      setAccountType(initialAccountType);
      setAccountNumber('');
      setBranch('');
      setNickname('');
      setBalanceRaw('');
      setLimitRaw('');
      setClosingDay('');
      setDueDay('');
    }
  }, [open, editingAccount, initialAccountType]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canModify) return;
    if (!bankName.trim()) {
      showToast('Informe o nome do banco.', 'error');
      return;
    }

    const closingNum = Number(closingDay);
    const dueNum = Number(dueDay);

    setSubmitting(true);
    try {
      const payload = {
        group_id:
          editingAccount?.group_id ?? (workspace.type === 'group' ? workspace.group.id : null),
        bank_name: bankName.trim(),
        account_type: accountType,
        account_number: accountNumber.trim(),
        branch: branch.trim(),
        nickname: nickname.trim(),
        current_balance: balanceRaw ? parseCurrencyInput(balanceRaw) : 0,
        credit_limit: accountType === 'credit_card' && limitRaw ? parseCurrencyInput(limitRaw) : 0,
        closing_day:
          accountType === 'credit_card' && closingNum >= 1 && closingNum <= 31 ? closingNum : null,
        due_day: accountType === 'credit_card' && dueNum >= 1 && dueNum <= 31 ? dueNum : null,
      };

      if (editingAccount) {
        await editBankAccount(editingAccount.id, payload);
      } else {
        await addBankAccount(payload);
      }
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar conta/cartão.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!editingAccount || !canModify) return;
    setSubmitting(true);
    try {
      await removeBankAccount(editingAccount.id);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao excluir conta.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-900">
            {isEditing ? 'Editar Conta / Cartão' : 'Nova Conta ou Cartão'}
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

        <form id="bank-acc-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'checking', label: 'Conta Corrente', Icon: Landmark },
                { id: 'credit_card', label: 'Cartão Crédito', Icon: CreditCard },
                { id: 'savings', label: 'Poupança', Icon: PiggyBank },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                disabled={!canModify}
                onClick={() => setAccountType(id)}
                className={`p-2.5 rounded-xl border text-[11px] font-bold flex flex-col items-center gap-1 transition-all ${
                  accountType === id
                    ? 'border-sky-600 bg-sky-50 text-sky-800'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">Banco / Instituição</label>
            <div className="flex flex-wrap gap-1.5">
              {BANK_CHOICES.map((b) => (
                <button
                  key={b}
                  type="button"
                  disabled={!canModify}
                  onClick={() => handleBankNameChange(b === 'Outro banco' ? '' : b)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                    bankName === b
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {b}
                </button>
              ))}
            </div>
            <input
              type="text"
              disabled={!canModify}
              value={bankName}
              onChange={(e) => handleBankNameChange(e.target.value)}
              placeholder="Nome do banco (ex.: Inter, Nubank, C6 Bank, Itaú)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {accountType === 'credit_card' ? '4 últimos dígitos' : 'Número da conta'}
              </label>
              <input
                type="text"
                disabled={!canModify}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder={accountType === 'credit_card' ? 'Ex.: 4829' : 'Ex.: 12345-6'}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            {accountType !== 'credit_card' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Agência</label>
                <input
                  type="text"
                  disabled={!canModify}
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="Ex.: 0001"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Limite (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={!canModify}
                  value={limitRaw}
                  onChange={(e) => setLimitRaw(e.target.value)}
                  placeholder="Ex.: 5000,00"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Apelido</label>
              <input
                type="text"
                disabled={!canModify}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="Ex.: Conta da Casa"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {accountType === 'credit_card' ? 'Fatura atual (R$)' : 'Saldo atual (R$)'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                disabled={!canModify}
                value={balanceRaw}
                onChange={(e) => setBalanceRaw(e.target.value)}
                placeholder="0,00"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>

          {accountType === 'credit_card' && (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Dia fechamento</label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  disabled={!canModify}
                  value={closingDay}
                  onChange={(e) => setClosingDay(e.target.value)}
                  placeholder="Ex.: 5"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Dia vencimento</label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  disabled={!canModify}
                  value={dueDay}
                  onChange={(e) => setDueDay(e.target.value)}
                  placeholder="Ex.: 12"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>
          )}
        </form>

        {canModify && (
          <div className="shrink-0 px-5 py-3.5 pb-safe border-t border-slate-200 bg-white space-y-2">
            {confirmDelete ? (
              <div className="flex items-center justify-between gap-2 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                <span className="text-xs font-semibold text-rose-800">Excluir esta conta/cartão?</span>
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
                  form="bank-acc-form"
                  disabled={submitting}
                  className="flex-1 py-3.5 rounded-2xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-semibold text-sm shadow-md shadow-sky-600/20"
                >
                  {submitting ? 'Salvando...' : isEditing ? 'Salvar Conta / Cartão' : 'Cadastrar Conta / Cartão'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
