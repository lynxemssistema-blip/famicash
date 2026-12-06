import { useMemo, useState } from 'react';
import { CalendarDays, CreditCard, Plus, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { computeCardInvoiceSummary } from '../lib/creditCard';
import { formatDateBR, formatDisplayCurrency, getTodayISO } from '../lib/format';
import { BankLogoBadge } from './BankLogoBadge';

interface CreditCardsPanelProps {
  onNewAccount: () => void;
  onNewCardPurchase?: () => void;
}

export function CreditCardsPanel({ onNewAccount, onNewCardPurchase }: CreditCardsPanelProps) {
  const { bankAccounts, rollingTransactions, hideValues } = useApp();
  const todayIso = getTodayISO();

  const creditCards = useMemo(
    () => bankAccounts.filter((acc) => acc.account_type === 'credit_card'),
    [bankAccounts]
  );

  const summaries = useMemo(
    () => creditCards.map((card) => computeCardInvoiceSummary(card, rollingTransactions, todayIso)),
    [creditCards, rollingTransactions, todayIso]
  );

  const [selectedCycleByCard, setSelectedCycleByCard] = useState<Record<string, string>>({});

  if (summaries.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-dashed border-sky-200 p-5 text-center space-y-2.5">
        <CreditCard className="w-7 h-7 text-sky-500 mx-auto" />
        <p className="text-xs font-extrabold text-slate-900">
          Controle de Fatura por Ciclo & Parcelamento
        </p>
        <p className="text-[11px] text-slate-500 leading-relaxed">
          Cadastre um cartão de crédito com dia de fechamento, vencimento e limite para acompanhar
          faturas futuras, parcelas automáticas e o melhor dia de compra.
        </p>
        <button
          type="button"
          onClick={onNewAccount}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Cadastrar Cartão de Crédito</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-extrabold text-slate-900">Faturas por Ciclo</h3>
          <p className="text-[10.5px] text-slate-500">
            Limite livre, melhor dia de compra e parcelas futuras
          </p>
        </div>
        {onNewCardPurchase && (
          <button
            type="button"
            onClick={onNewCardPurchase}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold shrink-0"
          >
            <Plus className="w-3 h-3" />
            <span>Parcelar</span>
          </button>
        )}
      </div>

      {summaries.map((summary) => {
        const activeCycleKey =
          selectedCycleByCard[summary.card.id] ?? summary.currentCycle.cycleKey;
        const activeCycle =
          summary.cycles.find((c) => c.cycleKey === activeCycleKey) ??
          summary.cycles.find((c) => c.isCurrent) ??
          summary.cycles[0];

        const totalLimit = Number(summary.card.credit_limit) || 0;
        const pct = Math.min(100, summary.utilizationPercent);

        return (
          <section
            key={summary.card.id}
            className="bg-white rounded-2xl border border-slate-100 p-3 space-y-2.5 shadow-xs"
          >
            {/* Card Header */}
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <BankLogoBadge bankName={summary.card.bank_name} />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-slate-900 truncate">
                    {summary.card.nickname || summary.card.bank_name}
                    {summary.card.account_number ? ` •• ${summary.card.account_number}` : ''}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    Fecha dia {summary.closingDay} • Vence dia {summary.dueDay}
                  </p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold shrink-0 ${
                  summary.bestPurchaseDay.isTodayBestWindow
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-sky-50 text-sky-700'
                }`}
              >
                <Sparkles className="w-2.5 h-2.5" />
                <span>Melhor dia: {summary.bestPurchaseDay.bestDay}</span>
              </span>
            </div>

            {/* Credit Limit Progress */}
            {totalLimit > 0 ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="text-slate-500">
                    Comprometido:{' '}
                    <strong className="text-slate-900 tabular-nums">
                      {formatDisplayCurrency(summary.committedLimit, hideValues)}
                    </strong>
                  </span>
                  <span className="text-emerald-700 font-bold tabular-nums">
                    Livre: {formatDisplayCurrency(summary.availableLimit, hideValues)}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      pct >= 85 ? 'bg-rose-500' : pct >= 60 ? 'bg-amber-500' : 'bg-sky-500'
                    }`}
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
              </div>
            ) : (
              <p className="text-[10px] text-amber-700 bg-amber-50 rounded-lg px-2 py-1">
                Defina o limite deste cartão em Bancos para ver o limite livre.
              </p>
            )}

            {/* Cycle Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {summary.cycles.map((cycle) => {
                const selected = activeCycle?.cycleKey === cycle.cycleKey;
                return (
                  <button
                    key={cycle.cycleKey}
                    type="button"
                    onClick={() =>
                      setSelectedCycleByCard((prev) => ({
                        ...prev,
                        [summary.card.id]: cycle.cycleKey,
                      }))
                    }
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap border transition-colors ${
                      selected
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : cycle.isCurrent
                        ? 'bg-sky-50 border-sky-200 text-sky-800'
                        : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    {cycle.isCurrent ? `Atual (${cycle.label.replace('Fatura ', '')})` : cycle.label.replace('Fatura ', '')}
                    {cycle.netTotal > 0 ? ` • ${formatDisplayCurrency(cycle.netTotal, hideValues)}` : ''}
                  </button>
                );
              })}
            </div>

            {/* Active Cycle Details */}
            {activeCycle && (
              <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-extrabold text-slate-900">{activeCycle.label}</p>
                    <p className="text-[9.5px] text-slate-500 inline-flex items-center gap-1">
                      <CalendarDays className="w-3 h-3 text-slate-400" />
                      <span>
                        {formatDateBR(activeCycle.startIso)} até {formatDateBR(activeCycle.endIso)} • Venc.{' '}
                        {formatDateBR(activeCycle.dueDateIso)}
                      </span>
                    </p>
                  </div>
                  <p className="text-sm font-extrabold text-rose-600 tabular-nums shrink-0">
                    {formatDisplayCurrency(activeCycle.netTotal, hideValues)}
                  </p>
                </div>

                {activeCycle.transactions.length === 0 ? (
                  <p className="text-[10.5px] text-slate-400">
                    Nenhuma compra lançada neste ciclo ainda.
                  </p>
                ) : (
                  <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
                    {activeCycle.transactions.map((tx) => (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between gap-2 text-[11px] bg-white rounded-lg px-2 py-1.5 border border-slate-100"
                      >
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span className="truncate font-semibold text-slate-800">
                            {tx.description}
                          </span>
                          {tx.installment_index && tx.installment_total && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 text-[9px] font-bold shrink-0">
                              {tx.installment_index}/{tx.installment_total}
                            </span>
                          )}
                        </div>
                        <span className="font-bold text-slate-900 tabular-nums shrink-0">
                          {formatDisplayCurrency(tx.amount, hideValues)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
