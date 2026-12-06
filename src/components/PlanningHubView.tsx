import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  Landmark,
  Pencil,
  PieChart,
  Plus,
  Repeat,
  Target,
  TrendingUp,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatDateBR, formatDisplayCurrency, getTodayISO } from '../lib/format';
import type {
  BankAccount,
  GoalWithContributions,
  ScheduledItem,
  ScheduledItemKind,
} from '../types/database';
import { BankLogoBadge } from './BankLogoBadge';
import { CashflowForecastPanel } from './CashflowForecastPanel';
import { CategoryBudgetPanel } from './CategoryBudgetPanel';
import { CreditCardsPanel } from './CreditCardsPanel';
import { GoalsView } from './GoalsView';

export type PlanningSection = 'schedules' | 'accounts' | 'budget' | 'forecast' | 'goals';

interface PlanningHubViewProps {
  initialSection?: PlanningSection;
  onNewGoal: () => void;
  onEditGoal: (goal: GoalWithContributions) => void;
  onContributeGoal: (goal: GoalWithContributions) => void;
  onNewAccount: () => void;
  onNewCreditCard?: () => void;
  onEditAccount: (acc: BankAccount) => void;
  onNewScheduledItem: () => void;
  onEditScheduledItem: (item: ScheduledItem) => void;
  onOpenReconciliation: () => void;
  onNewCardPurchase?: () => void;
}

type KindFilter = 'all' | ScheduledItemKind | 'completed';

const KIND_LABELS: Record<ScheduledItemKind, string> = {
  financing: 'Financiamento',
  debt_installment: 'Parcela / Dívida',
  recurring: 'Recorrente',
  scheduled: 'Programado',
};

