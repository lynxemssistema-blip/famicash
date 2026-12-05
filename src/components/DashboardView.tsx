import { useRef, useState, type ChangeEvent } from 'react';
import {
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronRight,
  Crown,
  FileBarChart2,
  Landmark,
  Plus,
  ReceiptText,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDateBR, getTodayISO } from '../lib/format';
import {
  getGroupPlanTierLabel,
  GROUP_ANNUAL_DISCOUNT_PERCENT,
  PRO_MONTHLY_PRICE,
  PRO_YEARLY_MONTHLY_EQUIV,
  PRO_YEARLY_PRICE,
} from '../lib/plans';
import type {
  BillingPlanKey,
  GoalWithContributions,
  ScheduledItem,
  TransactionWithRelations,
} from '../types/database';
import { FinancialThermometer } from './FinancialThermometer';
import { GoalsCarousel } from './GoalsCarousel';
import { TransactionFeedItem } from './TransactionFeedItem';

interface DashboardViewProps {
  onOpenQuickAdd: () => void;
  onScanReceiptFile: (file: File) => void;
  onOpenReconciliation: () => void;
  onOpenReports: () => void;
  onOpenSubscription: (plan?: BillingPlanKey, groupId?: string | null) => void;
  onEditTransaction: (tx: TransactionWithRelations) => void;
  onViewReceipt: (tx: TransactionWithRelations) => void;
  onContributeGoal: (goal: GoalWithContributions) => void;
}

