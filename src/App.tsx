import { useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { BankAccountFormModal } from './components/BankAccountFormModal';
import { BankReconciliationModal } from './components/BankReconciliationModal';
import { BottomNav } from './components/BottomNav';
import { ContributeModal } from './components/ContributeModal';
import { DashboardView } from './components/DashboardView';
import { FamilyProfileView } from './components/FamilyProfileView';
import { FinancialReportModal } from './components/FinancialReportModal';
import { ForcePasswordChangeScreen } from './components/ForcePasswordChangeScreen';
import { GoalFormModal } from './components/GoalFormModal';
import { GroupActionModal } from './components/GroupActionModal';
import { Header } from './components/Header';
import { InvestmentsView } from './components/InvestmentsView';
import { LedgerView } from './components/LedgerView';
import { PlanningHubView, type PlanningSection } from './components/PlanningHubView';
import { PublicSplitView } from './components/PublicSplitView';
import { QuickTransactionModal } from './components/QuickTransactionModal';
import { ReceiptViewerModal } from './components/ReceiptViewerModal';
import { ScheduledItemFormModal } from './components/ScheduledItemFormModal';
import { SubscriptionModal } from './components/SubscriptionModal';
import { SuperAdminView } from './components/SuperAdminView';
import { Toast } from './components/Toast';
import { WorkspaceSelectionScreen } from './components/WorkspaceSelectionScreen';
import { WorkspaceSwitcherModal } from './components/WorkspaceSwitcherModal';
import { AppProvider, useApp } from './context/AppContext';
import type { GuideStep } from './lib/onboardingGuide';
import { isBillingPlanKey } from './lib/plans';
import { consumePendingSharedReceipt } from './lib/sharedReceipt';
import type { ReportFilter } from './lib/reports';
import {
  getNextWorkerPollDelayMs,
  isWaAutoRunnerEnabled,
  tryAcquireWorkerLease,
  WA_AUTO_RUNNER_CHANGE_EVENT,
  WA_QUEUE_UPDATED_EVENT,
  WA_WORKER_TICK_EVENT,
} from './lib/waAutoRunner';
import { runEvolutionWorkerStep } from './services/evolutionService';
import type {
  BankAccount,
  BankAccountType,
  BillingPlanKey,
  GoalWithContributions,
  ScheduledItem,
  TransactionWithRelations,
} from './types/database';

function AppShell() {
  const {
    mode,
    user,
    isInitializing,
    mustChangePassword,
    needsWorkspaceSelection,
    activeTab,
    setActiveTab,
    isPro,
    isSuperAdmin,
    showToast,
  } = useApp();

  const [publicSplitToken, setPublicSplitToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const raw = new URLSearchParams(window.location.search).get('rateio')?.trim();
    return raw || null;
  });
  const [familySubTab, setFamilySubTab] = useState<'split' | 'group' | 'profile' | 'whatsapp' | 'lgpd' | undefined>(undefined);
  const [planningSection, setPlanningSection] = useState<PlanningSection | undefined>(undefined);

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [groupActionOpen, setGroupActionOpen] = useState(false);
  const [groupActionInitialMode, setGroupActionInitialMode] = useState<
    'personal' | 'create' | 'join'
  >('create');

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TransactionWithRelations | null>(null);
  const [pendingReceiptFile, setPendingReceiptFile] = useState<File | null>(null);
  const [viewingReceiptTx, setViewingReceiptTx] = useState<TransactionWithRelations | null>(null);

  const [goalFormOpen, setGoalFormOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<GoalWithContributions | null>(null);
  const [contributeGoal, setContributeGoal] = useState<GoalWithContributions | null>(null);

  const [reconciliationOpen, setReconciliationOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportInitialFilter, setReportInitialFilter] = useState<Partial<ReportFilter> | undefined>(
    undefined
  );
  const [subscriptionModalOpen, setSubscriptionModalOpen] = useState(false);
  const [subscriptionInitialPlan, setSubscriptionInitialPlan] = useState<BillingPlanKey>('pro_yearly');
  const [subscriptionGroupId, setSubscriptionGroupId] = useState<string | null>(null);
  const [upgradeReason, setUpgradeReason] = useState<string | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountModalInitialType, setAccountModalInitialType] =
    useState<BankAccountType>('checking');
  const [editingAccount, setEditingAccount] = useState<BankAccount | null>(null);
  const [scheduledModalOpen, setScheduledModalOpen] = useState(false);
  const [editingScheduled, setEditingScheduled] = useState<ScheduledItem | null>(null);

  // Open pending plan modal right after user logs in or signs up from landing page plan CTA
  useEffect(() => {
    if (!user || mustChangePassword) return;
    const pendingPlan = window.sessionStorage.getItem('famicash_pending_plan');
    if (isBillingPlanKey(pendingPlan)) {
      window.sessionStorage.removeItem('famicash_pending_plan');
      setSubscriptionInitialPlan(pendingPlan);
      setSubscriptionGroupId(null);
      setUpgradeReason(null);
      setSubscriptionModalOpen(true);
    }
  }, [user, mustChangePassword]);

  // Consume Pix receipt / image / PDF shared directly via PWA Web Share Target
  useEffect(() => {
    if (!user || mustChangePassword) return;
    let active = true;
    consumePendingSharedReceipt().then((shared) => {
      if (!active || !shared?.file) return;
      if (!isPro) {
        openSubscription(
          'pro_yearly',
          'A leitura automática de comprovantes Pix compartilhados no PWA faz parte do FamiCash Pro.'
        );
        return;
      }
      setEditingTx(null);
      setPendingReceiptFile(shared.file);
      setQuickAddOpen(true);
      showToast('Comprovante recebido! Agente IA lendo os dados...', 'info');
    });
    return () => {
      active = false;
    };
  }, [user, mustChangePassword, isPro, showToast]);

  // Global background WhatsApp campaign runner whenever Super Admin has any page open
  useEffect(() => {
    if (mode !== 'supabase' || !user || !isSuperAdmin || mustChangePassword) {
      return;
    }

    let cancelled = false;
    let inFlight = false;
    let timeoutId: number | null = null;

    const clearTimer = () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const scheduleNext = (delayMs: number) => {
      clearTimer();
      if (!cancelled) {
        timeoutId = window.setTimeout(() => {
          void runTick(false);
        }, delayMs);
      }
    };

    const runTick = async (force = false) => {
      if (cancelled || inFlight || !isWaAutoRunnerEnabled()) {
        scheduleNext(15_000);
        return;
      }
      if (!force && !tryAcquireWorkerLease()) {
        scheduleNext(15_000);
        return;
      }

      inFlight = true;
      let nextDelay = 60_000;
      try {
        const res = await runEvolutionWorkerStep();
        if (cancelled) return;
        if (
          res.processed > 0 ||
          (res.updatedDispatches?.length ?? 0) > 0 ||
          (res.updatedCampaigns?.length ?? 0) > 0
        ) {
          window.dispatchEvent(new CustomEvent(WA_WORKER_TICK_EVENT, { detail: res }));
        }
        if (res.sent > 0) {
          showToast(
            `WhatsApp: ${res.sent} envio(s) programado(s) disparado(s)!`,
            'info'
          );
        }
        nextDelay = getNextWorkerPollDelayMs(res.nextScheduledFor, Date.now(), {
          dailyLimitReached: res.dailyLimitReached,
          outsideBusinessHours: res.outsideBusinessHours,
        });
      } catch {
        // Silent backoff on transient network errors or local dev mode
        nextDelay = 60_000;
      } finally {
        inFlight = false;
        scheduleNext(nextDelay);
      }
    };

    const onQueueUpdated = () => {
      clearTimer();
      void runTick(true);
    };

    const onRunnerChange = () => {
      if (isWaAutoRunnerEnabled()) {
        clearTimer();
        void runTick(true);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isWaAutoRunnerEnabled()) {
        clearTimer();
        void runTick(false);
      }
    };

    scheduleNext(3_000);
    window.addEventListener(WA_QUEUE_UPDATED_EVENT, onQueueUpdated);
    window.addEventListener(WA_AUTO_RUNNER_CHANGE_EVENT, onRunnerChange);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      clearTimer();
      window.removeEventListener(WA_QUEUE_UPDATED_EVENT, onQueueUpdated);
      window.removeEventListener(WA_AUTO_RUNNER_CHANGE_EVENT, onRunnerChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [mode, user, isSuperAdmin, mustChangePassword, showToast]);

  if (publicSplitToken) {
    return (
      <>
        <PublicSplitView
          token={publicSplitToken}
          onExitToApp={() => {
            setPublicSplitToken(null);
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              url.searchParams.delete('rateio');
              window.history.replaceState({}, '', url.pathname + url.search + url.hash);
            }
          }}
        />
        <Toast />
      </>
    );
  }

  if (isInitializing) {
    return (
      <div className="min-h-dvh max-w-md mx-auto bg-slate-50 flex flex-col items-center justify-center gap-3 px-6">
        <div className="w-14 h-14 rounded-3xl bg-emerald-600 text-white flex items-center justify-center shadow-lg animate-pulse">
          <Wallet className="w-7 h-7" />
        </div>
        <p className="text-sm font-bold text-slate-600">Carregando FamiCash...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen />
        <Toast />
      </>
    );
  }

  function openSpaceAction(mode: 'personal' | 'create' | 'join' = 'create') {
    setGroupActionInitialMode(mode);
    setGroupActionOpen(true);
  }

  function openSubscription(
    plan: BillingPlanKey = 'pro_yearly',
    reason: string | null = null,
    groupId: string | null = null
  ) {
    setSubscriptionInitialPlan(plan);
    setSubscriptionGroupId(groupId);
    setUpgradeReason(reason);
    setSubscriptionModalOpen(true);
  }

  if (mustChangePassword) {
    return (
      <>
        <ForcePasswordChangeScreen />
        <Toast />
      </>
    );
  }

  if (needsWorkspaceSelection) {
    return (
      <>
        <WorkspaceSelectionScreen onOpenSpaceAction={openSpaceAction} />
        <GroupActionModal
          open={groupActionOpen}
          initialMode={groupActionInitialMode}
          onClose={() => setGroupActionOpen(false)}
          onUpgradeRequired={(reason) => openSubscription('pro_yearly', reason)}
        />
        <SubscriptionModal
          open={subscriptionModalOpen}
          initialPlan={subscriptionInitialPlan}
          initialGroupId={subscriptionGroupId}
          reason={upgradeReason}
          onClose={() => {
            setSubscriptionModalOpen(false);
            setSubscriptionGroupId(null);
            setUpgradeReason(null);
          }}
        />
        <Toast />
      </>
    );
  }

  function requireProThen(reason: string, action: () => void) {
    if (isPro) {
      action();
      return;
    }
    openSubscription('pro_yearly', reason);
  }

  function openNewTx() {
    setEditingTx(null);
    setPendingReceiptFile(null);
    setQuickAddOpen(true);
  }

  function openScanReceipt(file: File) {
    requireProThen(
      'A leitura automática de notinhas e cupons com Inteligência Artificial faz parte do FamiCash Pro.',
      () => {
        setEditingTx(null);
        setPendingReceiptFile(file);
        setQuickAddOpen(true);
      }
    );
  }

  function openEditTx(tx: TransactionWithRelations) {
    setEditingTx(tx);
    setQuickAddOpen(true);
  }

  function openNewGoal() {
    setEditingGoal(null);
    setGoalFormOpen(true);
  }

  function openEditGoal(goal: GoalWithContributions) {
    setEditingGoal(goal);
    setGoalFormOpen(true);
  }

  function openNewAccount(defaultType: BankAccountType = 'checking') {
    setEditingAccount(null);
    setAccountModalInitialType(defaultType);
    setAccountModalOpen(true);
  }

  function handleExecuteGuideStep(step: GuideStep) {
    switch (step.targetHint) {
      case 'quick_add':
        openNewTx();
        break;
      case 'planning_budget':
        setPlanningSection('budget');
        setActiveTab('goals');
        break;
      case 'planning_accounts':
        setPlanningSection('accounts');
        setActiveTab('goals');
        openNewAccount('checking');
        break;
      case 'planning_schedules':
        setPlanningSection('schedules');
        setActiveTab('goals');
        openNewScheduledItem();
        break;
      case 'planning_goals':
        setPlanningSection('goals');
        setActiveTab('goals');
        openNewGoal();
        break;
      case 'family_profile':
        setFamilySubTab('profile');
        setActiveTab('family');
        break;
      case 'family_group':
        setFamilySubTab('group');
        setActiveTab('family');
        break;
      case 'family_split':
        setFamilySubTab('split');
        setActiveTab('family');
        break;
    }
  }

  function openEditAccount(acc: BankAccount) {
    setEditingAccount(acc);
    setAccountModalOpen(true);
  }

  function openNewScheduledItem() {
    setEditingScheduled(null);
    setScheduledModalOpen(true);
  }

  function openEditScheduledItem(item: ScheduledItem) {
    setEditingScheduled(item);
    setScheduledModalOpen(true);
  }

  function openReports(initialFilter?: Partial<ReportFilter>) {
    requireProThen(
      'Os Relatórios Financeiros por categoria e descrição com exportação em PDF e Excel fazem parte do FamiCash Pro.',
      () => {
        setReportInitialFilter(initialFilter);
        setReportModalOpen(true);
      }
    );
  }

  function openReconciliationModal() {
    requireProThen(
      'A Conciliação automática de extratos bancários e faturas (Nubank, C6, Itaú e BB) faz parte do FamiCash Pro.',
      () => setReconciliationOpen(true)
    );
  }

  return (
    <div className="min-h-dvh max-w-md mx-auto bg-slate-50 relative pb-20 shadow-xl shadow-slate-200/70">
      <Header onOpenSwitcher={() => setSwitcherOpen(true)} />

      <main className="px-3 py-2.5">
        {activeTab === 'home' && (
          <DashboardView
            onOpenQuickAdd={openNewTx}
            onScanReceiptFile={openScanReceipt}
            onOpenReconciliation={openReconciliationModal}
            onOpenReports={() => openReports()}
            onOpenSubscription={(plan, groupId) => openSubscription(plan, null, groupId ?? null)}
            onEditTransaction={openEditTx}
            onViewReceipt={setViewingReceiptTx}
            onContributeGoal={setContributeGoal}
            onOpenGroupSplit={() => {
              setFamilySubTab('split');
              setActiveTab('family');
            }}
            onOpenWhatsAppSetup={() => {
              setFamilySubTab('whatsapp');
              setActiveTab('family');
            }}
            onOpenPlanningSection={(sec) => {
              setPlanningSection(sec);
              setActiveTab('goals');
            }}
            onExecuteGuideStep={handleExecuteGuideStep}
          />
        )}
        {activeTab === 'ledger' && (
          <LedgerView
            onEditTransaction={openEditTx}
            onViewReceipt={setViewingReceiptTx}
            onOpenReconciliation={openReconciliationModal}
            onOpenReports={(initial) => openReports(initial)}
          />
        )}
        {activeTab === 'goals' && (
          <PlanningHubView
            initialSection={planningSection}
            onNewGoal={openNewGoal}
            onEditGoal={openEditGoal}
            onContributeGoal={setContributeGoal}
            onNewAccount={() => openNewAccount('checking')}
            onNewCreditCard={() => openNewAccount('credit_card')}
            onEditAccount={openEditAccount}
            onNewScheduledItem={openNewScheduledItem}
            onEditScheduledItem={openEditScheduledItem}
            onOpenReconciliation={openReconciliationModal}
            onNewCardPurchase={openNewTx}
          />
        )}
        {activeTab === 'investments' && <InvestmentsView />}
        {activeTab === 'family' && (
          <FamilyProfileView
            initialSubTab={familySubTab}
            onOpenGroupAction={(mode = 'create') => openSpaceAction(mode)}
            onOpenSubscription={(plan, groupId) => openSubscription(plan, null, groupId ?? null)}
          />
        )}
        {activeTab === 'admin' && isSuperAdmin && <SuperAdminView />}
      </main>

      <BottomNav onOpenQuickAdd={openNewTx} />

      <WorkspaceSwitcherModal
        open={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        onOpenGroupAction={(mode = 'create') => openSpaceAction(mode)}
      />

      <GroupActionModal
        open={groupActionOpen}
        initialMode={groupActionInitialMode}
        onClose={() => setGroupActionOpen(false)}
        onUpgradeRequired={(reason) => openSubscription('pro_yearly', reason)}
      />

      <QuickTransactionModal
        open={quickAddOpen}
        editingTransaction={editingTx}
        initialReceiptFile={pendingReceiptFile}
        onClearInitialReceiptFile={() => setPendingReceiptFile(null)}
        onClose={() => {
          setQuickAddOpen(false);
          setEditingTx(null);
          setPendingReceiptFile(null);
        }}
      />

      <GoalFormModal
        open={goalFormOpen}
        editingGoal={editingGoal}
        onClose={() => {
          setGoalFormOpen(false);
          setEditingGoal(null);
        }}
      />

      <ContributeModal
        goal={contributeGoal}
        onClose={() => setContributeGoal(null)}
      />

      <ReceiptViewerModal
        transaction={viewingReceiptTx}
        onClose={() => setViewingReceiptTx(null)}
      />

      <BankReconciliationModal
        open={reconciliationOpen}
        onClose={() => setReconciliationOpen(false)}
      />

      <FinancialReportModal
        open={reportModalOpen}
        initialFilter={reportInitialFilter}
        onClose={() => {
          setReportModalOpen(false);
          setReportInitialFilter(undefined);
        }}
      />

      <SubscriptionModal
        open={subscriptionModalOpen}
        initialPlan={subscriptionInitialPlan}
        initialGroupId={subscriptionGroupId}
        reason={upgradeReason}
        onClose={() => {
          setSubscriptionModalOpen(false);
          setSubscriptionGroupId(null);
          setUpgradeReason(null);
        }}
      />

      <BankAccountFormModal
        open={accountModalOpen}
        editingAccount={editingAccount}
        initialAccountType={accountModalInitialType}
        onClose={() => {
          setAccountModalOpen(false);
          setEditingAccount(null);
        }}
      />

      <ScheduledItemFormModal
        open={scheduledModalOpen}
        editingItem={editingScheduled}
        onClose={() => {
          setScheduledModalOpen(false);
          setEditingScheduled(null);
        }}
      />

      <Toast />
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

export default App;
