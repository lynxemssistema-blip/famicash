import { describe, expect, it } from 'vitest';
import manifestRaw from '../../public/manifest.json?raw';
import scanReceiptPhp from '../../public/api/scan-receipt.php?raw';
import swRaw from '../../public/sw.js?raw';
import {
  buildInstallmentTransactions,
  computeCardInvoiceSummary,
  getBestPurchaseDayInfo,
  getInvoiceCycleForDate,
} from '../lib/creditCard';
import type { BankAccount, TransactionWithRelations } from '../types/database';

describe('Credit card billing cycles, installments & PWA Share Target', () => {
  it('assigns transactions before and on/after closing day into exact invoice cycles', () => {
    const beforeClosing = getInvoiceCycleForDate('2026-06-09', 10, 17);
    expect(beforeClosing.cycleKey).toBe('2026-06');
    expect(beforeClosing.closingDateIso).toBe('2026-06-10');
    expect(beforeClosing.dueDateIso).toBe('2026-06-17');

    const onClosing = getInvoiceCycleForDate('2026-06-10', 10, 17);
    expect(onClosing.cycleKey).toBe('2026-07');
    expect(onClosing.closingDateIso).toBe('2026-07-10');
    expect(onClosing.dueDateIso).toBe('2026-07-17');

    // When due_day <= closing_day, due date rolls into next month
    const nextMonthDue = getInvoiceCycleForDate('2026-12-26', 25, 5);
    expect(nextMonthDue.closingDateIso).toBe('2027-01-25');
    expect(nextMonthDue.dueDateIso).toBe('2027-02-05');
  });

  it('splits purchases into cent-accurate installments and clamps month-end dates', () => {
    const txs = buildInstallmentTransactions({
      groupId: null,
      categoryId: 'cat-1',
      bankAccountId: 'card-1',
      totalAmount: 100,
      installments: 3,
      description: 'Notebook',
      firstDateIso: '2026-01-31',
    });

    expect(txs).toHaveLength(3);
    expect(txs.map((t) => t.amount)).toEqual([33.34, 33.33, 33.33]);
    expect(txs.reduce((s, t) => Math.round((s + t.amount) * 100) / 100, 0)).toBe(100);
    expect(txs.map((t) => t.transaction_date)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
    expect(txs.map((t) => t.description)).toEqual(['Notebook (1/3)', 'Notebook (2/3)', 'Notebook (3/3)']);
    expect(txs[0].installment_group_id).toBeTruthy();
    expect(txs.every((t) => t.installment_group_id === txs[0].installment_group_id)).toBe(true);
  });

  it('computes committed limit across open/future cycles, available limit, and best purchase day', () => {
    const card: BankAccount = {
      id: 'card-1',
      user_id: 'u1',
      group_id: null,
      bank_name: 'Nubank',
      account_type: 'credit_card',
      account_number: '1234',
      branch: '',
      nickname: 'Roxinho',
      current_balance: 0,
      credit_limit: 5000,
      closing_day: 10,
      due_day: 17,
      created_at: '2026-01-01T00:00:00Z',
    };

    const txs: TransactionWithRelations[] = [
      {
        id: 't1',
        user_id: 'u1',
        group_id: null,
        category_id: 'c1',
        type: 'expense',
        amount: 300,
        description: 'TV (1/3)',
        transaction_date: '2026-06-05',
        bank_account_id: 'card-1',
        installment_index: 1,
        installment_total: 3,
        created_at: '2026-06-05T00:00:00Z',
      },
      {
        id: 't2',
        user_id: 'u1',
        group_id: null,
        category_id: 'c1',
        type: 'expense',
        amount: 300,
        description: 'TV (2/3)',
        transaction_date: '2026-07-05',
        bank_account_id: 'card-1',
        installment_index: 2,
        installment_total: 3,
        created_at: '2026-06-05T00:00:00Z',
      },
    ];

    const summary = computeCardInvoiceSummary(card, txs, '2026-06-06');
    expect(summary.committedLimit).toBe(600);
    expect(summary.availableLimit).toBe(4400);
    expect(summary.utilizationPercent).toBe(12);
    expect(summary.bestPurchaseDay.bestDay).toBe(10);

    const bestWindow = getBestPurchaseDayInfo(10, 17, '2026-06-10');
    expect(bestWindow.isTodayBestWindow).toBe(true);
    expect(bestWindow.maxDaysToPay).toBe(37);
  });

  it('registers PWA Web Share Target and PDF Pix receipt validation', () => {
    const manifest = JSON.parse(manifestRaw) as {
      share_target?: { action?: string; method?: string; enctype?: string };
    };
    expect(manifest.share_target?.action).toBe('/share-receipt');
    expect(manifest.share_target?.method).toBe('POST');
    expect(manifest.share_target?.enctype).toBe('multipart/form-data');

    expect(swRaw).toContain('/share-receipt');
    expect(swRaw).toContain('famicash-shared-receipt-v1');
    expect(scanReceiptPhp).toContain('%PDF-');
    expect(scanReceiptPhp).toContain('application/pdf');
    expect(scanReceiptPhp).toContain('userHasActiveProAccess');
    expect(scanReceiptPhp).toContain('x-goog-api-key');
  });
});
