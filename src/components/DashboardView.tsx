import { ChevronRight, Plus, ReceiptText } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { GoalWithContributions, TransactionWithRelations } from '../types/database';
import { FinancialThermometer } from './FinancialThermometer';
import { GoalsCarousel } from './GoalsCarousel';
import { TransactionFeedItem } from './TransactionFeedItem';

interface DashboardViewProps {
  onOpenQuickAdd: () => void;
  onEditTransaction: (tx: TransactionWithRelations) => void;
  onContributeGoal: (goal: GoalWithContributions) => void;
}

export function DashboardView({
  onOpenQuickAdd,
  onEditTransaction,
  onContributeGoal,
}: DashboardViewProps) {
  const { workspace, transactions, setActiveTab, isLoadingData } = useApp();

  const isGroup = workspace.type === 'group';
  const recentTransactions = transactions.slice(0, 6);

  return (
    <div className="space-y-5">
      <FinancialThermometer />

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
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
