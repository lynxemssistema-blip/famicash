import { useRef, useState, type ChangeEvent } from 'react';
import {
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronRight,
  Crown,
  FileBarChart2,
  Landmark,
  MessageCircle,
  Plus,
  ReceiptText,
  Scale,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDateBR, formatDisplayCurrency, getTodayISO } from '../lib/format';
import {
  getGroupPlanTierLabel,
  GROUP_ANNUAL_DISCOUNT_PERCENT,
  PRO_MONTHLY_PRICE,
  PRO_YEARLY_MONTHLY_EQUIV,
  PRO_YEARLY_PRICE,
} from '../lib/plans';
import type { GuideStep } from '../lib/onboardingGuide';
import type {
  BillingPlanKey,
  GoalWithContributions,
  ScheduledItem,
  TransactionWithRelations,
} from '../types/database';
import { FinancialThermometer } from './FinancialThermometer';
import { GoalsCarousel } from './GoalsCarousel';
import { OnboardingGuideCard } from './OnboardingGuideCard';
import type { PlanningSection } from './PlanningHubView';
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
  onOpenGroupSplit: () => void;
  onOpenWhatsAppSetup: () => void;
  onOpenPlanningSection: (section: PlanningSection) => void;
  onExecuteGuideStep: (step: GuideStep) => void;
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
  onOpenGroupSplit,
  onOpenWhatsAppSetup,
  onOpenPlanningSection,
  onExecuteGuideStep,
}: DashboardViewProps) {
  const {
    user,
    workspace,
    isSharedGroup,
    transactions,
    scheduledItems,
    categoryBudgetSummary,
    cashflowForecast,
    groupSplitSummary,
    whatsappLinked,
    activeGuideStep,
    isPro,
    isPersonalPro,
    isGroupPro,
    isSuperAdmin,
    activeGroupMaxMembers,
    hideValues,
    payScheduledItem,
    setActiveTab,
    isLoadingData,
    showToast,
  } = useApp();
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [dismissedWaTip, setDismissedWaTip] = useState(false);

  const isGroup = isSharedGroup;
  const mySplitBalance = groupSplitSummary.memberBalances.find((m) => m.userId === user?.id);
  const showSplitCard =
    isGroup &&
    (groupSplitSummary.splitTransactionCount > 0 ||
      (workspace.type === 'group' && workspace.group.group_mode === 'event'));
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
    <div className="space-y-2.5">
      <FinancialThermometer />

      <OnboardingGuideCard onExecuteStep={onExecuteGuideStep} />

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
        <div className="grid grid-cols-3 gap-1.5">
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
            className="rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 active:scale-[0.98] text-white px-2 py-1.5 shadow-xs flex items-center gap-1.5 transition-all text-left"
          >
            <span className="w-6 h-6 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <Camera className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold leading-tight flex items-center gap-0.5 truncate">
                <span className="truncate">Notinha IA</span>
                <Sparkles className="w-2.5 h-2.5 text-amber-200 shrink-0" />
              </p>
              <p className="text-[9px] text-emerald-50/85 truncate leading-tight">
                Foto / Cupom
              </p>
            </div>
          </button>

          <button
            type="button"
            aria-label="Importar Extrato / Fatura e Conciliar"
            onClick={onOpenReconciliation}
            className="rounded-xl bg-white hover:bg-sky-50/70 active:scale-[0.98] border border-sky-200/80 px-2 py-1.5 shadow-xs flex items-center gap-1.5 transition-all text-left"
          >
            <span className="w-6 h-6 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0">
              <Landmark className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-slate-900 leading-tight truncate">
                Extrato
              </p>
              <p className="text-[9px] text-slate-500 truncate leading-tight">
                OFX/CSV/PDF
              </p>
            </div>
          </button>

          <button
            type="button"
            aria-label="Emitir Relatórios Financeiros"
            onClick={onOpenReports}
            className="rounded-xl bg-white hover:bg-violet-50/70 active:scale-[0.98] border border-violet-200/80 px-2 py-1.5 shadow-xs flex items-center gap-1.5 transition-all text-left"
          >
            <span className="w-6 h-6 rounded-lg bg-violet-600 text-white flex items-center justify-center shrink-0">
              <FileBarChart2 className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-slate-900 leading-tight truncate">
                Relatórios
              </p>
              <p className="text-[9px] text-slate-500 truncate leading-tight">
                PDF / Excel
              </p>
            </div>
          </button>
        </div>

        {/* Resumo do Rateio & Acerto Pix (apenas em Grupos com rateio ativo ou modo Evento) */}
        {showSplitCard && (
          <button
            type="button"
            onClick={onOpenGroupSplit}
            className={`mt-1.5 w-full rounded-xl bg-amber-50 hover:bg-amber-100/80 border border-amber-200 px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors ${
              activeGuideStep?.id === 'group_split' ? 'guide-pulse-target' : ''
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0">
                <Scale className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold text-amber-950 truncate">
                  {groupSplitSummary.splitTransactionCount === 0
                    ? 'Grupo Evento • Pronto para rateio com Pix'
                    : mySplitBalance && mySplitBalance.netBalance > 0.01
                    ? `Rateio: você tem +${formatDisplayCurrency(mySplitBalance.netBalance, hideValues)} a receber`
                    : mySplitBalance && mySplitBalance.netBalance < -0.01
                    ? `Rateio: você deve ${formatDisplayCurrency(Math.abs(mySplitBalance.netBalance), hideValues)}`
                    : `Rateio quitado • ${groupSplitSummary.splitTransactionCount} despesa(s)`}
                </p>
                <p className="text-[9.5px] text-amber-800 truncate">
                  {groupSplitSummary.suggestedTransfers.length > 0
                    ? `${groupSplitSummary.suggestedTransfers.length} acerto(s) pendente(s) via Pix Copia e Cola`
                    : 'Abrir painel de Rateio, Pix e Link para convidados'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-amber-700 shrink-0" />
          </button>
        )}

        {/* Free Real Investments Simulator Shortcut (only in Personal space to reduce duplication in Groups) */}
        {!isGroup && (
          <button
            type="button"
            onClick={() => setActiveTab('investments')}
            className="mt-1.5 w-full rounded-xl bg-gradient-to-r from-emerald-900 via-emerald-800 to-teal-800 hover:from-emerald-950 hover:to-teal-900 text-white px-2.5 py-2 flex items-center justify-between gap-2 text-left shadow-xs active:scale-[0.99] transition-all"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-200" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-[11px] font-extrabold truncate">Simulador de Investimentos</p>
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[9px] font-extrabold shrink-0">
                    Novo • Grátis
                  </span>
                </div>
                <p className="text-[9px] text-emerald-100/90 truncate">
                  Poupança, CDB, Tesouro e LCI/LCA com impostos reais
                </p>
              </div>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
          </button>
        )}

        {/* Atalho discreto para Orçamento 50-30-20 e Previsão 90d */}
        {(categoryBudgetSummary.overBudgetCount > 0 || categoryBudgetSummary.warningCount > 0) ? (
          <button
            type="button"
            onClick={() => onOpenPlanningSection('budget')}
            className="mt-1.5 w-full rounded-xl bg-amber-50 hover:bg-amber-100/80 border border-amber-200 px-2.5 py-1.5 flex items-center justify-between gap-2 text-left transition-colors"
          >
            <span className="text-[10.5px] font-bold text-amber-950 truncate">
              {categoryBudgetSummary.overBudgetCount > 0
                ? `${categoryBudgetSummary.overBudgetCount} categoria(s) estourou o teto mensal`
                : `${categoryBudgetSummary.warningCount} categoria(s) acima de 75% do limite`}
            </span>
            <span className="text-[10px] font-extrabold text-amber-800 shrink-0">
              Ver Orçamento →
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onOpenPlanningSection('forecast')}
            className="mt-1.5 w-full rounded-xl bg-white hover:bg-slate-50 border border-slate-200/80 px-2.5 py-1.5 flex items-center justify-between gap-2 text-left transition-colors"
          >
            <span className="text-[10.5px] font-semibold text-slate-600 truncate">
              Previsão 90d:{' '}
              <strong
                className={
                  cashflowForecast.projected90 < 0 ? 'text-rose-600' : 'text-emerald-700'
                }
              >
                {formatDisplayCurrency(cashflowForecast.projected90, hideValues)}
              </strong>{' '}
              • Cartões & 50-30-20
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>
        )}

        {/* Atalho suave para conectar Assistente WhatsApp */}
        {!whatsappLinked && !dismissedWaTip && (
          <div className="mt-1.5 rounded-xl bg-emerald-50/90 border border-emerald-200/80 px-2.5 py-1.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenWhatsAppSetup}
              className="flex items-center gap-2 min-w-0 flex-1 text-left"
            >
              <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="text-[10.5px] font-bold text-emerald-950 truncate">
                Lançar por áudio ou foto direto no WhatsApp →
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDismissedWaTip(true)}
              aria-label="Fechar dica do WhatsApp"
              className="text-[10px] font-bold text-emerald-700 px-1"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      {/* Upcoming Financings, Debt Installments & Recurring Bills */}
      {upcomingSchedules.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-100 p-3 space-y-2 shadow-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <CalendarClock className="w-3.5 h-3.5 text-amber-600" />
              <h2 className="text-xs font-bold text-slate-900">
                Vencimentos e Parcelas
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('goals')}
              className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
            >
              <span>Ver planos</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-1.5">
            {upcomingSchedules.map((item) => {
              const isOverdue = item.next_due_date < today;
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-100 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate text-xs">{item.title}</p>
                    <p
                      className={`text-[10px] ${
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
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`font-bold tabular-nums text-xs ${
                        item.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {formatDisplayCurrency(item.amount, hideValues)}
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
      <section className="space-y-1.5">
        <div className="flex items-center justify-between px-0.5">
          <div className="flex items-center gap-1.5">
            <ReceiptText className="w-3.5 h-3.5 text-emerald-600" />
            <h2 className="text-xs font-bold text-slate-900">
              {isGroup ? 'Feed da Família' : 'Lançamentos Recentes'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
          >
            <span>Extrato completo</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {isLoadingData ? (
          <div className="space-y-1.5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded-xl bg-white border border-slate-100 animate-pulse" />
            ))}
          </div>
        ) : recentTransactions.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-200 rounded-xl p-4 text-center space-y-2">
            <p className="text-[11px] text-slate-500">
              Nenhum lançamento neste mês para este espaço financeiro.
            </p>
            <button
              type="button"
              onClick={onOpenQuickAdd}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Fazer primeiro lançamento</span>
            </button>
          </div>
        ) : (
          <div className="space-y-1.5">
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

      {/* Main Page Subscription Hiring / Management Card (Identical options for Free and Paid) */}
      <section className="rounded-2xl bg-gradient-to-br from-slate-900 via-emerald-950 to-slate-900 text-white p-3 shadow-sm space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 text-[9.5px] font-bold">
              <Crown className="w-2.5 h-2.5 text-amber-300" />
              {isSuperAdmin
                ? 'FamiCash Super Admin'
                : isGroup && isGroupPro
                ? 'Pacote do Grupo Ativo'
                : isPersonalPro
                ? 'FamiCash Pro Individual Ativo'
                : isPro
                ? 'Pro Ativo no Grupo'
                : 'Versão Grátis ativa • Planos & Pacotes'}
            </span>
            <h2 className="text-xs font-extrabold mt-1">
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
            className="text-[10px] font-bold text-amber-200 hover:text-amber-100 shrink-0"
          >
            Ver opções
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => onOpenSubscription('pro_monthly')}
            className="rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 p-2 text-left transition-all"
          >
            <span className="text-[9.5px] font-semibold text-emerald-200 block">Pro Mensal</span>
            <span className="text-xs font-extrabold text-white tabular-nums">
              {formatCurrency(PRO_MONTHLY_PRICE)}
              <span className="text-[8.5px] font-normal text-slate-300">/mês</span>
            </span>
            <span className="text-[9.5px] text-emerald-300 font-bold block mt-0.5 truncate">
              Individual &rarr;
            </span>
          </button>

          <button
            type="button"
            onClick={() => onOpenSubscription('pro_yearly')}
            className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 p-2 text-left transition-all shadow-sm"
          >
            <span className="inline-block px-1 py-0.5 rounded bg-slate-950 text-emerald-300 text-[8.5px] font-extrabold uppercase">
              40% OFF
            </span>
            <span className="text-xs font-extrabold tabular-nums block mt-0.5">
              {formatCurrency(PRO_YEARLY_PRICE)}
              <span className="text-[8.5px] font-bold">/ano</span>
            </span>
            <span className="text-[9.5px] font-bold block truncate">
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
            className="rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/40 text-amber-50 p-2 text-left transition-all"
          >
            <span className="inline-flex items-center gap-0.5 text-[9.5px] font-extrabold text-amber-200">
              <Users className="w-2.5 h-2.5 shrink-0" />
              <span>Grupos</span>
            </span>
            <span className="text-[11px] font-extrabold block mt-0.5 leading-tight">
              2 a 50 pessoas
            </span>
            <span className="text-[9.5px] text-amber-200 font-bold block mt-0.5 truncate">
              {GROUP_ANNUAL_DISCOUNT_PERCENT}% OFF anual &rarr;
            </span>
          </button>
        </div>
      </section>
    </div>
  );
}
