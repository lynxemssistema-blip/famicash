import { describe, expect, it } from 'vitest';
import { buildReportPdfDocument, sanitizePdfText } from '../lib/reportPdf';
import {
  buildCategoryReport,
  buildDescriptionReport,
  buildMemberReport,
  buildPrintableReportHtml,
  buildReportCsv,
  buildWhatsAppReportText,
  calculateReportTotals,
  DEFAULT_REPORT_FILTER,
  filterTransactionsForReport,
  getReportDateRange,
} from '../lib/reports';
import type { Category, Profile, TransactionWithRelations } from '../types/database';

const CAT_CHURRAS: Category = {
  id: 'cat-churras',
  group_id: 'g1',
  user_id: null,
  name: 'Carnes & Churrasco',
  type: 'expense',
  icon: 'flame',
};

const CAT_DRINK: Category = {
  id: 'cat-drink',
  group_id: 'g1',
  user_id: null,
  name: 'Bebidas',
  type: 'expense',
  icon: 'beer',
};

const CAT_SALARY: Category = {
  id: 'cat-sal',
  group_id: null,
  user_id: null,
  name: 'Salário',
  type: 'income',
  icon: 'briefcase',
};

const AUTHOR_LUCAS: Profile = {
  id: 'u1',
  full_name: 'Lucas Silva',
  email: 'lucas@test.com',
  avatar_url: null,
  monthly_budget_limit: 0,
  created_at: '2026-01-01T00:00:00Z',
};

const AUTHOR_MARIA: Profile = {
  id: 'u2',
  full_name: 'Maria Souza',
  email: 'maria@test.com',
  avatar_url: null,
  monthly_budget_limit: 0,
  created_at: '2026-01-01T00:00:00Z',
};

const SAMPLE_TXS: TransactionWithRelations[] = [
  {
    id: 't1',
    user_id: 'u1',
    group_id: 'g1',
    category_id: 'cat-churras',
    type: 'expense',
    amount: 180,
    description: 'Açougue Central',
    transaction_date: '2026-12-02',
    created_at: '2026-12-02T10:00:00Z',
    reconciled: true,
    category: CAT_CHURRAS,
    author: AUTHOR_LUCAS,
  },
  {
    id: 't2',
    user_id: 'u2',
    group_id: 'g1',
    category_id: 'cat-churras',
    type: 'expense',
    amount: 120,
    description: '  acougue   central ',
    transaction_date: '2026-12-04',
    created_at: '2026-12-04T11:00:00Z',
    reconciled: false,
    category: CAT_CHURRAS,
    author: AUTHOR_MARIA,
  },
  {
    id: 't3',
    user_id: 'u1',
    group_id: 'g1',
    category_id: 'cat-drink',
    type: 'expense',
    amount: 100,
    description: 'Cerveja e Refrigerante',
    transaction_date: '2026-12-03',
    created_at: '2026-12-03T15:00:00Z',
    reconciled: false,
    category: CAT_DRINK,
    author: AUTHOR_LUCAS,
  },
  {
    id: 't4',
    user_id: 'u2',
    group_id: 'g1',
    category_id: null,
    type: 'expense',
    amount: 50,
    description: '=SUM(A1:A5) Carvão',
    transaction_date: '2026-12-04',
    created_at: '2026-12-04T09:00:00Z',
    reconciled: false,
    category: null,
    author: AUTHOR_MARIA,
  },
  {
    id: 't5',
    user_id: 'u1',
    group_id: 'g1',
    category_id: 'cat-sal',
    type: 'income',
    amount: 600,
    description: 'Rateio da Galera',
    transaction_date: '2026-12-01',
    created_at: '2026-12-01T08:00:00Z',
    reconciled: true,
    category: CAT_SALARY,
    author: AUTHOR_LUCAS,
  },
];

