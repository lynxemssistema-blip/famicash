import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, FileBarChart2, Filter, Landmark, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { isOpeningBalanceTransaction } from '../lib/finance';
import { formatDateBR, formatDisplayCurrency } from '../lib/format';
import type { ReportFilter } from '../lib/reports';
import type { TransactionWithRelations } from '../types/database';
import { TransactionFeedItem } from './TransactionFeedItem';

interface LedgerViewProps {
  onEditTransaction: (tx: TransactionWithRelations) => void;
  onViewReceipt: (tx: TransactionWithRelations) => void;
  onOpenReconciliation: () => void;
  onOpenReports: (initialFilter?: Partial<ReportFilter>) => void;
}

export function LedgerView({
  onEditTransaction,
  onViewReceipt,
  onOpenReconciliation,
  onOpenReports,
}: LedgerViewProps) {
  const {
    isSharedGroup,
    transactions,
    previousBalance,
    categories,
    members,
    bankAccounts,
    canViewGroupBalance,
    hideValues,
  } = useApp();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'expense' | 'income' | 'splits'>('all');
  const [reconciledFilter, setReconciledFilter] = useState<'all' | 'reconciled' | 'pending'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const isGroup = isSharedGroup;
  const activeExtraFiltersCount =
    (reconciledFilter !== 'all' ? 1 : 0) +
    (categoryFilter !== 'all' ? 1 : 0) +
    (memberFilter !== 'all' ? 1 : 0) +
    (accountFilter !== 'all' ? 1 : 0);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (typeFilter === 'splits') {
        const hasSplit = Boolean(tx.is_settlement || (tx.splits && tx.splits.length > 0) || (tx.split_mode && tx.split_mode !== 'none'));
        if (!hasSplit) return false;
      } else if (typeFilter !== 'all' && tx.type !== typeFilter) {
        return false;
      }
      if (reconciledFilter === 'reconciled' && !tx.reconciled) return false;
      if (reconciledFilter === 'pending' && tx.reconciled) return false;
      if (categoryFilter !== 'all' && tx.category_id !== categoryFilter) return false;
      if (accountFilter !== 'all' && tx.bank_account_id !== accountFilter) return false;
      if (isGroup && memberFilter !== 'all' && tx.user_id !== memberFilter) return false;
      if (q) {
        const desc = tx.description.toLowerCase();
        const cat = tx.category?.name.toLowerCase() ?? '';
        const author = tx.author?.full_name.toLowerCase() ?? '';
        const bank = tx.bank_name?.toLowerCase() ?? '';
        const counterparty = tx.counterparty_name?.toLowerCase() ?? '';
        const doc = tx.counterparty_document?.toLowerCase() ?? '';
        const cpBank = tx.counterparty_bank?.toLowerCase() ?? '';
        const method = tx.payment_method?.toLowerCase() ?? '';
        const details = tx.statement_details?.toLowerCase() ?? '';
        if (
          !desc.includes(q) &&
          !cat.includes(q) &&
          !author.includes(q) &&
          !bank.includes(q) &&
          !counterparty.includes(q) &&
          !doc.includes(q) &&
          !cpBank.includes(q) &&
          !method.includes(q) &&
          !details.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [
    transactions,
    typeFilter,
    reconciledFilter,
    categoryFilter,
    accountFilter,
    memberFilter,
    search,
    isGroup,
  ]);

  const groupedByDate = useMemo(() => {
    const map = new Map<string, TransactionWithRelations[]>();
    for (const tx of filtered) {
      const key = tx.transaction_date;
      const list = map.get(key) ?? [];
      list.push(tx);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  const hasActiveFilter = Boolean(
    search.trim() ||
      typeFilter !== 'all' ||
      reconciledFilter !== 'all' ||
      categoryFilter !== 'all' ||
      (isGroup && memberFilter !== 'all') ||
      accountFilter !== 'all'
  );

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    let openingAdjustment = 0;
    for (const tx of filtered) {
      if (tx.is_settlement) continue;
      if (isOpeningBalanceTransaction(tx)) {
        openingAdjustment += tx.type === 'income' ? tx.amount : -tx.amount;
        continue;
      }
      if (tx.type === 'income') income += tx.amount;
      else expense += tx.amount;
    }
    income = Math.round(income * 100) / 100;
    expense = Math.round(expense * 100) / 100;
    openingAdjustment = Math.round(openingAdjustment * 100) / 100;
    return { income, expense, openingAdjustment };
  }, [filtered]);

  const effectivePreviousBalance = Math.round((previousBalance + totals.openingAdjustment) * 100) / 100;
  const filteredResult = Math.round((totals.income - totals.expense) * 100) / 100;
  const nextMonthBalance = Math.round((effectivePreviousBalance + filteredResult) * 100) / 100;

  return (
    <div className="space-y-2.5">
      <div className="space-y-2">
        {/* Search Input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            id="ledger-search"
            name="ledgerSearch"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar descrição, destinatário, CPF/CNPJ, banco..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        {/* Type Filter Chips + Ações Rápidas */}
        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <div className="flex items-center gap-1 flex-wrap">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'expense', label: 'Despesas' },
                { id: 'income', label: 'Receitas' },
                ...(isGroup ? ([{ id: 'splits', label: 'Rateios' }] as const) : []),
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setTypeFilter(chip.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all ${
                  typeFilter === chip.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setFiltersOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors ${
                filtersOpen || activeExtraFiltersCount > 0
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Filter className="w-3 h-3" />
              <span>Filtros{activeExtraFiltersCount > 0 ? ` (${activeExtraFiltersCount})` : ''}</span>
              {filtersOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenReports({
                  type: typeFilter === 'splits' ? 'expense' : typeFilter,
                  categoryId: categoryFilter,
                  descriptionQuery: search,
                  memberId: memberFilter,
                  accountId: accountFilter,
                  reconciled: reconciledFilter,
                })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-semibold shadow-xs transition-colors"
            >
              <FileBarChart2 className="w-3 h-3" />
              <span>Relatórios</span>
            </button>
            <button
              type="button"
              onClick={onOpenReconciliation}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold shadow-xs transition-colors"
            >
              <Landmark className="w-3 h-3" />
              <span>Importar</span>
            </button>
          </div>
        </div>

        {/* Collapsible Secondary Filters */}
        {filtersOpen && (
          <div className="space-y-2 p-2.5 rounded-2xl bg-slate-100/70 border border-slate-200/80">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: 'Qualquer status' },
                  { id: 'reconciled', label: 'Conciliados' },
                  { id: 'pending', label: 'Não conciliados' },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setReconciledFilter(chip.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                    reconciledFilter === chip.id
                      ? 'bg-sky-100 text-sky-900 border border-sky-300'
                      : 'bg-white border border-slate-200 text-slate-500 hover:bg-slate-50'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="relative flex items-center bg-white border border-slate-200 rounded-xl px-3 py-2">
                <Filter className="w-3.5 h-3.5 text-slate-400 mr-2 shrink-0" />
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="Filtrar por categoria"
                  className="w-full text-xs font-medium text-slate-700 bg-transparent focus:outline-none"
                >
                  <option value="all">Todas as categorias</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.type === 'income' ? 'Receita' : 'Despesa'})
                    </option>
                  ))}
                </select>
              </div>

              {isGroup && canViewGroupBalance && (
                <div className="relative flex items-center bg-white border border-slate-200 rounded-xl px-3 py-2">
                  <select
                    value={memberFilter}
                    onChange={(e) => setMemberFilter(e.target.value)}
                    aria-label="Filtrar por membro"
                    className="w-full text-xs font-medium text-slate-700 bg-transparent focus:outline-none"
                  >
                    <option value="all">Todos os integrantes</option>
                    {members.map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {m.profile.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {bankAccounts.length > 0 && (
                <div className="relative flex items-center bg-white border border-slate-200 rounded-xl px-3 py-2 sm:col-span-2">
                  <Landmark className="w-3.5 h-3.5 text-slate-400 mr-2 shrink-0" />
                  <select
                    value={accountFilter}
                    onChange={(e) => setAccountFilter(e.target.value)}
                    aria-label="Filtrar por conta ou cartão"
                    className="w-full text-xs font-medium text-slate-700 bg-transparent focus:outline-none"
                  >
                    <option value="all">Todas as contas e cartões</option>
                    {bankAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.nickname || acc.bank_name}
                        {acc.account_number
                          ? ` (${acc.account_type === 'credit_card' ? 'Final ' : ''}${acc.account_number})`
                          : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Summary Strip */}
      {!hasActiveFilter ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-white rounded-xl border border-slate-200/80 px-3 py-2 text-xs">
          <div>
            <span className="text-[10px] text-slate-500">Saldo anterior</span>
            <p
              className={`font-bold tabular-nums ${
                hideValues
                  ? 'text-slate-800'
                  : effectivePreviousBalance < 0
                  ? 'text-rose-600'
                  : 'text-emerald-600'
              }`}
            >
              {formatDisplayCurrency(effectivePreviousBalance, hideValues)}
            </p>
          </div>
          <div className="text-right sm:text-left">
            <span className="text-[10px] text-slate-500">Entradas do mês</span>
            <p className="font-bold text-emerald-600 tabular-nums">
              {formatDisplayCurrency(totals.income, hideValues)}
            </p>
          </div>
          <div>
            <span className="text-[10px] text-slate-500">Saídas do mês</span>
            <p className="font-bold text-rose-600 tabular-nums">
              {formatDisplayCurrency(totals.expense, hideValues)}
            </p>
          </div>
          <div className="text-right">
            <span className="text-[10px] text-slate-500">Próx. mês</span>
            <p
              className={`font-bold tabular-nums ${
                hideValues
                  ? 'text-slate-900'
                  : nextMonthBalance < 0
                  ? 'text-rose-600'
                  : 'text-emerald-700'
              }`}
            >
              {formatDisplayCurrency(nextMonthBalance, hideValues)}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2 bg-white rounded-xl border border-slate-200/80 px-3 py-2 text-xs">
          <div>
            <span className="text-[10px] text-slate-500">Entradas filtradas</span>
            <p className="font-bold text-emerald-600 tabular-nums">
              {formatDisplayCurrency(totals.income, hideValues)}
            </p>
          </div>
          <div>
            <span className="text-[10px] text-slate-500">Saídas filtradas</span>
            <p className="font-bold text-rose-600 tabular-nums">
              {formatDisplayCurrency(totals.expense, hideValues)}
            </p>
          </div>
          <div className="text-right">
            <span className="text-[10px] text-slate-500">Resultado filtrado</span>
            <p
              className={`font-bold tabular-nums ${
                hideValues
                  ? 'text-slate-900'
                  : filteredResult < 0
                  ? 'text-rose-600'
                  : 'text-emerald-600'
              }`}
            >
              {formatDisplayCurrency(filteredResult, hideValues)}
            </p>
          </div>
        </div>
      )}

      {/* Grouped List */}
      {groupedByDate.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-200 rounded-xl p-6 text-center">
          <p className="text-xs text-slate-500">
            Nenhum lançamento encontrado com os filtros selecionados.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {groupedByDate.map(([date, items]) => (
            <div key={date} className="space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-0.5">
                {formatDateBR(date)}
              </p>
              <div className="space-y-1.5">
                {items.map((tx) => (
                  <TransactionFeedItem
                    key={tx.id}
                    transaction={tx}
                    showAuthor={isGroup}
                    onSelect={onEditTransaction}
                    onViewReceipt={onViewReceipt}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
