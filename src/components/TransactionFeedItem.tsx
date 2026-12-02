import { Avatar } from './Avatar';
import { CategoryIcon } from './CategoryIcon';
import { formatCurrency, formatDateBR } from '../lib/format';
import type { TransactionWithRelations } from '../types/database';

interface TransactionFeedItemProps {
  transaction: TransactionWithRelations;
  showAuthor?: boolean;
  onSelect?: (tx: TransactionWithRelations) => void;
}

export function TransactionFeedItem({
  transaction,
  showAuthor = false,
  onSelect,
}: TransactionFeedItemProps) {
  const isIncome = transaction.type === 'income';
  const authorName = transaction.author?.full_name || 'Membro';
  const categoryName = transaction.category?.name || (isIncome ? 'Receita' : 'Despesa');

  return (
    <button
      type="button"
      onClick={() => onSelect?.(transaction)}
      className="w-full flex items-center justify-between gap-3 p-3 rounded-2xl bg-white border border-slate-100 hover:border-slate-200 hover:bg-slate-50/70 active:scale-[0.99] transition-all text-left"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            isIncome ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'
          }`}
        >
          <CategoryIcon name={transaction.category?.icon} className="w-5 h-5" />
        </span>

        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900 truncate">
            {transaction.description}
          </p>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-0.5 flex-wrap">
            {showAuthor && (
              <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                <Avatar
                  name={authorName}
                  avatarUrl={transaction.author?.avatar_url}
                  size="xs"
                />
                <span className="truncate max-w-[95px]">{authorName.split(' ')[0]}</span>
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
        className={`text-sm font-bold tabular-nums shrink-0 ${
          isIncome ? 'text-emerald-600' : 'text-rose-600'
        }`}
      >
        {isIncome ? '+' : '-'} {formatCurrency(transaction.amount)}
      </span>
    </button>
  );
}