export function DashboardView({
  onOpenQuickAdd,
  onScanReceiptFile,
  onOpenReconciliation,
  onOpenReports,
  onOpenSubscription,
  onEditTransaction,
  onViewReceipt,
  onContributeGoal,
}: DashboardViewProps) {
  const {
    workspace,
    isSharedGroup,
    transactions,
    scheduledItems,
    isPro,
    isPersonalPro,
    isSuperAdmin,
    activeGroupMaxMembers,
    payScheduledItem,
    setActiveTab,
    isLoadingData,
    showToast,
  } = useApp();
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [payingId, setPayingId] = useState<string | null>(null);

  const isGroup = isSharedGroup;
  const recentTransactions = transactions.slice(0, 6);
  const upcomingSchedules = scheduledItems
    .filter((item) => item.status === 'active')
    .slice(0, 3);
  const today = getTodayISO();

  async function handleQuickPay(item: ScheduledItem) {
    setPayingId(item.id);
    try {
      await payScheduledItem(item);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao registrar baixa.', 'error');
    } finally {
      setPayingId(null);
    }
  }

  function handleCameraPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      onScanReceiptFile(file);
    }
  }

  return (
    <div className="space-y-3.5">
      <FinancialThermometer />

      {/* Compact Quick Actions Grid */}
      <div>
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleCameraPick}
          className="hidden"
        />
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            aria-label="Escanear Notinha com IA"
            onClick={() => {
              if (isPro) {
                cameraInputRef.current?.click();
              } else {
                onOpenSubscription('pro_yearly');
              }
            }}
            className="rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 active:scale-[0.98] text-white p-2.5 shadow-sm shadow-emerald-600/20 flex flex-col items-start justify-between gap-2 transition-all text-left"
          >
            <span className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4" />
            </span>
            <div className="min-w-0 w-full">
              <p className="text-xs font-bold leading-tight flex items-center gap-1 truncate">
                <span className="truncate">Notinha IA</span>
                <Sparkles className="w-3 h-3 text-amber-200 shrink-0" />
              </p>
              <p className="text-[10px] text-emerald-50/85 truncate mt-0.5">
                Foto / Cupom
              </p>
            </div>
          </button>

          <button
            type="button"
            aria-label="Importar Extrato / Fatura e Conciliar"
            onClick={onOpenReconciliation}
            className="rounded-2xl bg-white hover:bg-sky-50/70 active:scale-[0.98] border border-sky-200/80 p-2.5 shadow-xs flex flex-col items-start justify-between gap-2 transition-all text-left"
          >
            <span className="w-8 h-8 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0">
              <Landmark className="w-4 h-4" />
            </span>
            <div className="min-w-0 w-full">
              <p className="text-xs font-bold text-slate-900 leading-tight truncate">
                Extrato
              </p>
              <p className="text-[10px] text-slate-500 truncate mt-0.5">
                OFX / CSV / PDF / ZIP
              </p>
            </div>
          </button>

          <button
            type="button"
            aria-label="Emitir Relatórios Financeiros"
            onClick={onOpenReports}
            className="rounded-2xl bg-white hover:bg-violet-50/70 active:scale-[0.98] border border-violet-200/80 p-2.5 shadow-xs flex flex-col items-start justify-between gap-2 transition-all text-left"
          >
            <span className="w-8 h-8 rounded-xl bg-violet-600 text-white flex items-center justify-center shrink-0">
              <FileBarChart2 className="w-4 h-4" />
            </span>
            <div className="min-w-0 w-full">
              <p className="text-xs font-bold text-slate-900 leading-tight truncate">
                Relatórios
              </p>
              <p className="text-[10px] text-slate-500 truncate mt-0.5">
                PDF / Excel
              </p>
            </div>
          </button>
        </div>

        {/* Free Real Investments Simulator Shortcut */}
        <button
          type="button"
          onClick={() => setActiveTab('investments')}
          className="mt-2 w-full rounded-2xl bg-gradient-to-r from-emerald-900 via-emerald-800 to-teal-800 hover:from-emerald-950 hover:to-teal-900 text-white px-3.5 py-2.5 flex items-center justify-between gap-2 text-left shadow-xs active:scale-[0.99] transition-all"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4 text-emerald-200" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-xs font-extrabold truncate">Simulador de Investimentos</p>
                <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[9px] font-extrabold shrink-0">
                  Novo • Grátis
                </span>
              </div>
              <p className="text-[10px] text-emerald-100/90 truncate">
                Compare Poupança, CDB, Tesouro e LCI/LCA com impostos reais
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-emerald-200 shrink-0" />
        </button>
      </div>

      {/* Main Page Subscription Hiring / Management Card (Identical options for Free and Paid) */}
      <section className="rounded-3xl bg-gradient-to-br from-slate-900 via-emerald-950 to-slate-900 text-white p-4 shadow-md space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 text-[10px] font-bold">
              <Crown className="w-3 h-3 text-amber-300" />
              {isSuperAdmin
                ? 'FamiCash Super Admin'
                : isPersonalPro
                ? 'FamiCash Pro Individual Ativo'
                : isPro
                ? 'Pro Ativo no Grupo'
                : 'Versão Grátis ativa • Planos & Pacotes'}
            </span>
            <h2 className="text-sm font-extrabold mt-1.5">
              {isGroup && workspace.type === 'group'
                ? `${getGroupPlanTierLabel(workspace.group.plan_tier)} • Até ${activeGroupMaxMembers} pessoas`
                : 'Assinaturas Individuais e Pacotes de Grupo (2 a 50 pessoas)'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenSubscription(
                isGroup ? 'group_5_yearly' : 'pro_yearly',
                isGroup && workspace.type === 'group' ? workspace.group.id : null
              )
            }
            className="text-[11px] font-bold text-amber-200 hover:text-amber-100 shrink-0"
          >
            Ver opções
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => onOpenSubscription('pro_monthly')}
            className="rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 p-2.5 text-left transition-all"
          >
            <span className="text-[10px] font-semibold text-emerald-200 block">Pro Mensal</span>
            <span className="text-xs sm:text-sm font-extrabold text-white tabular-nums">
              {formatCurrency(PRO_MONTHLY_PRICE)}
              <span className="text-[9px] font-normal text-slate-300">/mês</span>
            </span>
            <span className="text-[10px] text-emerald-300 font-bold block mt-0.5 truncate">
              Individual &rarr;
            </span>
          </button>

          <button
            type="button"
            onClick={() => onOpenSubscription('pro_yearly')}
            className="rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 p-2.5 text-left transition-all shadow-sm"
          >
            <span className="inline-block px-1.5 py-0.5 rounded bg-slate-950 text-emerald-300 text-[9px] font-extrabold uppercase">
              40% OFF
            </span>
            <span className="text-xs sm:text-sm font-extrabold tabular-nums block mt-0.5">
              {formatCurrency(PRO_YEARLY_PRICE)}
              <span className="text-[9px] font-bold">/ano</span>
            </span>
            <span className="text-[10px] font-bold block truncate">
              {formatCurrency(PRO_YEARLY_MONTHLY_EQUIV)}/mês &rarr;
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              onOpenSubscription(
                'group_5_yearly',
                isGroup && workspace.type === 'group' ? workspace.group.id : null
              )
            }
            className="rounded-2xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/40 text-amber-50 p-2.5 text-left transition-all"
          >
            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-amber-200">
              <Users className="w-3 h-3 shrink-0" />
              <span>Grupos</span>
            </span>
            <span className="text-xs font-extrabold block mt-0.5 leading-tight">
              2 a 50 pessoas
            </span>
            <span className="text-[10px] text-amber-200 font-bold block mt-0.5 truncate">
              {GROUP_ANNUAL_DISCOUNT_PERCENT}% OFF anual &rarr;
            </span>
          </button>
        </div>
      </section>

      {/* Upcoming Financings, Debt Installments & Recurring Bills */}
      {upcomingSchedules.length > 0 && (
        <section className="bg-white rounded-3xl border border-slate-100 p-4 space-y-2.5 shadow-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <CalendarClock className="w-4 h-4 text-amber-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Vencimentos e Parcelas
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('goals')}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
            >
              <span>Ver planos</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2">
            {upcomingSchedules.map((item) => {
              const isOverdue = item.next_due_date < today;
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-slate-50 border border-slate-100 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">{item.title}</p>
                    <p
                      className={`text-[11px] ${
                        isOverdue ? 'text-rose-600 font-semibold' : 'text-slate-500'
                      }`}
                    >
                      {isOverdue ? 'Atrasado: ' : 'Vence: '}
                      {formatDateBR(item.next_due_date)}
                      {item.total_installments
                        ? ` • ${item.paid_installments}/${item.total_installments}`
                        : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`font-bold tabular-nums ${
                        item.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {formatCurrency(item.amount)}
                    </span>
                    <button
                      type="button"
                      disabled={payingId === item.id}
                      onClick={() => handleQuickPay(item)}
                      title={item.type === 'income' ? 'Confirmar recebimento' : 'Registrar pagamento'}
                      className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{item.type === 'income' ? 'Receber' : 'Pagar'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <GoalsCarousel
        onContribute={onContributeGoal}
        onSeeAll={() => setActiveTab('goals')}
      />

      {/* Recent Transactions Feed */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5">
            <ReceiptText className="w-4 h-4 text-emerald-600" />
            <h2 className="text-sm font-bold text-slate-900">
              {isGroup ? 'Feed da Família' : 'Lançamentos Recentes'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
          >
            <span>Extrato completo</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {isLoadingData ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 rounded-2xl bg-white border border-slate-100 animate-pulse" />
            ))}
          </div>
        ) : recentTransactions.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-200 rounded-2xl p-6 text-center space-y-3">
            <p className="text-xs text-slate-500">
              Nenhum lançamento neste mês para este espaço financeiro.
            </p>
            <button
              type="button"
              onClick={onOpenQuickAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
            >
              <Plus className="w-4 h-4" />
              <span>Fazer primeiro lançamento</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {recentTransactions.map((tx) => (
              <TransactionFeedItem
                key={tx.id}
                transaction={tx}
                showAuthor={isGroup}
                onSelect={onEditTransaction}
                onViewReceipt={onViewReceipt}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
