import { Camera, CheckCircle2, MessageCircle, Scale } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Avatar } from './Avatar';
import { CategoryIcon } from './CategoryIcon';
import { formatDateBR, formatDisplayCurrency } from '../lib/format';
import { isOpeningBalanceTransaction } from '../lib/finance';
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
  const isSettlement = Boolean(transaction.is_settlement);
  const isOpeningBalance = isOpeningBalanceTransaction(transaction);
  const splitCount = transaction.splits?.length ?? 0;
  const hasSplit = !isSettlement && splitCount > 0;
  const isFromWhatsApp = Boolean(transaction.source?.startsWith('whatsapp_'));
  const waLabel =
    transaction.source === 'whatsapp_audio'
      ? 'Áudio'
      : transaction.source === 'whatsapp_photo'
      ? 'Foto'
      : 'Texto';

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
            {isSettlement && (
              <span
                title="Acerto Pix de rateio entre participantes (não altera o Semáforo)"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[9px] font-bold shrink-0"
              >
                <CheckCircle2 className="w-2.5 h-2.5" />
                <span>Acerto Pix</span>
              </span>
            )}
            {isOpeningBalance && (
              <span
                title="Ajuste de saldo inicial (compõe o saldo anterior, não entra nas Entradas/Saídas do mês)"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[9px] font-bold shrink-0"
              >
                <span>Saldo Inicial</span>
              </span>
            )}
            {hasSplit && (
              <span
                title={`Despesa rateada entre ${splitCount} participante(s)`}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold shrink-0"
              >
                <Scale className="w-2.5 h-2.5" />
                <span>Rateio ({splitCount}p)</span>
              </span>
            )}
            {isFromWhatsApp && (
              <span
                title={
                  transaction.source_transcript
                    ? `Via WhatsApp (${waLabel}): "${transaction.source_transcript}"`
                    : `Lançado via WhatsApp (${waLabel})`
                }
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold shrink-0"
              >
                <MessageCircle className="w-2.5 h-2.5" />
                <span>WhatsApp · {waLabel}</span>
              </span>
            )}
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
          {(transaction.counterparty_name ||
            transaction.payment_method ||
            transaction.counterparty_bank) && (
            <p className="text-[10px] text-slate-600 truncate mt-0.5">
              {[
                transaction.counterparty_name &&
                !transaction.description
                  .toLowerCase()
                  .includes(transaction.counterparty_name.toLowerCase())
                  ? `${isIncome ? 'De' : 'Para'}: ${transaction.counterparty_name}`
                  : transaction.counterparty_name,
                transaction.payment_method,
                transaction.counterparty_bank,
              ]
                .filter(Boolean)
                .join(' • ')}
            </p>
          )}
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
