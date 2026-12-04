import { useState } from 'react';
import { Wallet } from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { BottomNav } from './components/BottomNav';
import { ContributeModal } from './components/ContributeModal';
import { DashboardView } from './components/DashboardView';
import { FamilyProfileView } from './components/FamilyProfileView';
import { ForcePasswordChangeScreen } from './components/ForcePasswordChangeScreen';
import { GoalFormModal } from './components/GoalFormModal';
import { GoalsView } from './components/GoalsView';
import { GroupActionModal } from './components/GroupActionModal';
import { Header } from './components/Header';
import { LedgerView } from './components/LedgerView';
import { QuickTransactionModal } from './components/QuickTransactionModal';
import { ReceiptViewerModal } from './components/ReceiptViewerModal';
import { Toast } from './components/Toast';
import { WorkspaceSwitcherModal } from './components/WorkspaceSwitcherModal';
import { AppProvider, useApp } from './context/AppContext';
import type { GoalWithContributions, TransactionWithRelations } from './types/database';

function AppShell() {
  const { user, isInitializing, mustChangePassword, activeTab } = useApp();

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [groupActionOpen, setGroupActionOpen] = useState(false);

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TransactionWithRelations | null>(null);
  const [pendingReceiptFile, setPendingReceiptFile] = useState<File | null>(null);
  const [viewingReceiptTx, setViewingReceiptTx] = useState<TransactionWithRelations | null>(null);

  const [goalFormOpen, setGoalFormOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<GoalWithContributions | null>(null);
  const [contributeGoal, setContributeGoal] = useState<GoalWithContributions | null>(null);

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

  if (mustChangePassword) {
    return (
      <>
        <ForcePasswordChangeScreen />
        <Toast />
      </>
    );
  }

  function openNewTx() {
    setEditingTx(null);
    setPendingReceiptFile(null);
    setQuickAddOpen(true);
  }

  function openScanReceipt(file: File) {
    setEditingTx(null);
    setPendingReceiptFile(file);
    setQuickAddOpen(true);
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

  return (
    <div className="min-h-dvh max-w-md mx-auto bg-slate-50 relative pb-24 shadow-xl shadow-slate-200/70">
      <Header onOpenSwitcher={() => setSwitcherOpen(true)} />

      <main className="px-4 py-4">
        {activeTab === 'home' && (
          <DashboardView
            onOpenQuickAdd={openNewTx}
            onScanReceiptFile={openScanReceipt}
            onEditTransaction={openEditTx}
            onViewReceipt={setViewingReceiptTx}
            onContributeGoal={setContributeGoal}
          />
        )}
        {activeTab === 'ledger' && (
          <LedgerView onEditTransaction={openEditTx} onViewReceipt={setViewingReceiptTx} />
        )}
        {activeTab === 'goals' && (
          <GoalsView
            onNewGoal={openNewGoal}
            onEditGoal={openEditGoal}
            onContribute={setContributeGoal}
          />
        )}
        {activeTab === 'family' && (
          <FamilyProfileView onOpenGroupAction={() => setGroupActionOpen(true)} />
        )}
      </main>

      <BottomNav onOpenQuickAdd={openNewTx} />

      <WorkspaceSwitcherModal
        open={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        onOpenGroupAction={() => setGroupActionOpen(true)}
      />

      <GroupActionModal
        open={groupActionOpen}
        onClose={() => setGroupActionOpen(false)}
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
