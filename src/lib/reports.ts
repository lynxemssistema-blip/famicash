import type { BankAccount, MonthPeriod, TransactionWithRelations } from '../types/database';
import { isOpeningBalanceTransaction } from './finance';
import { formatCurrency, formatDateBR, formatMonthYear, getTodayISO, shiftMonthPeriod } from './format';

export type ReportPreset = 'current_month' | 'last_3_months' | 'current_year' | 'custom';
export type ReportViewMode = 'category' | 'description' | 'member' | 'detailed';

export interface ReportFilter {
  type: 'all' | 'expense' | 'income';
  categoryId: string;
  descriptionQuery: string;
  memberId: string;
  accountId: string;
  reconciled: 'all' | 'reconciled' | 'pending';
}

export interface ReportGroupRow {
  key: string;
  label: string;
  icon?: string;
  count: number;
  totalIncome: number;
  totalExpense: number;
  totalAmount: number;
  averageAmount: number;
  percentage: number;
  lastDate: string;
  items: TransactionWithRelations[];
}

export interface ReportTotals {
  totalIncome: number;
  totalExpense: number;
  balance: number;
  count: number;
}

export interface ReportExportParams {
  workspaceName: string;
  periodLabel: string;
  startDate: string;
  endDate: string;
  viewMode: ReportViewMode;
  filter: ReportFilter;
  totals: ReportTotals;
  groupedRows: ReportGroupRow[];
  transactions: TransactionWithRelations[];
  bankAccounts?: BankAccount[];
  isGroup?: boolean;
}

export const DEFAULT_REPORT_FILTER: ReportFilter = {
  type: 'expense',
  categoryId: 'all',
  descriptionQuery: '',
  memberId: 'all',
  accountId: 'all',
  reconciled: 'all',
};

