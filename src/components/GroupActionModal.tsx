import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Lock, PartyPopper, Users, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { parseCurrencyInput } from '../lib/format';
import { FREE_MAX_GROUPS } from '../lib/plans';
import type { GroupMode } from '../types/database';

interface GroupActionModalProps {
  open: boolean;
  onClose: () => void;
  initialMode?: 'personal' | 'create' | 'join';
  onUpgradeRequired?: (reason: string) => void;
}

export function GroupActionModal({
  open,
  onClose,
  initialMode = 'create',
  onUpgradeRequired,
}: GroupActionModalProps) {
  const { sharedGroups, isPro, createPersonalAccount, createGroup, joinGroup, showToast } = useApp();
  const [tab, setTab] = useState<'personal' | 'create' | 'join'>(initialMode);
  const [groupName, setGroupName] = useState('');
  const [groupMode, setGroupMode] = useState<GroupMode>('continuous');
  const [eventDate, setEventDate] = useState('');
  const [budgetRaw, setBudgetRaw] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialMode);
    }
  }, [open, initialMode]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (tab === 'personal') {
        if (!groupName.trim()) {
          showToast('Informe o nome da conta individual.', 'error');
          return;
        }
        const limit = parseCurrencyInput(budgetRaw);
        await createPersonalAccount(groupName.trim(), limit);
        setGroupName('');
        setBudgetRaw('');
        onClose();
      } else if (tab === 'create') {
        if (!isPro && sharedGroups.length >= FREE_MAX_GROUPS && onUpgradeRequired) {
          onClose();
          onUpgradeRequired(
            'A Versão Grátis já inclui 1 grupo compartilhado completo. Assine o FamiCash Pro para criar grupos ilimitados (família, churrascos, festas e viagens).'
          );
          return;
        }
        if (!groupName.trim()) {
          showToast('Informe o nome do grupo familiar.', 'error');
          return;
        }
        const limit = parseCurrencyInput(budgetRaw);
        await createGroup(groupName.trim(), limit, groupMode, groupMode === 'event' ? eventDate || null : null);
        setGroupName('');
        setBudgetRaw('');
        setGroupMode('continuous');
        setEventDate('');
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
          <h2 className="text-base font-bold text-slate-900">
            {tab === 'personal' ? 'Nova Conta Individual' : 'Grupo Compartilhado'}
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

        <div className="grid grid-cols-3 bg-slate-100 p-1 rounded-2xl text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setTab('personal')}
            className={`py-2.5 px-1.5 rounded-xl flex items-center justify-center gap-1 transition-all ${
              tab === 'personal' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-500'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span className="truncate">Conta Privada</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('create')}
            className={`py-2.5 px-1.5 rounded-xl flex items-center justify-center gap-1 transition-all ${
              tab === 'create' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span className="truncate">Criar Grupo</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('join')}
            className={`py-2.5 px-1.5 rounded-xl flex items-center justify-center gap-1 transition-all ${
              tab === 'join' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span className="truncate">Entrar (Código)</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {tab === 'personal' ? (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nome da Conta Individual (Privada)
                </label>
                <input
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Ex.: Minha Loja, Reserva, Cartão Extra"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  required
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  100% privada sob o mesmo login e senha — ninguém além de você tem acesso e os dados não se misturam com outras contas ou grupos.
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Teto mensal desta conta (R$) — opcional
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={budgetRaw}
                  onChange={(e) => setBudgetRaw(e.target.value)}
                  placeholder="Ex.: 3500,00"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </>
          ) : tab === 'create' ? (
            <>
              <div>
                <label htmlFor="group-create-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nome do Grupo Compartilhado
                </label>
                <input
                  id="group-create-name"
                  name="groupName"
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Ex.: Família Silva, Churrasco, Viagem"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  required
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Modo do Grupo
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setGroupMode('continuous')}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      groupMode === 'continuous'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs font-bold flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Casa / Contínuo</span>
                    </p>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Família, casal ou república mensal
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupMode('event')}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      groupMode === 'event'
                        ? 'border-amber-500 bg-amber-50 text-amber-950'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs font-bold flex items-center gap-1">
                      <PartyPopper className="w-3.5 h-3.5 text-amber-600" />
                      <span>Evento &amp; Rateio</span>
                    </p>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Churrasco, viagem ou festa com Pix
                    </p>
                  </button>
                </div>
              </div>

              {groupMode === 'event' && (
                <div>
                  <label htmlFor="group-event-date" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Data do evento (opcional)
                  </label>
                  <input
                    id="group-event-date"
                    name="eventDate"
                    type="date"
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              )}

              <div>
                <label htmlFor="group-create-budget" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Orçamento mensal do grupo (R$) — opcional
                </label>
                <input
                  id="group-create-budget"
                  name="groupBudget"
                  type="text"
                  inputMode="decimal"
                  value={budgetRaw}
                  onChange={(e) => setBudgetRaw(e.target.value)}
                  placeholder="Ex.: 6500,00"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Usado no Semáforo de Realidade para alertar o grupo quando os gastos passarem de 75%.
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
                Peça o código de convite ao administrador do grupo. Suas contas individuais continuam 100% privadas.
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
              : tab === 'personal'
              ? 'Criar Conta Individual Privada'
              : tab === 'create'
              ? 'Criar Grupo e Gerar Convite'
              : 'Entrar no Grupo'}
          </button>
        </form>
      </div>
    </div>
  );
}
