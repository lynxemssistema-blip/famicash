import { useRef, useState, type ChangeEvent } from 'react';
import {
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronRight,
  FileBarChart2,
  Landmark,
  Plus,
  ReceiptText,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDateBR, getTodayISO } from '../lib/format';
import type { GoalWithContributions, ScheduledItem, TransactionWithRelations } from '../types/database';
import { FinancialThermometer } from './FinancialThermometer';
import { GoalsCarousel } from './GoalsCarousel';
import { TransactionFeedItem } from './TransactionFeedItem';

interface DashboardViewProps {
  onOpenQuickAdd: () => void;
  onScanReceiptFile: (file: File) => void;
  onOpenReconciliation: () => void;
  onOpenReports: () => void;
  onEditTransaction: (tx: TransactionWithRelations) => void;
  onViewReceipt: (tx: TransactionWithRelations) => void;
  onContributeGoal: (goal: GoalWithContributions) => void;
}

export function DashboardView({
  onOpenQuickAdd,
  onScanReceiptFile,
  onOpenReconciliation,
  onOpenReports,
  onEditTransaction,
  onViewReceipt,
  onContributeGoal,
}: DashboardViewProps) {
  const {
    workspace,
    transactions,
    scheduledItems,
    payScheduledItem,
    setActiveTab,
    isLoadingData,
    showToast,
  } = useApp();
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [payingId, setPayingId] = useState<string | null>(null);

  const isGroup = workspace.type === 'group';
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

      {/* Bank Statement & Credit Card Reconciliation Quick Action */}
      <button
        type="button"
        onClick={onOpenReconciliation}
        className="w-full rounded-2xl bg-white hover:bg-sky-50/70 active:scale-[0.99] border border-sky-200/80 p-3.5 shadow-xs flex items-center justify-between gap-3 transition-all text-left"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0">
            <Landmark className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 truncate">
              Importar Extrato / Fatura e Conciliar
            </p>
            <p className="text-[11px] text-slate-500 truncate mt-0.5">
              Nubank, C6, Itaú, BB • OFX, CSV e PDF com auto-identificação
            </p>
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-sky-600 shrink-0" />
      </button>

      {/* Financial Reports Quick Action */}
      <button
        type="button"
        onClick={onOpenReports}
        className="w-full rounded-2xl bg-white hover:bg-violet-50/70 active:scale-[0.99] border border-violet-200/80 p-3.5 shadow-xs flex items-center justify-between gap-3 transition-all text-left"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-violet-600 text-white flex items-center justify-center shrink-0">
            <FileBarChart2 className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 truncate">
              Emitir Relatórios Financeiros
            </p>
            <p className="text-[11px] text-slate-500 truncate mt-0.5">
              Por categoria, descrição ou pessoa • PDF, Excel (CSV) e WhatsApp
            </p>
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-violet-600 shrink-0" />
      </button>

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