function round2(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function normalizeReportText(text: string): string {
  return (text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function getReportDateRange(
  preset: Exclude<ReportPreset, 'custom'>,
  period: MonthPeriod
): { startDate: string; endDate: string; periodLabel: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const lastDayOf = (year: number, month: number) =>
    new Date(Date.UTC(year, month, 0)).getUTCDate();

  if (preset === 'current_year') {
    return {
      startDate: `${period.year}-01-01`,
      endDate: `${period.year}-12-31`,
      periodLabel: `Ano de ${period.year}`,
    };
  }

  if (preset === 'last_3_months') {
    const start = shiftMonthPeriod(period, -2);
    const endLastDay = lastDayOf(period.year, period.month);
    return {
      startDate: `${start.year}-${pad(start.month)}-01`,
      endDate: `${period.year}-${pad(period.month)}-${pad(endLastDay)}`,
      periodLabel: `${formatMonthYear(start.year, start.month)} a ${formatMonthYear(period.year, period.month)}`,
    };
  }

  const lastDay = lastDayOf(period.year, period.month);
  return {
    startDate: `${period.year}-${pad(period.month)}-01`,
    endDate: `${period.year}-${pad(period.month)}-${pad(lastDay)}`,
    periodLabel: formatMonthYear(period.year, period.month),
  };
}

export function filterTransactionsForReport(
  transactions: TransactionWithRelations[],
  filter: ReportFilter
): TransactionWithRelations[] {
  const query = normalizeReportText(filter.descriptionQuery);

  return transactions.filter((tx) => {
    if (tx.is_settlement) return false;
    if (isOpeningBalanceTransaction(tx)) return false;
    if (filter.type !== 'all' && tx.type !== filter.type) return false;
    if (filter.categoryId !== 'all') {
      if (filter.categoryId === '__uncategorized__') {
        if (tx.category_id) return false;
      } else if (tx.category_id !== filter.categoryId) {
        return false;
      }
    }
    if (filter.memberId !== 'all' && tx.user_id !== filter.memberId) return false;
    if (filter.accountId !== 'all' && tx.bank_account_id !== filter.accountId) return false;
    if (filter.reconciled === 'reconciled' && !tx.reconciled) return false;
    if (filter.reconciled === 'pending' && tx.reconciled) return false;

    if (query) {
      const desc = normalizeReportText(tx.description);
      const cat = normalizeReportText(tx.category?.name ?? '');
      const bank = normalizeReportText(tx.bank_name ?? '');
      const author = normalizeReportText(tx.author?.full_name ?? '');
      const counterparty = normalizeReportText(tx.counterparty_name ?? '');
      const cpBank = normalizeReportText(tx.counterparty_bank ?? '');
      const method = normalizeReportText(tx.payment_method ?? '');
      const details = normalizeReportText(tx.statement_details ?? '');
      if (
        !desc.includes(query) &&
        !cat.includes(query) &&
        !bank.includes(query) &&
        !author.includes(query) &&
        !counterparty.includes(query) &&
        !cpBank.includes(query) &&
        !method.includes(query) &&
        !details.includes(query)
      ) {
        return false;
      }
    }

    return true;
  });
}

export function calculateReportTotals(
  transactions: Pick<TransactionWithRelations, 'type' | 'amount'>[]
): ReportTotals {
  let totalIncome = 0;
  let totalExpense = 0;
  for (const tx of transactions) {
    const val = Number(tx.amount) || 0;
    if (tx.type === 'income') totalIncome += val;
    else totalExpense += val;
  }
  totalIncome = round2(totalIncome);
  totalExpense = round2(totalExpense);
  return {
    totalIncome,
    totalExpense,
    balance: round2(totalIncome - totalExpense),
    count: transactions.length,
  };
}

function aggregateReportGroups(
  transactions: TransactionWithRelations[],
  focusType: ReportFilter['type'],
  keySelector: (tx: TransactionWithRelations) => { key: string; label: string; icon?: string }
): ReportGroupRow[] {
  const relevant =
    focusType === 'all' ? transactions : transactions.filter((tx) => tx.type === focusType);

  if (relevant.length === 0) return [];

  const buckets = new Map<
    string,
    {
      label: string;
      icon?: string;
      totalIncome: number;
      totalExpense: number;
      lastDate: string;
      items: TransactionWithRelations[];
    }
  >();

  for (const tx of relevant) {
    const { key, label, icon } = keySelector(tx);
    const amount = Number(tx.amount) || 0;
    const existing = buckets.get(key);
    if (existing) {
      if (tx.type === 'income') existing.totalIncome += amount;
      else existing.totalExpense += amount;
      if (tx.transaction_date > existing.lastDate) {
        existing.lastDate = tx.transaction_date;
      }
      if (!existing.icon && icon) existing.icon = icon;
      existing.items.push(tx);
    } else {
      buckets.set(key, {
        label,
        icon,
        totalIncome: tx.type === 'income' ? amount : 0,
        totalExpense: tx.type === 'expense' ? amount : 0,
        lastDate: tx.transaction_date,
        items: [tx],
      });
    }
  }

  let grandTotal = 0;
  const rows: ReportGroupRow[] = [];

  for (const [key, bucket] of buckets.entries()) {
    const totalIncome = round2(bucket.totalIncome);
    const totalExpense = round2(bucket.totalExpense);
    const totalAmount =
      focusType === 'income'
        ? totalIncome
        : focusType === 'expense'
        ? totalExpense
        : round2(totalIncome + totalExpense);
    grandTotal += totalAmount;
    const sortedItems = [...bucket.items].sort((a, b) =>
      b.transaction_date.localeCompare(a.transaction_date)
    );
    rows.push({
      key,
      label: bucket.label,
      icon: bucket.icon,
      count: bucket.items.length,
      totalIncome,
      totalExpense,
      totalAmount,
      averageAmount: round2(totalAmount / bucket.items.length),
      percentage: 0,
      lastDate: bucket.lastDate,
      items: sortedItems,
    });
  }

  rows.sort((a, b) => b.totalAmount - a.totalAmount || b.count - a.count || a.label.localeCompare(b.label, 'pt-BR'));

  for (const row of rows) {
    row.percentage = grandTotal > 0 ? Math.round((row.totalAmount / grandTotal) * 1000) / 10 : 0;
  }

  return rows;
}

export function buildCategoryReport(
  transactions: TransactionWithRelations[],
  focusType: ReportFilter['type'] = 'expense'
): ReportGroupRow[] {
  return aggregateReportGroups(transactions, focusType, (tx) => ({
    key: tx.category_id ?? '__uncategorized__',
    label: tx.category?.name ?? 'Sem categoria',
    icon: tx.category?.icon ?? 'tag',
  }));
}

export function buildDescriptionReport(
  transactions: TransactionWithRelations[],
  focusType: ReportFilter['type'] = 'expense'
): ReportGroupRow[] {
  return aggregateReportGroups(transactions, focusType, (tx) => {
    const raw = tx.description.trim() || 'Sem descrição';
    const normalized = normalizeReportText(raw) || 'sem descricao';
    return {
      key: normalized,
      label: raw,
      icon: tx.category?.icon ?? 'tag',
    };
  });
}

export function buildMemberReport(
  transactions: TransactionWithRelations[],
  focusType: ReportFilter['type'] = 'expense'
): ReportGroupRow[] {
  return aggregateReportGroups(transactions, focusType, (tx) => ({
    key: tx.user_id,
    label: tx.author?.full_name?.trim() || 'Integrante',
  }));
}

export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  const trimmedStart = str.replace(/^[\s\u00A0]+/, '');
  const safe =
    trimmedStart.length > 0 && ['=', '+', '-', '@', '\t', '\r'].includes(trimmedStart[0])
      ? `'${str}`
      : str;
  if (/[;"\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getViewTitle(mode: ReportViewMode): string {
  switch (mode) {
    case 'category':
      return 'Relatório por Categoria';
    case 'description':
      return 'Relatório por Descrição';
    case 'member':
      return 'Relatório por Integrante';
    default:
      return 'Relatório Detalhado';
  }
}

export function buildReportCsv(params: ReportExportParams): string {
  const {
    workspaceName,
    periodLabel,
    startDate,
    endDate,
    viewMode,
    totals,
    groupedRows,
    transactions,
    bankAccounts = [],
  } = params;

  const accountMap = new Map(
    bankAccounts.map((a) => [
      a.id,
      `${a.nickname || a.bank_name}${a.account_number ? ` (${a.account_number})` : ''}`,
    ])
  );

  const lines: string[] = [];
  const pushRow = (cells: Array<string | number | null | undefined>) => {
    lines.push(cells.map(sanitizeCsvCell).join(';'));
  };

  pushRow(['FamiCash — Relatório Financeiro']);
  pushRow(['Espaço', workspaceName]);
  pushRow(['Visão', getViewTitle(viewMode)]);
  pushRow(['Período', `${periodLabel} (${formatDateBR(startDate)} a ${formatDateBR(endDate)})`]);
  pushRow(['Emitido em', formatDateBR(getTodayISO())]);
  lines.push('');

  pushRow(['Resumo Geral', 'Valor (R$)']);
  pushRow(['Total de Receitas', totals.totalIncome.toFixed(2).replace('.', ',')]);
  pushRow(['Total de Despesas', totals.totalExpense.toFixed(2).replace('.', ',')]);
  pushRow(['Saldo do Período', totals.balance.toFixed(2).replace('.', ',')]);
  pushRow(['Quantidade de Lançamentos', totals.count]);
  lines.push('');

  if (groupedRows.length > 0 && viewMode !== 'detailed') {
    const groupHeader =
      viewMode === 'category'
        ? 'Categoria'
        : viewMode === 'description'
        ? 'Descrição Agrupada'
        : 'Integrante';
    pushRow([groupHeader, 'Ocorrências', 'Participação (%)', 'Ticket Médio (R$)', 'Total (R$)', 'Última Data']);
    for (const row of groupedRows) {
      pushRow([
        row.label,
        row.count,
        `${row.percentage.toFixed(1).replace('.', ',')}%`,
        row.averageAmount.toFixed(2).replace('.', ','),
        row.totalAmount.toFixed(2).replace('.', ','),
        formatDateBR(row.lastDate),
      ]);
    }
    lines.push('');
  }

  pushRow([
    'Data',
    'Tipo',
    'Descrição',
    'Destinatário/Remetente',
    'Meio',
    'CPF/CNPJ',
    'Banco Contraparte',
    'Categoria',
    'Conta / Cartão',
    'Autor',
    'Conciliado',
    'Valor (R$)',
    'Detalhes do Extrato',
  ]);
  const sortedTx = [...transactions].sort((a, b) =>
    b.transaction_date.localeCompare(a.transaction_date)
  );
  for (const tx of sortedTx) {
    const accLabel = tx.bank_account_id
      ? accountMap.get(tx.bank_account_id) ?? tx.bank_name ?? ''
      : tx.bank_name ?? '';
    pushRow([
      formatDateBR(tx.transaction_date),
      tx.type === 'income' ? 'Receita' : 'Despesa',
      tx.description,
      tx.counterparty_name ?? '',
      tx.payment_method ?? '',
      tx.counterparty_document ?? '',
      tx.counterparty_bank ?? '',
      tx.category?.name ?? 'Sem categoria',
      accLabel,
      tx.author?.full_name ?? '',
      tx.reconciled ? 'Sim' : 'Não',
      Number(tx.amount).toFixed(2).replace('.', ','),
      tx.statement_details ?? '',
    ]);
  }

  return '\uFEFF' + lines.join('\r\n');
}

export function buildPrintableReportHtml(params: ReportExportParams): string {
  const {
    workspaceName,
    periodLabel,
    startDate,
    endDate,
    viewMode,
    filter,
    totals,
    groupedRows,
    transactions,
    bankAccounts = [],
    isGroup,
  } = params;

  const accountMap = new Map(
    bankAccounts.map((a) => [
      a.id,
      `${a.nickname || a.bank_name}${a.account_number ? ` (${a.account_number})` : ''}`,
    ])
  );

  const filterNotes: string[] = [];
  if (filter.type !== 'all') {
    filterNotes.push(filter.type === 'expense' ? 'Somente Despesas' : 'Somente Receitas');
  }
  if (filter.descriptionQuery.trim()) {
    filterNotes.push(`Busca: "${filter.descriptionQuery.trim()}"`);
  }
  if (filter.reconciled !== 'all') {
    filterNotes.push(filter.reconciled === 'reconciled' ? 'Conciliados' : 'Não conciliados');
  }

  const groupColTitle =
    viewMode === 'category'
      ? 'Categoria'
      : viewMode === 'description'
      ? 'Descrição'
      : 'Integrante';

  const groupedSection =
    groupedRows.length > 0 && viewMode !== 'detailed'
      ? `
      <section class="section">
        <h2>Resumo ${escapeHtml(getViewTitle(viewMode))}</h2>
        <table>
          <thead>
            <tr>
              <th>${escapeHtml(groupColTitle)}</th>
              <th class="num">Qtd.</th>
              <th class="num">Média</th>
              <th class="num">%</th>
              <th class="num">Total (R$)</th>
            </tr>
          </thead>
          <tbody>
            ${groupedRows
              .map(
                (r) => `
              <tr>
                <td>
                  <strong>${escapeHtml(r.label)}</strong>
                  <div class="bar-bg"><div class="bar-fill" style="width:${Math.min(100, Math.max(2, r.percentage))}%"></div></div>
                </td>
                <td class="num">${r.count}</td>
                <td class="num">${escapeHtml(formatCurrency(r.averageAmount))}</td>
                <td class="num">${r.percentage.toFixed(1).replace('.', ',')}%</td>
                <td class="num"><strong>${escapeHtml(formatCurrency(r.totalAmount))}</strong></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`
      : '';

  const sortedTx = [...transactions].sort((a, b) =>
    b.transaction_date.localeCompare(a.transaction_date)
  );

  const detailsRows = sortedTx
    .map((tx) => {
      const accLabel = tx.bank_account_id
        ? accountMap.get(tx.bank_account_id) ?? tx.bank_name ?? '-'
        : tx.bank_name ?? '-';
      return `
      <tr>
        <td>${escapeHtml(formatDateBR(tx.transaction_date))}</td>
        <td>${escapeHtml(tx.description)}</td>
        <td>${escapeHtml(tx.category?.name ?? 'Sem categoria')}</td>
        ${isGroup ? `<td>${escapeHtml(tx.author?.full_name ?? '-')}</td>` : ''}
        <td>${escapeHtml(accLabel)}</td>
        <td class="num ${tx.type === 'income' ? 'income' : 'expense'}">
          ${tx.type === 'income' ? '+' : '-'}${escapeHtml(formatCurrency(tx.amount))}
        </td>
      </tr>`;
    })
    .join('');

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>FamiCash — ${escapeHtml(getViewTitle(viewMode))}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 24px; font-size: 12px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #059669; padding-bottom: 12px; margin-bottom: 16px; }
    .brand { font-size: 18px; font-weight: 800; color: #059669; }
    .subtitle { color: #475569; margin-top: 2px; font-size: 12px; }
    .meta { text-align: right; font-size: 11px; color: #64748b; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px; background: #f8fafc; }
    .kpi-label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .kpi-value { font-size: 15px; font-weight: 800; margin-top: 4px; }
    .income { color: #059669; }
    .expense { color: #e11d48; }
    .section { margin-bottom: 20px; }
    h2 { font-size: 13px; margin: 0 0 8px 0; color: #0f172a; border-left: 3px solid #059669; padding-left: 8px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 7px 6px; text-align: left; vertical-align: middle; }
    th { font-size: 10px; text-transform: uppercase; color: #64748b; background: #f8fafc; }
    .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .bar-bg { height: 5px; background: #e2e8f0; border-radius: 999px; margin-top: 4px; overflow: hidden; }
    .bar-fill { height: 100%; background: #059669; border-radius: 999px; }
    .footer { margin-top: 24px; font-size: 10px; color: #94a3b8; text-align: center; border-top: 1px solid #e2e8f0; padding-top: 8px; }
    @media print { body { margin: 12px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">FamiCash • ${escapeHtml(getViewTitle(viewMode))}</div>
      <div class="subtitle"><strong>Espaço:</strong> ${escapeHtml(workspaceName)} &bull; <strong>Período:</strong> ${escapeHtml(periodLabel)} (${escapeHtml(formatDateBR(startDate))} a ${escapeHtml(formatDateBR(endDate))})</div>
      ${filterNotes.length > 0 ? `<div class="subtitle">Filtros: ${escapeHtml(filterNotes.join(' • '))}</div>` : ''}
    </div>
    <div class="meta">Emitido em<br /><strong>${escapeHtml(formatDateBR(getTodayISO()))}</strong></div>
  </div>

  <div class="kpis">
    <div class="kpi">
      <div class="kpi-label">Receitas</div>
      <div class="kpi-value income">${escapeHtml(formatCurrency(totals.totalIncome))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Despesas</div>
      <div class="kpi-value expense">${escapeHtml(formatCurrency(totals.totalExpense))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Saldo do Período</div>
      <div class="kpi-value ${totals.balance >= 0 ? 'income' : 'expense'}">${escapeHtml(formatCurrency(totals.balance))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Lançamentos</div>
      <div class="kpi-value">${totals.count}</div>
    </div>
  </div>

  ${groupedSection}

  <section class="section">
    <h2>Lançamentos Incluídos (${sortedTx.length})</h2>
    <table>
      <thead>
        <tr>
          <th>Data</th>
          <th>Descrição</th>
          <th>Categoria</th>
          ${isGroup ? '<th>Autor</th>' : ''}
          <th>Conta / Banco</th>
          <th class="num">Valor</th>
        </tr>
      </thead>
      <tbody>
        ${detailsRows || `<tr><td colspan="${isGroup ? 6 : 5}">Nenhum lançamento encontrado.</td></tr>`}
      </tbody>
    </table>
  </section>

  <div class="footer">Gerado pelo FamiCash • Controle Financeiro Pessoal, Familiar e de Grupos</div>
</body>
</html>`;
}

export function buildWhatsAppReportText(params: {
  workspaceName: string;
  periodLabel: string;
  viewMode: ReportViewMode;
  totals: ReportTotals;
  groupedRows: ReportGroupRow[];
  memberCount?: number;
}): string {
  const { workspaceName, periodLabel, viewMode, totals, groupedRows, memberCount = 1 } = params;
  const lines: string[] = [
    `*FamiCash — ${getViewTitle(viewMode)}*`,
    `Espaço: *${workspaceName}*`,
    `Período: ${periodLabel}`,
    '',
    `Receitas: ${formatCurrency(totals.totalIncome)}`,
    `Despesas: ${formatCurrency(totals.totalExpense)}`,
    `Saldo: ${formatCurrency(totals.balance)} (${totals.count} lançamentos)`,
  ];

  if (groupedRows.length > 0 && viewMode !== 'detailed') {
    lines.push('');
    lines.push('*Principais itens:*');
    for (const row of groupedRows.slice(0, 10)) {
      lines.push(
        `• ${row.label}: ${formatCurrency(row.totalAmount)} (${row.count}x • ${row.percentage.toFixed(1).replace('.', ',')}%)`
      );
    }
    if (groupedRows.length > 10) {
      lines.push(`... e mais ${groupedRows.length - 10} itens.`);
    }
  }

  if (memberCount > 1 && totals.totalExpense > 0) {
    lines.push('');
    lines.push(
      `Rateio igual (${memberCount} pessoas): *${formatCurrency(round2(totals.totalExpense / memberCount))}* por pessoa`
    );
  }

  return lines.join('\n');
}
