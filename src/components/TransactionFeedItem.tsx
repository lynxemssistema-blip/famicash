import { Camera, CheckCircle2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Avatar } from './Avatar';
import { CategoryIcon } from './CategoryIcon';
import { formatDateBR, formatDisplayCurrency } from '../lib/format';
import type { TransactionWithRelations } from '../types/database';

interface TransactionFeedItemProps {
  transaction: TransactionWithRelations;
  showAuthor?: boolean;
  onSelect?: (tx: TransactionWithRelations) => void;
  onViewReceipt?: (tx: TransactionWithRelations) => void;
}

export function TransactionFeedItem({
  transaction,
  showAuthor = false,
  onSelect,
  onViewReceipt,
}: TransactionFeedItemProps) {
  const { hideValues } = useApp();
  const isIncome = transaction.type === 'income';
  const authorName = transaction.author?.full_name || 'Membro';
  const categoryName = transaction.category?.name || (isIncome ? 'Receita' : 'Despesa');
  const hasReceipt = Boolean(transaction.receipt_path);
  const isReconciled = Boolean(transaction.reconciled);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect?.(transaction)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect?.(transaction);
        }
      }}
      className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white border border-slate-100 hover:border-slate-200 hover:bg-slate-50/70 active:scale-[0.99] transition-all text-left cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
            isIncome ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'
          }`}
        >
          <CategoryIcon name={transaction.category?.icon} className="w-4 h-4" />
        </span>

        <div className="min-w-0">
          <div className="flex items-center gap-1 flex-wrap">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {transaction.description}
            </p>
            {isReconciled && (
              <span
                title={
                  transaction.bank_name
                    ? `Conciliado com extrato (${transaction.bank_name})`
                    : 'Conciliado com extrato bancário'
                }
                className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-sky-50 text-sky-700 text-[9px] font-bold shrink-0"
              >
                <CheckCircle2 className="w-2.5 h-2.5" />
                <span>Conciliado</span>
              </span>
            )}
            {hasReceipt && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  (onViewReceipt ?? onSelect)?.(transaction);
                }}
                title="Visualizar foto do comprovante"
                aria-label="Visualizar foto do comprovante"
                className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[9px] font-bold shrink-0 transition-colors"
              >
                <Camera className="w-2.5 h-2.5" />
                <span>Foto</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-1 text-[10px] text-slate-500 mt-0.5 flex-wrap">
            {showAuthor && (
              <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                <Avatar
                  name={authorName}
                  avatarUrl={transaction.author?.avatar_url}
                  size="xs"
                />
                <span className="truncate max-w-[85px]">{authorName.split(' ')[0]}</span>
                <span className="text-slate-300">•</span>
              </span>
            )}
            <span className="truncate">{categoryName}</span>
            <span className="text-slate-300">•</span>
            <span>{formatDateBR(transaction.transaction_date)}</span>
          </div>
        </div>
      </div>

      <span
        className={`text-xs font-bold tabular-nums shrink-0 ${
          isIncome ? 'text-emerald-600' : 'text-rose-600'
        }`}
      >
        {hideValues
          ? formatDisplayCurrency(transaction.amount, true)
          : `${isIncome ? '+' : '-'} ${formatDisplayCurrency(transaction.amount, false)}`}
      </span>
    </div>
  );
}