function isoDiffDays(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.slice(0, 10).split('-').map(Number);
  const [y2, m2, d2] = toIso.slice(0, 10).split('-').map(Number);
  return Math.round(
    (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000
  );
}

export function PlanningHubView({
  initialSection,
  onNewGoal,
  onEditGoal,
  onContributeGoal,
  onNewAccount,
  onNewCreditCard,
  onEditAccount,
  onNewScheduledItem,
  onEditScheduledItem,
  onOpenReconciliation,
  onNewCardPurchase,
}: PlanningHubViewProps) {
  const {
    isSharedGroup,
    bankAccounts,
    scheduledItems,
    hideValues,
    activeGuideStep,
    payScheduledItem,
    setActiveTab,
    showToast,
  } = useApp();
  const [section, setSection] = useState<PlanningSection>(initialSection ?? 'schedules');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [payingId, setPayingId] = useState<string | null>(null);

  useEffect(() => {
    if (initialSection) {
      setSection(initialSection);
    }
  }, [initialSection]);

  const today = getTodayISO();
  const isGroup = isSharedGroup;

  const kpis = useMemo(() => {
    let monthlyPayable = 0;
    let remainingDebt = 0;
    let receivable = 0;

    for (const item of scheduledItems) {
      if (item.status !== 'active') continue;
      if (item.type === 'expense') {
        monthlyPayable += item.amount;
        if (item.total_installments && item.total_installments > item.paid_installments) {
          remainingDebt += (item.total_installments - item.paid_installments) * item.amount;
        }
      } else {
        receivable += item.amount;
      }
    }

    return { monthlyPayable, remainingDebt, receivable };
  }, [scheduledItems]);

  const filteredItems = useMemo(() => {
    return scheduledItems.filter((item) => {
      if (kindFilter === 'completed') return item.status === 'completed';
      if (item.status === 'completed') return false;
      if (kindFilter === 'all') return true;
      return item.kind === kindFilter;
    });
  }, [scheduledItems, kindFilter]);

  async function handlePay(item: ScheduledItem) {
    setPayingId(item.id);
    try {
      await payScheduledItem(item);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao registrar pagamento.', 'error');
    } finally {
      setPayingId(null);
    }
  }

  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={() => setActiveTab('investments')}
        className="w-full rounded-xl bg-emerald-50 hover:bg-emerald-100/80 border border-emerald-200 px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <TrendingUp className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold text-emerald-950 truncate">
              Simulador e Guia de Investimentos (Grátis)
            </p>
            <p className="text-[9.5px] text-emerald-800 truncate">
              Projeções reais em CDB, Tesouro, LCI/LCA e Poupança
            </p>
          </div>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[9.5px] font-bold shrink-0">
          Abrir
        </span>
      </button>

      {/* Sub-navigation Pills (horizontally scrollable cleanly on 390px) */}
      <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-xl text-[11px] font-bold overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => setSection('schedules')}
          className={`py-1.5 px-2.5 rounded-lg flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-all ${
            section === 'schedules'
              ? 'bg-white text-slate-900 shadow-xs'
              : activeGuideStep?.targetHint === 'planning_schedules'
              ? 'guide-pulse-target bg-emerald-50 text-emerald-800'
              : 'text-slate-600'
          }`}
        >
          <Repeat className="w-3 h-3 text-emerald-600" />
          <span>Contas</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('accounts')}
          className={`py-1.5 px-2.5 rounded-lg flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-all ${
            section === 'accounts'
              ? 'bg-white text-slate-900 shadow-xs'
              : activeGuideStep?.targetHint === 'planning_accounts'
              ? 'guide-pulse-target bg-emerald-50 text-emerald-800'
              : 'text-slate-600'
          }`}
        >
          <Landmark className="w-3 h-3 text-sky-600" />
          <span>Cartões ({bankAccounts.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('budget')}
          className={`py-1.5 px-2.5 rounded-lg flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-all ${
            section === 'budget'
              ? 'bg-white text-slate-900 shadow-xs'
              : activeGuideStep?.targetHint === 'planning_budget'
              ? 'guide-pulse-target bg-emerald-50 text-emerald-800'
              : 'text-slate-600'
          }`}
        >
          <PieChart className="w-3 h-3 text-violet-600" />
          <span>Orçamento</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('forecast')}
          className={`py-1.5 px-2.5 rounded-lg flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-all ${
            section === 'forecast' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          <TrendingUp className="w-3 h-3 text-indigo-600" />
          <span>Previsão 90d</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('goals')}
          className={`py-1.5 px-2.5 rounded-lg flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-all ${
            section === 'goals'
              ? 'bg-white text-slate-900 shadow-xs'
              : activeGuideStep?.targetHint === 'planning_goals'
              ? 'guide-pulse-target bg-emerald-50 text-emerald-800'
              : 'text-slate-600'
          }`}
        >
          <Target className="w-3 h-3 text-amber-600" />
          <span>Metas</span>
        </button>
      </div>

      {/* SECTION 1: FINANCIAMENTOS, PARCELAS, RECORRENTES & PROGRAMADOS */}
      {section === 'schedules' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 font-display">
                {isGroup ? 'Compromissos da Família' : 'Meus Compromissos'}
              </h2>
              <p className="text-[11px] text-slate-500">
                Financiamentos, parcelas, fixas e programações
              </p>
            </div>
            <button
              type="button"
              onClick={onNewScheduledItem}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs shrink-0 ${
                activeGuideStep?.targetHint === 'planning_schedules' ? 'guide-pulse-target' : ''
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova</span>
            </button>
          </div>

          {/* KPIs */}
          <div className="grid grid-cols-3 gap-1.5 text-xs">
            <div className="bg-white rounded-xl border border-slate-100 p-2">
              <p className="text-[9.5px] font-semibold text-slate-400">Fixo / Mês</p>
              <p className="font-extrabold text-rose-600 tabular-nums mt-0.5 text-[11px]">
                {formatDisplayCurrency(kpis.monthlyPayable, hideValues)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-100 p-2">
              <p className="text-[9.5px] font-semibold text-slate-400">Saldo Devedor</p>
              <p className="font-extrabold text-slate-900 tabular-nums mt-0.5 text-[11px]">
                {formatDisplayCurrency(kpis.remainingDebt, hideValues)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-100 p-2">
              <p className="text-[9.5px] font-semibold text-slate-400">A Receber</p>
              <p className="font-extrabold text-emerald-600 tabular-nums mt-0.5 text-[11px]">
                {formatDisplayCurrency(kpis.receivable, hideValues)}
              </p>
            </div>
          </div>

          {/* Kind Filter Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {(
              [
                { id: 'all', label: 'Ativos' },
                { id: 'financing', label: 'Financiamentos' },
                { id: 'debt_installment', label: 'Parcelas/Dívidas' },
                { id: 'recurring', label: 'Recorrentes' },
                { id: 'scheduled', label: 'Programados' },
                { id: 'completed', label: 'Quitados' },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setKindFilter(chip.id)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  kindFilter === chip.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Items List */}
          {filteredItems.length === 0 ? (
            <div className="bg-white rounded-3xl border border-dashed border-slate-200 p-7 text-center space-y-2.5">
              <CalendarClock className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="text-sm font-bold text-slate-800">Nenhuma programação cadastrada aqui</p>
              <p className="text-xs text-slate-500">
                Controle financiamentos, compras parceladas, contas mensais e recebimentos previstos da família.
              </p>
              <button
                type="button"
                onClick={onNewScheduledItem}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
              >
                <Plus className="w-4 h-4" />
                <span>Cadastrar agora</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredItems.map((item) => {
                const daysUntil = isoDiffDays(today, item.next_due_date);
                const overdue = item.status === 'active' && daysUntil < 0;
                const dueSoon = item.status === 'active' && daysUntil >= 0 && daysUntil <= 5;
                const hasInstallments = Boolean(item.total_installments && item.total_installments > 0);
                const pct = hasInstallments
                  ? Math.min(100, Math.round((item.paid_installments / item.total_installments!) * 100))
                  : 0;
                const remainingAmount = hasInstallments
                  ? Math.max(0, (item.total_installments! - item.paid_installments) * item.amount)
                  : 0;

                return (
                  <div
                    key={item.id}
                    className="bg-white rounded-xl border border-slate-100 p-3 space-y-2 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[9.5px] font-bold">
                            {KIND_LABELS[item.kind]}
                          </span>
                          {item.status === 'completed' ? (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9.5px] font-bold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-2.5 h-2.5" /> Quitado
                            </span>
                          ) : overdue ? (
                            <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[9.5px] font-bold">
                              Atrasado ({Math.abs(daysUntil)}d)
                            </span>
                          ) : dueSoon ? (
                            <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[9.5px] font-bold">
                              {daysUntil === 0 ? 'Vence hoje' : `Vence em ${daysUntil}d`}
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-500">
                              Próx.: {formatDateBR(item.next_due_date)}
                            </span>
                          )}
                        </div>
                        <h3 className="text-xs font-bold text-slate-900 mt-1 truncate">
                          {item.title}
                        </h3>
                      </div>

                      <div className="text-right shrink-0">
                        <p
                          className={`text-xs font-extrabold tabular-nums ${
                            item.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          {hideValues
                            ? formatDisplayCurrency(item.amount, true)
                            : `${item.type === 'income' ? '+' : '-'} ${formatDisplayCurrency(item.amount, false)}`}
                        </p>
                        {item.notes && (
                          <p className="text-[9.5px] text-slate-400 truncate max-w-[125px]">
                            {item.notes}
                          </p>
                        )}
                      </div>
                    </div>

                    {hasInstallments && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-slate-600">
                          <span>
                            Parcelas: <strong>{item.paid_installments}/{item.total_installments}</strong> ({pct}%)
                          </span>
                          <span className="tabular-nums">
                            Restam {formatDisplayCurrency(remainingAmount, hideValues)}
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => onEditScheduledItem(item)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Editar</span>
                      </button>

                      {item.status === 'active' && (
                        <button
                          type="button"
                          disabled={payingId === item.id}
                          onClick={() => handlePay(item)}
                          className={`px-3 py-1 rounded-lg text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors disabled:opacity-50 ${
                            item.type === 'income'
                              ? 'bg-emerald-600 hover:bg-emerald-700'
                              : 'bg-slate-900 hover:bg-slate-800'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>
                            {payingId === item.id
                              ? 'Registrando...'
                              : item.type === 'income'
                              ? 'Confirmar Recebimento'
                              : 'Registrar Pagamento'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: BANCOS & CARTÕES DE CRÉDITO */}
      {section === 'accounts' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 font-display">
                Contas Bancárias e Cartões
              </h2>
              <p className="text-xs text-slate-500">
                Faturas por ciclo, parcelamento e conciliação automática
              </p>
            </div>
            <button
              type="button"
              onClick={onNewAccount}
              className={`inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shadow-sm shrink-0 ${
                activeGuideStep?.targetHint === 'planning_accounts' ? 'guide-pulse-target' : ''
              }`}
            >
              <Plus className="w-4 h-4" />
              <span>Nova Conta</span>
            </button>
          </div>

          <CreditCardsPanel
            onNewAccount={onNewCreditCard ?? onNewAccount}
            onNewCardPurchase={onNewCardPurchase}
          />

          <button
            type="button"
            onClick={onOpenReconciliation}
            className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-md shadow-sky-600/20"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Importar Extrato / Fatura de Cartão e Conciliar</span>
          </button>

          {bankAccounts.length === 0 ? (
            <div className="bg-white rounded-3xl border border-dashed border-slate-200 p-7 text-center space-y-2.5">
              <CreditCard className="w-8 h-8 text-sky-500 mx-auto" />
              <p className="text-sm font-bold text-slate-800">Nenhuma conta ou cartão cadastrado</p>
              <p className="text-xs text-slate-500">
                Cadastre suas contas (Nubank, C6, Itaú, BB...) ou importe um extrato para o sistema criar e identificar automaticamente.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {bankAccounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onEditAccount(acc)}
                  className="w-full flex items-center justify-between gap-2.5 p-3 rounded-xl bg-white border border-slate-100 hover:border-sky-200 text-left transition-all shadow-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <BankLogoBadge bankName={acc.bank_name} />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {acc.nickname || acc.bank_name}
                      </p>
                      <p className="text-[10px] text-slate-500 truncate">
                        {acc.bank_name} •{' '}
                        {acc.account_type === 'credit_card'
                          ? `Cartão${acc.account_number ? ` final ${acc.account_number}` : ''}`
                          : acc.account_type === 'savings'
                          ? `Poupança${acc.account_number ? ` ${acc.account_number}` : ''}`
                          : `Conta${acc.account_number ? ` ${acc.account_number}` : ''}`}
                        {acc.due_day ? ` • Venc. dia ${acc.due_day}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`text-xs font-extrabold tabular-nums ${
                        acc.account_type === 'credit_card' ? 'text-rose-600' : 'text-slate-900'
                      }`}
                    >
                      {formatDisplayCurrency(acc.current_balance, hideValues)}
                    </p>
                    {acc.account_type === 'credit_card' && acc.credit_limit > 0 && (
                      <p className="text-[9.5px] text-slate-400 tabular-nums">
                        Limite: {formatDisplayCurrency(acc.credit_limit, hideValues)}
                      </p>
                    )}
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-600 mt-0.5">
                      <Pencil className="w-2.5 h-2.5" />
                      <span>Editar</span>
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: ORÇAMENTO POR CATEGORIA & 50-30-20 */}
      {section === 'budget' && <CategoryBudgetPanel />}

      {/* SECTION 4: PREVISÃO 30/60/90D & ASSINATURAS */}
      {section === 'forecast' && <CashflowForecastPanel />}

      {/* SECTION 5: METAS */}
      {section === 'goals' && (
        <GoalsView
          onNewGoal={onNewGoal}
          onEditGoal={onEditGoal}
          onContribute={onContributeGoal}
        />
      )}
    </div>
  );
}