describe('reports helper', () => {
  it('computes accurate date ranges including year wrap for last_3_months', () => {
    expect(getReportDateRange('current_month', { year: 2026, month: 2 })).toEqual({
      startDate: '2026-02-01',
      endDate: '2026-02-28',
      periodLabel: 'Fevereiro de 2026',
    });

    const q = getReportDateRange('last_3_months', { year: 2026, month: 1 });
    expect(q.startDate).toBe('2025-11-01');
    expect(q.endDate).toBe('2026-01-31');

    const yr = getReportDateRange('current_year', { year: 2026, month: 12 });
    expect(yr.startDate).toBe('2026-01-01');
    expect(yr.endDate).toBe('2026-12-31');
  });

  it('filters accent-insensitively by description, category, type and reconciled status', () => {
    const byQuery = filterTransactionsForReport(SAMPLE_TXS, {
      ...DEFAULT_REPORT_FILTER,
      type: 'all',
      descriptionQuery: 'acougue',
    });
    expect(byQuery.map((t) => t.id)).toEqual(['t1', 't2']);

    const onlyReconciled = filterTransactionsForReport(SAMPLE_TXS, {
      ...DEFAULT_REPORT_FILTER,
      type: 'all',
      reconciled: 'reconciled',
    });
    expect(onlyReconciled.map((t) => t.id)).toEqual(['t1', 't5']);
  });

  it('aggregates expenses by category including uncategorized bucket and exact percentages', () => {
    const rows = buildCategoryReport(SAMPLE_TXS, 'expense');
    expect(rows).toHaveLength(3);
    expect(rows[0].label).toBe('Carnes & Churrasco');
    expect(rows[0].totalAmount).toBe(300);
    expect(rows[0].count).toBe(2);
    expect(rows[1].label).toBe('Bebidas');
    expect(rows[1].totalAmount).toBe(100);
    expect(rows[2].label).toBe('Sem categoria');
    expect(rows[2].totalAmount).toBe(50);

    const totalPct = rows.reduce((sum, r) => sum + r.percentage, 0);
    expect(totalPct).toBeCloseTo(100, 0);
  });

  it('aggregates repeated expense descriptions regardless of accents/case/spacing', () => {
    const rows = buildDescriptionReport(SAMPLE_TXS, 'expense');
    expect(rows[0].key).toBe('acougue central');
    expect(rows[0].count).toBe(2);
    expect(rows[0].totalAmount).toBe(300);
    expect(rows[0].averageAmount).toBe(150);
    expect(rows[0].lastDate).toBe('2026-12-04');
  });

  it('aggregates totals by group member and computes period KPIs', () => {
    const totals = calculateReportTotals(SAMPLE_TXS);
    expect(totals).toEqual({
      totalIncome: 600,
      totalExpense: 450,
      balance: 150,
      count: 5,
    });

    const members = buildMemberReport(SAMPLE_TXS, 'expense');
    expect(members[0].label).toBe('Lucas Silva');
    expect(members[0].totalAmount).toBe(280);
    expect(members[1].label).toBe('Maria Souza');
    expect(members[1].totalAmount).toBe(170);
  });

  it('exports UTF-8 BOM CSV with Excel formula injection neutralization', () => {
    const grouped = buildDescriptionReport(SAMPLE_TXS, 'expense');
    const csv = buildReportCsv({
      workspaceName: 'Churrasco da Turma',
      periodLabel: 'Dezembro de 2026',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      viewMode: 'description',
      filter: DEFAULT_REPORT_FILTER,
      totals: calculateReportTotals(SAMPLE_TXS),
      groupedRows: grouped,
      transactions: SAMPLE_TXS,
      isGroup: true,
    });

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain(";'=SUM(A1:A5) Carvão");
    expect(csv).toContain('Açougue Central;2;');
  });

  it('escapes HTML payloads in printable report and formats WhatsApp summary with split', () => {
    const grouped = buildCategoryReport(SAMPLE_TXS, 'expense');
    const xssTx: TransactionWithRelations = {
      ...SAMPLE_TXS[0],
      description: '<script>alert(1)</script>Picanha',
    };

    const html = buildPrintableReportHtml({
      workspaceName: 'Festa <script>x</script>',
      periodLabel: 'Dezembro de 2026',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      viewMode: 'category',
      filter: DEFAULT_REPORT_FILTER,
      totals: calculateReportTotals(SAMPLE_TXS),
      groupedRows: grouped,
      transactions: [xssTx],
      isGroup: true,
    });

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;Picanha');

    const wa = buildWhatsAppReportText({
      workspaceName: 'Churrasco da Turma',
      periodLabel: 'Dezembro de 2026',
      viewMode: 'category',
      totals: calculateReportTotals(SAMPLE_TXS),
      groupedRows: grouped,
      memberCount: 2,
    });
    expect(wa).toContain('Churrasco da Turma');
    expect(wa).toContain('Carnes & Churrasco');
    expect(wa).toContain('Rateio igual (2 pessoas)');
  });

  it('generates a valid binary PDF document with PT-BR sanitization', () => {
    expect(sanitizePdfText('Café • Churrasco 🎉 — R$ 100')).toBe('Café - Churrasco - R$ 100');

    const grouped = buildCategoryReport(SAMPLE_TXS, 'expense');
    const doc = buildReportPdfDocument({
      workspaceName: 'Festa Americana 🎉',
      periodLabel: 'Dezembro de 2026',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      viewMode: 'category',
      filter: DEFAULT_REPORT_FILTER,
      totals: calculateReportTotals(SAMPLE_TXS),
      groupedRows: grouped,
      transactions: SAMPLE_TXS,
      isGroup: true,
      memberCount: 2,
    });

    const buf = doc.output('arraybuffer');
    const header = new TextDecoder().decode(new Uint8Array(buf.slice(0, 7)));
    expect(header).toBe('%PDF-1.');
    expect(buf.byteLength).toBeGreaterThan(1500);
  });
});
