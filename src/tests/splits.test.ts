import { describe, expect, it } from 'vitest';
import { calculateMonthlySummary } from '../lib/finance';
import { calculateGroupSplitSummary, computeExpenseSplits } from '../lib/splits';

describe('Group Splits & Debt Simplification engine', () => {
  it('divides R$ 100,00 equally among 3 people preserving exact cents sum', () => {
    const shares = computeExpenseSplits({
      totalAmount: 100,
      mode: 'equal',
      participants: [{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }],
    });
    expect(shares.map((s) => s.shareAmount)).toEqual([33.34, 33.33, 33.33]);
    const total = shares.reduce((sum, s) => sum + s.shareAmount, 0);
    expect(Math.round(total * 100)).toBe(10000);
  });

  it('supports shares/weights (e.g. 2 cotas vs 1 cota) and proportional percentages', () => {
    const weighted = computeExpenseSplits({
      totalAmount: 150,
      mode: 'shares',
      participants: [
        { userId: 'u1', weight: 2 },
        { userId: 'u2', weight: 1 },
      ],
    });
    expect(weighted.find((s) => s.userId === 'u1')?.shareAmount).toBe(100);
    expect(weighted.find((s) => s.userId === 'u2')?.shareAmount).toBe(50);

    const pct = computeExpenseSplits({
      totalAmount: 200,
      mode: 'percent',
      participants: [
        { userId: 'u1', percent: 60 },
        { userId: 'u2', percent: 40 },
      ],
    });
    expect(pct.find((s) => s.userId === 'u1')?.shareAmount).toBe(120);
    expect(pct.find((s) => s.userId === 'u2')?.shareAmount).toBe(80);
  });

  it('computes minimum transfer simplification and neutralizes paid settlements', () => {
    const members = [
      { userId: 'lucas', fullName: 'Lucas', pixKeyType: 'phone' as const, pixKey: '+5531995574906' },
      { userId: 'maria', fullName: 'Maria', pixKeyType: 'email' as const, pixKey: 'maria@demo.com' },
      { userId: 'pedro', fullName: 'Pedro' },
    ];
    const transactions = [
      {
        id: 't1',
        type: 'expense' as const,
        amount: 300,
        user_id: 'lucas',
        paid_by_user_id: 'lucas',
        split_mode: 'equal' as const,
      },
      {
        id: 't2',
        type: 'expense' as const,
        amount: 60,
        user_id: 'maria',
        paid_by_user_id: 'maria',
        split_mode: 'equal' as const,
      },
    ];
    const splits = [
      { transaction_id: 't1', user_id: 'lucas', share_amount: 100 },
      { transaction_id: 't1', user_id: 'maria', share_amount: 100 },
      { transaction_id: 't1', user_id: 'pedro', share_amount: 100 },
      { transaction_id: 't2', user_id: 'lucas', share_amount: 20 },
      { transaction_id: 't2', user_id: 'maria', share_amount: 20 },
      { transaction_id: 't2', user_id: 'pedro', share_amount: 20 },
    ];

    const summaryBefore = calculateGroupSplitSummary({
      members,
      transactions,
      splits,
      settlements: [],
    });

    // Lucas pagou 300, deve 120 => +180
    // Maria pagou 60, deve 120 => -60
    // Pedro pagou 0, deve 120 => -120
    expect(summaryBefore.memberBalances.find((m) => m.userId === 'lucas')?.netBalance).toBe(180);
    expect(summaryBefore.suggestedTransfers).toHaveLength(2);
    expect(summaryBefore.suggestedTransfers[0]).toMatchObject({
      fromUserId: 'pedro',
      toUserId: 'lucas',
      amount: 120,
    });
    expect(summaryBefore.suggestedTransfers[1]).toMatchObject({
      fromUserId: 'maria',
      toUserId: 'lucas',
      amount: 60,
    });

    const summaryAfter = calculateGroupSplitSummary({
      members,
      transactions,
      splits,
      settlements: [
        { from_user_id: 'pedro', to_user_id: 'lucas', amount: 120, status: 'paid' },
        { from_user_id: 'maria', to_user_id: 'lucas', amount: 60, status: 'paid' },
      ],
    });
    expect(summaryAfter.isAllSettled).toBe(true);
    expect(summaryAfter.suggestedTransfers).toHaveLength(0);
  });

  it('excludes Pix settlements (is_settlement=true) from Financial Thermometer monthly totals', () => {
    const monthly = calculateMonthlySummary(
      [
        { type: 'income', amount: 1000 },
        { type: 'expense', amount: 300, is_settlement: false },
        { type: 'expense', amount: 180, is_settlement: true },
      ],
      1000
    );
    expect(monthly.totalExpense).toBe(300);
    expect(monthly.usagePercent).toBe(30);
  });
});
