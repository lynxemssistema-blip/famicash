import { useState, type FormEvent } from 'react';
import { KeyRound, Users, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { parseCurrencyInput } from '../lib/format';
import { FREE_MAX_GROUPS } from '../lib/plans';

interface GroupActionModalProps {
  open: boolean;
  onClose: () => void;
  initialMode?: 'create' | 'join';
  onUpgradeRequired?: (reason: string) => void;
}

export function GroupActionModal({
  open,
  onClose,
  initialMode = 'create',
  onUpgradeRequired,
}: GroupActionModalProps) {
  const { groups, isPro, createGroup, joinGroup, showToast } = useApp();
  const [tab, setTab] = useState<'create' | 'join'>(initialMode);
  const [groupName, setGroupName] = useState('');
  const [budgetRaw, setBudgetRaw] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (tab === 'create') {
        if (!isPro && groups.length >= FREE_MAX_GROUPS && onUpgradeRequired) {
          onClose();
          onUpgradeRequired(
            'A Versão Grátis já inclui 1 grupo completo. Assine o FamiCash Pro para criar grupos ilimitados (família, churrascos, festas e viagens).'
          );
          return;
        }
        if (!groupName.trim()) {
          showToast('Informe o nome do grupo familiar.', 'error');
          return;
        }
        const limit = parseCurrencyInput(budgetRaw);
        await createGroup(groupName.trim(), limit);
        setGroupName('');
        setBudgetRaw('');
        onClose();
      } else {
        if (!inviteCode.trim()) {
          showToast('Informe o código de convite (ex.: FAM-8492).', 'error');
          return;
        }
        await joinGroup(inviteCode.trim());
        setInviteCode('');
        onClose();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Operação não concluída.';
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-safe space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">Grupo Familiar</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-2 rounded-full bg-slate-100 text-slate-500 hover:text-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-2xl text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTab('create')}
            className={`py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
              tab === 'create' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Criar Grupo</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('join')}
            className={`py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
              tab === 'join' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Entrar com Código</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {tab === 'create' ? (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nome do Grupo Familiar
                </label>
                <input
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Ex.: Família Silva"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Orçamento mensal da família (R$) — opcional
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={budgetRaw}
                  onChange={(e) => setBudgetRaw(e.target.value)}
                  placeholder="Ex.: 6500,00"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Usado no Semáforo de Realidade para alertar a família quando os gastos passarem de 75%.
                </p>
              </div>
            </>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Código de Convite
              </label>
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="Ex.: FAM-8492"
                className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm font-mono uppercase tracking-widest focus:outline-none focus:ring-2 focus:ring-emerald-500"
                required
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Peça o código de convite ao administrador do grupo familiar. Sua carteira individual continua 100% privada.
              </p>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm transition-all"
          >
            {submitting
              ? 'Processando...'
              : tab === 'create'
              ? 'Criar Grupo e Gerar Convite'
              : 'Entrar no Grupo'}
          </button>
        </form>
      </div>
    </div>
  );
}
