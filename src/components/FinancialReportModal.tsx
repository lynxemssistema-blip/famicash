import { useEffect, useMemo, useState } from 'react';
import {
  AlignLeft,
  Calendar,
  ChevronDown,
  ChevronUp,
  Download,
  FileBarChart2,
  FileSpreadsheet,
  Filter,
  List,
  Loader2,
  Lock,
  Search,
  Share2,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrency, formatDateBR } from '../lib/format';
import {
  buildCategoryReport,
  buildDescriptionReport,
  buildMemberReport,
  buildReportCsv,
  buildWhatsAppReportText,
  calculateReportTotals,
  DEFAULT_REPORT_FILTER,
  filterTransactionsForReport,
  getReportDateRange,
  type ReportFilter,
  type ReportGroupRow,
  type ReportPreset,
  type ReportViewMode,
} from '../lib/reports';
import type { TransactionWithRelations } from '../types/database';
import { CategoryIcon } from './CategoryIcon';

interface FinancialReportModalProps {
  open: boolean;
  onClose: () => void;
  initialFilter?: Partial<ReportFilter>;
}

export function FinancialReportModal({
  open,
  onClose,
  initialFilter,
}: FinancialReportModalProps) {
  const {
    workspace,
    isSharedGroup,
    period,
    categories,
    members,
    bankAccounts,
    transactions: currentMonthTransactions,
    canViewGroupBalance,
    getTransactionsByDateRange,
    showToast,
  } = useApp();

  const isGroup = isSharedGroup;
  const groupId = workspace.type === 'group' ? workspace.group.id : null;
  const workspaceName =
    workspace.type === 'group' ? workspace.group.name : 'Minha Conta (Principal)';

  const [preset, setPreset] = useState<ReportPreset>('current_month');
  const [customStart, setCustomStart] = useState(() =>
    getReportDateRange('current_month', period).startDate
  );
  const [customEnd, setCustomEnd] = useState(() =>
    getReportDateRange('current_month', period).endDate
  );

  const [filter, setFilter] = useState<ReportFilter>(DEFAULT_REPORT_FILTER);
  const [viewMode, setViewMode] = useState<ReportViewMode>('category');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const [rangeTransactions, setRangeTransactions] = useState<TransactionWithRelations[]>([]);
  const [loading, setLoading] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Reset initial filter & period whenever modal opens
  useEffect(() => {
    if (!open) return;
    const baseRange = getReportDateRange('current_month', period);
    setPreset('current_month');
    setCustomStart(baseRange.startDate);
    setCustomEnd(baseRange.endDate);
    setFilter({
      ...DEFAULT_REPORT_FILTER,
      ...initialFilter,
    });
    setExpandedKey(null);
    if (!isGroup && viewMode === 'member') {
      setViewMode('category');
    }
  }, [open, period, initialFilter, isGroup]);

  const activeRange = useMemo(() => {
    if (preset !== 'custom') {
      return getReportDateRange(preset, period);
    }
    const startDate = customStart <= customEnd ? customStart : customEnd;
    const endDate = customStart <= customEnd ? customEnd : customStart;
    return {
      startDate,
      endDate,
      periodLabel: `${formatDateBR(startDate)} a ${formatDateBR(endDate)}`,
    };
  }, [preset, period, customStart, customEnd]);

  // Fetch isolated transactions for selected period
  useEffect(() => {
    if (!open) return;

    if (preset === 'current_month') {
      setRangeTransactions(currentMonthTransactions);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    getTransactionsByDateRange(groupId, activeRange.startDate, activeRange.endDate)
      .then((rows) => {
        if (active) setRangeTransactions(rows);
      })
      .catch((err) => {
        if (active) {
          showToast(
            err instanceof Error ? err.message : 'Erro ao carregar dados do relatório.',
            'error'
          );
          setRangeTransactions([]);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    open,
    preset,
    groupId,
    activeRange.startDate,
    activeRange.endDate,
    currentMonthTransactions,
    getTransactionsByDateRange,
    showToast,
  ]);

  const filteredTransactions = useMemo(
    () => filterTransactionsForReport(rangeTransactions, filter),
    [rangeTransactions, filter]
  );

  const totals = useMemo(
    () => calculateReportTotals(filteredTransactions),
    [filteredTransactions]
  );

  const groupedRows = useMemo<ReportGroupRow[]>(() => {
    if (viewMode === 'category') {
      return buildCategoryReport(filteredTransactions, filter.type);
    }
    if (viewMode === 'description') {
      return buildDescriptionReport(filteredTransactions, filter.type);
    }
    if (viewMode === 'member') {
      return buildMemberReport(filteredTransactions, filter.type);
    }
    return [];
  }, [filteredTransactions, viewMode, filter.type]);

  const sortedDetailedTransactions = useMemo(
    () =>
      [...filteredTransactions].sort((a, b) =>
        b.transaction_date.localeCompare(a.transaction_date)
      ),
    [filteredTransactions]
  );

  const splitParticipantCount = isGroup
    ? Math.max(members.length, groupedRows.length)
    : 1;

  if (!open) return null;

  function handleExportCsv() {
    if (filteredTransactions.length === 0) {
      showToast('Não há lançamentos neste filtro para exportar.', 'error');
      return;
    }
    const csv = buildReportCsv({
      workspaceName,
      periodLabel: activeRange.periodLabel,
      startDate: activeRange.startDate,
      endDate: activeRange.endDate,
      viewMode,
      filter,
      totals,
      groupedRows,
      transactions: filteredTransactions,
      bankAccounts,
      isGroup,
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `famicash-relatorio-${activeRange.startDate}-a-${activeRange.endDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Planilha CSV gerada com sucesso!');
  }

  async function handleDownloadPdf() {
    if (filteredTransactions.length === 0) {
      showToast('Não há lançamentos neste filtro para gerar PDF.', 'error');
      return;
    }
    setExportingPdf(true);
    try {
      const { downloadReportPdf } = await import('../lib/reportPdf');
      downloadReportPdf({
        workspaceName,
        periodLabel: activeRange.periodLabel,
        startDate: activeRange.startDate,
        endDate: activeRange.endDate,
        viewMode,
        filter,
        totals,
        groupedRows,
        transactions: filteredTransactions,
        bankAccounts,
        isGroup,
        memberCount: isGroup && canViewGroupBalance ? splitParticipantCount : 1,
      });
      showToast('Relatório PDF baixado com sucesso!');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Não foi possível gerar o arquivo PDF.',
        'error'
      );
    } finally {
      setExportingPdf(false);
    }
  }

  function handleShareWhatsApp() {
    if (filteredTransactions.length === 0) {
      showToast('Não há lançamentos neste filtro para compartilhar.', 'error');
      return;
    }
    const text = buildWhatsAppReportText({
      workspaceName,
      periodLabel: activeRange.periodLabel,
      viewMode,
      totals,
      groupedRows,
      memberCount: isGroup && canViewGroupBalance ? splitParticipantCount : 1,
    });
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg h-[92dvh] sm:h-auto sm:max-h-[90dvh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-100 bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
              <FileBarChart2 className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-slate-900 truncate">
                Relatórios Financeiros
              </h2>
              <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1 truncate">
                {isGroup ? <Users className="w-3 h-3 text-sky-600 shrink-0" /> : <Lock className="w-3 h-3 text-emerald-600 shrink-0" />}
                <span className="truncate">{workspaceName}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar relatório"
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Period Preset Selector */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Calendar className="w-3.5 h-3.5 text-violet-600" />
              <span>Período do relatório</span>
              <span className="text-[11px] font-medium text-slate-400 ml-auto truncate">
                {activeRange.periodLabel}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'current_month', label: 'Este mês' },
                  { id: 'last_3_months', label: '3 meses' },
                  { id: 'current_year', label: 'Ano' },
                  { id: 'custom', label: 'Período' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPreset(item.id)}
                  className={`py-2 px-2 rounded-xl text-[11px] font-bold transition-all ${
                    preset === item.id
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {preset === 'custom' && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                    Data inicial
                  </label>
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                    Data final
                  </label>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Filters Box */}
          <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-3 space-y-2.5">
            <div className="grid grid-cols-3 bg-white p-1 rounded-xl border border-slate-200/80 text-xs font-semibold">
              {(
                [
                  { id: 'expense', label: 'Despesas' },
                  { id: 'income', label: 'Receitas' },
                  { id: 'all', label: 'Tudo' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setFilter((prev) => ({ ...prev, type: t.id }));
                    setExpandedKey(null);
                  }}
                  className={`py-1.5 rounded-lg transition-all ${
                    filter.type === t.id
                      ? t.id === 'expense'
                        ? 'bg-rose-600 text-white'
                        : t.id === 'income'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={filter.descriptionQuery}
                onChange={(e) =>
                  setFilter((prev) => ({ ...prev, descriptionQuery: e.target.value }))
                }
                placeholder="Filtrar por descrição da despesa (ex.: Açougue, Cemig, Mercado)..."
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex items-center bg-white border border-slate-200 rounded-xl px-2.5 py-1.5">
                <Filter className="w-3.5 h-3.5 text-slate-400 mr-1.5 shrink-0" />
                <select
                  value={filter.categoryId}
                  onChange={(e) =>
                    setFilter((prev) => ({ ...prev, categoryId: e.target.value }))
                  }
                  aria-label="Filtrar categoria no relatório"
                  className="w-full text-xs font-medium text-slate-700 bg-transparent focus:outline-none"
                >
                  <option value="all">Todas as categorias</option>
                  <option value="__uncategorized__">Sem categoria</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.type === 'income' ? 'Receita' : 'Despesa'})
                    </option>
                  ))}
                </select>
              </div>

              {isGroup && canViewGroupBalance && (
                <select
                  value={filter.memberId}
                  onChange={(e) =>
                    setFilter((prev) => ({ ...prev, memberId: e.target.value }))
                  }
                  aria-label="Filtrar integrante no relatório"
                  className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:outline-none"
                >
                  <option value="all">Todos os integrantes</option>
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.profile.full_name}
                    </option>
                  ))}
                </select>
              )}

              {bankAccounts.length > 0 && (
                <select
                  value={filter.accountId}
                  onChange={(e) =>
                    setFilter((prev) => ({ ...prev, accountId: e.target.value }))
                  }
                  aria-label="Filtrar conta no relatório"
                  className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:outline-none sm:col-span-2"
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
              )}
            </div>
          </div>

          {isGroup && !canViewGroupBalance && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800">
              Privacidade ativa: neste grupo você visualiza apenas os seus próprios lançamentos no relatório.
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-emerald-50/80 border border-emerald-100 p-2.5">
              <span className="text-[10px] font-bold uppercase text-emerald-700">Receitas</span>
              <p className="text-xs sm:text-sm font-extrabold text-emerald-700 tabular-nums mt-0.5 truncate">
                {formatCurrency(totals.totalIncome)}
              </p>
            </div>
            <div className="rounded-2xl bg-rose-50/80 border border-rose-100 p-2.5">
              <span className="text-[10px] font-bold uppercase text-rose-700">Despesas</span>
              <p className="text-xs sm:text-sm font-extrabold text-rose-700 tabular-nums mt-0.5 truncate">
                {formatCurrency(totals.totalExpense)}
              </p>
            </div>
            <div className="rounded-2xl bg-slate-100 border border-slate-200/80 p-2.5">
              <span className="text-[10px] font-bold uppercase text-slate-600">
                Saldo ({totals.count})
              </span>
              <p
                className={`text-xs sm:text-sm font-extrabold tabular-nums mt-0.5 truncate ${
                  totals.balance >= 0 ? 'text-slate-900' : 'text-rose-700'
                }`}
              >
                {formatCurrency(totals.balance)}
              </p>
            </div>
          </div>

          {/* Grouping Mode Switcher */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => {
                setViewMode('category');
                setExpandedKey(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold shrink-0 transition-all ${
                viewMode === 'category'
                  ? 'bg-violet-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              <span>Por Categoria</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setViewMode('description');
                setExpandedKey(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold shrink-0 transition-all ${
                viewMode === 'description'
                  ? 'bg-violet-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <AlignLeft className="w-3.5 h-3.5" />
              <span>Por Descrição</span>
            </button>

            {isGroup && canViewGroupBalance && (
              <button
                type="button"
                onClick={() => {
                  setViewMode('member');
                  setExpandedKey(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold shrink-0 transition-all ${
                  viewMode === 'member'
                    ? 'bg-violet-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Por Pessoa</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setViewMode('detailed');
                setExpandedKey(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold shrink-0 transition-all ${
                viewMode === 'detailed'
                  ? 'bg-violet-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Detalhado</span>
            </button>
          </div>

          {/* Equal Split Box for Groups (when viewing by member & expense > 0) */}
          {viewMode === 'member' && isGroup && canViewGroupBalance && totals.totalExpense > 0 && (
            <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3 flex items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-bold text-sky-900">Rateio igual entre integrantes</p>
                <p className="text-[11px] text-sky-700">
                  {formatCurrency(totals.totalExpense)} dividido por {splitParticipantCount} pessoas
                </p>
              </div>
              <span className="text-sm font-extrabold text-sky-900 tabular-nums shrink-0">
                {formatCurrency(totals.totalExpense / splitParticipantCount)}/pessoa
              </span>
            </div>
          )}

          {/* Report Body */}
          {loading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-violet-600" />
              <span className="text-xs font-medium">Calculando relatório...</span>
            </div>
          ) : viewMode === 'detailed' ? (
            sortedDetailedTransactions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                Nenhum lançamento encontrado para os filtros atuais.
              </div>
            ) : (
              <div className="space-y-2">
                {sortedDetailedTransactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-slate-50 border border-slate-100 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{tx.description}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {formatDateBR(tx.transaction_date)} • {tx.category?.name ?? 'Sem categoria'}
                        {isGroup && tx.author?.full_name ? ` • ${tx.author.full_name}` : ''}
                      </p>
                    </div>
                    <span
                      className={`font-extrabold tabular-nums shrink-0 ${
                        tx.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : '-'}
                      {formatCurrency(tx.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )
          ) : groupedRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              Nenhum dado encontrado para agrupar neste filtro. Tente mudar para &quot;Tudo&quot; ou ampliar o período.
            </div>
          ) : (
            <div className="space-y-2">
              {groupedRows.map((row) => {
                const isExpanded = expandedKey === row.key;
                const isIncomeFocus = filter.type === 'income';
                const barColor = isIncomeFocus ? 'bg-emerald-500' : 'bg-violet-600';

                return (
                  <div
                    key={row.key}
                    className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedKey(isExpanded ? null : row.key)}
                      className="w-full p-3 text-left hover:bg-slate-50/70 transition-colors space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {viewMode === 'category' && (
                            <span className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                              <CategoryIcon name={row.icon} className="w-4 h-4" />
                            </span>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">{row.label}</p>
                            <p className="text-[11px] text-slate-500">
                              {row.count} {row.count === 1 ? 'lançamento' : 'lançamentos'} • Média{' '}
                              {formatCurrency(row.averageAmount)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 text-right">
                          <div>
                            <p
                              className={`text-xs font-extrabold tabular-nums ${
                                isIncomeFocus ? 'text-emerald-600' : 'text-slate-900'
                              }`}
                            >
                              {formatCurrency(row.totalAmount)}
                            </p>
                            <p className="text-[10px] font-bold text-slate-400 tabular-nums">
                              {row.percentage.toFixed(1).replace('.', ',')}%
                            </p>
                          </div>
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4 text-slate-400" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                      </div>

                      <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${barColor}`}
                          style={{ width: `${Math.min(100, Math.max(3, row.percentage))}%` }}
                        />
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-slate-100 bg-slate-50 px-3 py-2 space-y-1.5">
                        {row.items.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-slate-200/50 last:border-b-0"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-800 truncate">
                                {item.description}
                              </p>
                              <p className="text-[10px] text-slate-500 truncate">
                                {formatDateBR(item.transaction_date)}
                                {item.category?.name ? ` • ${item.category.name}` : ''}
                                {isGroup && item.author?.full_name ? ` • ${item.author.full_name}` : ''}
                              </p>
                            </div>
                            <span
                              className={`font-bold tabular-nums shrink-0 ${
                                item.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                              }`}
                            >
                              {formatCurrency(item.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Export Footer */}
        <div className="shrink-0 px-5 py-3.5 pb-safe border-t border-slate-200 bg-white shadow-[0_-4px_16px_rgba(15,23,42,0.06)]">
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={handleDownloadPdf}
              className="py-2.5 px-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{exportingPdf ? 'Gerando...' : 'Baixar PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="py-2.5 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel (CSV)</span>
            </button>

            <button
              type="button"
              onClick={handleShareWhatsApp}
              className="py-2.5 px-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
