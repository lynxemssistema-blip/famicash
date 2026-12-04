import { useMemo, useState } from 'react';
import { Filter, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDateBR } from '../lib/format';
import type { TransactionWithRelations } from '../types/database';
import { TransactionFeedItem } from './TransactionFeedItem';

interface LedgerViewProps {
  onEditTransaction: (tx: TransactionWithRelations) => void;
  onViewReceipt: (tx: TransactionWithRelations) => void;
}

export function LedgerView({ onEditTransaction, onViewReceipt }: LedgerViewProps) {
  const { workspace, transactions, categories, members, canViewGroupBalance } = useApp();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'expense' | 'income'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [memberFilter, setMemberFilter] = useState<string>('all');

  const isGroup = workspace.type === 'group';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (categoryFilter !== 'all' && tx.category_id !== categoryFilter) return false;
      if (isGroup && memberFilter !== 'all' && tx.user_id !== memberFilter) return false;
      if (q) {
        const desc = tx.description.toLowerCase();
        const cat = tx.category?.name.toLowerCase() ?? '';
        const author = tx.author?.full_name.toLowerCase() ?? '';
        if (!desc.includes(q) && !cat.includes(q) && !author.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, typeFilter, categoryFilter, memberFilter, search, isGroup]);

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

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of filtered) {
      if (tx.type === 'income') income += tx.amount;
      else expense += tx.amount;
    }
    return { income, expense };
  }, [filtered]);

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar descrição, categoria ou pessoa..."
            className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        {/* Type Filter Chips */}
        <div className="flex items-center gap-2">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'expense', label: 'Despesas' },
              { id: 'income', label: 'Receitas' },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setTypeFilter(chip.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                typeFilter === chip.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {/* Category & Member Dropdowns */}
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
        </div>
      </div>

      {/* Filtered Summary Strip */}
      <div className="grid grid-cols-2 gap-2 bg-white rounded-2xl border border-slate-200/80 p-3 text-xs">
        <div>
          <span className="text-slate-500">Receitas filtradas</span>
          <p className="font-bold text-emerald-600 tabular-nums mt-0.5">
            {formatCurrency(totals.income)}
          </p>
        </div>
        <div className="text-right">
          <span className="text-slate-500">Despesas filtradas</span>
          <p className="font-bold text-rose-600 tabular-nums mt-0.5">
            {formatCurrency(totals.expense)}
          </p>
        </div>
      </div>

      {/* Grouped List */}
      {groupedByDate.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-200 rounded-2xl p-8 text-center">
          <p className="text-xs text-slate-500">
            Nenhum lançamento encontrado com os filtros selecionados.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByDate.map(([date, items]) => (
            <div key={date} className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
                {formatDateBR(date)}
              </p>
              <div className="space-y-2">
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
