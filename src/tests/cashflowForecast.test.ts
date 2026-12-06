import { describe, expect, it } from 'vitest';
import { computeCashflowForecast, detectRecurringSubscriptions } from '../lib/cashflowForecast';
import type { BankAccount, ScheduledItem, TransactionWithRelations } from '../types/database';

describe('90-day cashflow forecast and subscription detector', () => {
  it('projects 30/60/90d balances combining recurring schedules, salary, and card invoice due dates', () => {
    const card: BankAccount = {
      id: 'card-1',
      user_id: 'u1',
      group_id: null,
      bank_name: 'Itaú',
      account_type: 'credit_card',
      account_number: '9999',
      branch: '',
      nickname: 'ItauCard',
      current_balance: 0,
      credit_limit: 4000,
      closing_day: 10,
      due_day: 17,
      created_at: '',
    };

    const scheduledItems: ScheduledItem[] = [
      {
        id: 's1',
        user_id: 'u1',
        group_id: null,
        bank_account_id: null,
        category_id: null,
        kind: 'recurring',
        type: 'income',
        title: 'Salário',
        amount: 3000,
        total_installments: null,
        paid_installments: 0,
        due_day: 5,
        next_due_date: '2026-07-05',
        last_paid_date: null,
        status: 'active',
        notes: '',
        created_at: '',
      },
      {
        id: 's2',
        user_id: 'u1',
        group_id: null,
        bank_account_id: null,
        category_id: null,
        kind: 'recurring',
        type: 'expense',
        title: 'Aluguel',
        amount: 2200,
        total_installments: null,
        paid_installments: 0,
        due_day: 10,
        next_due_date: '2026-06-10',
        last_paid_date: null,
        status: 'active',
        notes: '',
        created_at: '',
      },
    ];

    const futureTransactions: TransactionWithRelations[] = [
      {
        id: 'tx-card-1',
        user_id: 'u1',
        group_id: null,
        category_id: null,
        type: 'expense',
        amount: 400,
        description: 'Geladeira (1/2)',
        transaction_date: '2026-06-08', // closes Jun 10, due Jun 17
        bank_account_id: 'card-1',
        created_at: '',
      },
    ];

    const forecast = computeCashflowForecast({
      startingBalance: 1000,
      scheduledItems,
      futureTransactions,
      bankAccounts: [card],
      todayIso: '2026-06-06',
    });

    // Jun 10 (-2200 -> -1200) [FIRST NEGATIVE!], Jun 17 (-400 -> -1600), Jul 05 (+3000 -> +1400)
    // Wait: within 30 days (ends Jul 06): also check Jul 10 (-2200), Aug 05 (+3000), Aug 10 (-2200), Sep 05 (+3000)
    expect(forecast.firstNegativeDate).toBe('2026-06-10');
    expect(forecast.lowestPoint.balance).toBe(-1600);
    expect(forecast.projected30).toBe(1400); // 1000 - 2200 - 400 + 3000
    expect(forecast.projected60).toBe(2200); // + 3000 - 2200
    expect(forecast.projected90).toBe(0); // + 0? Let's trace: Jul 10 (-2200 -> -800), Aug 05 (+3000 -> 2200) -> 60d is Aug 05 (2200); Aug 10 (-2200 -> 0) -> Sep 05 ends Sep 04 (+0) = 0!
  });

  it('detects subscriptions from brands and repeated monthly charges and flags already tracked ones', () => {
    const scheduledItems: ScheduledItem[] = [
      {
        id: 's1',
        user_id: 'u1',
        group_id: null,
        bank_account_id: null,
        category_id: null,
        kind: 'recurring',
        type: 'expense',
        title: 'Spotify Duo',
        amount: 27.9,
        total_installments: null,
        paid_installments: 0,
        due_day: 12,
        next_due_date: '2026-07-12',
        last_paid_date: null,
        status: 'active',
        notes: '',
        created_at: '',
      },
    ];

    const txs: TransactionWithRelations[] = [
      {
        id: '1',
        user_id: 'u1',
        group_id: null,
        category_id: 'c1',
        type: 'expense',
        amount: 55.9,
        description: 'NETFLIX.COM',
        transaction_date: '2026-05-03',
        created_at: '',
      },
      {
        id: '2',
        user_id: 'u1',
        group_id: null,
        category_id: 'c1',
        type: 'expense',
        amount: 27.9,
        description: 'Spotify Brasil',
        transaction_date: '2026-05-12',
        created_at: '',
      },
      {
        id: '3',
        user_id: 'u1',
        group_id: null,
        category_id: 'c2',
        type: 'expense',
        amount: 120,
        description: 'Academia Bairro Fit',
        transaction_date: '2026-04-15',
        created_at: '',
      },
      {
        id: '4',
        user_id: 'u1',
        group_id: null,
        category_id: 'c2',
        type: 'expense',
        amount: 120,
        description: 'Academia Bairro Fit',
        transaction_date: '2026-05-15',
        created_at: '',
      },
    ];

    const detected = detectRecurringSubscriptions(txs, scheduledItems);
    expect(detected.some((d) => d.name === 'Netflix' && !d.alreadyTracked && d.annualCost === 670.8)).toBe(true);
    expect(detected.some((d) => d.name === 'Spotify' && d.alreadyTracked)).toBe(true);
    expect(detected.some((d) => d.name === 'Academia Bairro Fit' && !d.alreadyTracked)).toBe(true);
  });
});
