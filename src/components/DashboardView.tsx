import { useRef, type ChangeEvent } from 'react';
import { Camera, ChevronRight, Plus, ReceiptText, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { GoalWithContributions, TransactionWithRelations } from '../types/database';
import { FinancialThermometer } from './FinancialThermometer';
import { GoalsCarousel } from './GoalsCarousel';
import { TransactionFeedItem } from './TransactionFeedItem';

interface DashboardViewProps {
  onOpenQuickAdd: () => void;
  onScanReceiptFile: (file: File) => void;
  onEditTransaction: (tx: TransactionWithRelations) => void;
  onViewReceipt: (tx: TransactionWithRelations) => void;
  onContributeGoal: (goal: GoalWithContributions) => void;
}

export function DashboardView({
  onOpenQuickAdd,
  onScanReceiptFile,
  onEditTransaction,
  onViewReceipt,
  onContributeGoal,
}: DashboardViewProps) {
  const { workspace, transactions, setActiveTab, isLoadingData } = useApp();
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const isGroup = workspace.type === 'group';
  const recentTransactions = transactions.slice(0, 6);

  function handleCameraPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      onScanReceiptFile(file);
    }
  }

  return (
    <div className="space-y-5">
      <FinancialThermometer />

      {/* AI Receipt Scanner Quick Action */}
      <div>
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleCameraPick}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => cameraInputRef.current?.click()}
          className="w-full rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 active:scale-[0.99] text-white p-3.5 shadow-md shadow-emerald-600/20 flex items-center justify-between gap-3 transition-all text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Camera className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold leading-tight flex items-center gap-1.5">
                <span>Escanear Notinha com IA</span>
                <Sparkles className="w-3.5 h-3.5 text-amber-200 shrink-0" />
              </p>
              <p className="text-[11px] text-emerald-50/90 truncate mt-0.5">
                Tire foto da notinha ou comprovante — a IA preenche e salva a foto no lançamento
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-emerald-100 shrink-0" />
        </button>
      </div>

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
