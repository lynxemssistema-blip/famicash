import { describe, expect, it } from 'vitest';
import { computeCategoryBudgetSummary, inferDefaultBudgetBucket } from '../lib/categoryBudgets';
import type { Category, CategoryBudget, TransactionWithRelations } from '../types/database';

describe('Category budgets and 50-30-20 rule', () => {
  const categories: Category[] = [
    { id: 'c-food', group_id: null, user_id: null, name: 'Supermercado', type: 'expense', icon: 'cart' },
    { id: 'c-leisure', group_id: null, user_id: null, name: 'Lazer & Delivery', type: 'expense', icon: 'film' },
    { id: 'c-invest', group_id: null, user_id: null, name: 'Investimentos', type: 'expense', icon: 'trend' },
    { id: 'c-inc', group_id: null, user_id: null, name: 'Salário', type: 'income', icon: 'wallet' },
  ];

  it('infers sensible 50-30-20 buckets in Brazilian Portuguese', () => {
    expect(inferDefaultBudgetBucket('Supermercado')).toBe('essential');
    expect(inferDefaultBudgetBucket('Moradia e Aluguel')).toBe('essential');
    expect(inferDefaultBudgetBucket('Lazer e Restaurantes')).toBe('want');
    expect(inferDefaultBudgetBucket('Reserva / Investimentos')).toBe('investment');
  });

  it('calculates per-category limits, alerts, 50-30-20 breakdown, and ignores settlements', () => {
    const budgets: CategoryBudget[] = [
      {
        id: 'b1',
        user_id: 'u1',
        group_id: null,
        category_id: 'c-food',
        monthly_limit: 1000,
        bucket: 'essential',
        created_at: '',
        updated_at: '',
      },
      {
        id: 'b2',
        user_id: 'u1',
        group_id: null,
        category_id: 'c-leisure',
        monthly_limit: 500,
        bucket: 'want',
        created_at: '',
        updated_at: '',
      },
    ];

    const transactions: TransactionWithRelations[] = [
      {
        id: 't1',
        user_id: 'u1',
        group_id: null,
        category_id: 'c-food',
        type: 'expense',
        amount: 800,
        description: 'Compras mês',
        transaction_date: '2026-06-04',
        created_at: '',
      },
      {
        id: 't2',
        user_id: 'u1',
        group_id: null,
        category_id: 'c-leisure',
        type: 'expense',
        amount: 600,
        description: 'Restaurante',
        transaction_date: '2026-06-05',
        created_at: '',
      },
      {
        id: 't3',
        user_id: 'u1',
        group_id: null,
        category_id: 'c-invest',
        type: 'expense',
        amount: 600,
        description: 'Aporte CDB',
        transaction_date: '2026-06-06',
        created_at: '',
      },
      {
        id: 't-settlement',
        user_id: 'u1',
        group_id: null,
        category_id: 'c-leisure',
        type: 'expense',
        amount: 999,
        description: 'Acerto Pix rateio',
        transaction_date: '2026-06-06',
        is_settlement: true,
        created_at: '',
      },
    ];

    const summary = computeCategoryBudgetSummary({
      transactions,
      categories,
      budgets,
      monthlyIncomeReference: 4000,
    });

    expect(summary.totalSpent).toBe(2000);
    expect(summary.overBudgetCount).toBe(1);
    expect(summary.warningCount).toBe(1);

    const food = summary.categories.find((c) => c.category.id === 'c-food')!;
    expect(food.status).toBe('warning');
    expect(food.percent).toBe(80);
    expect(food.remaining).toBe(200);

    const leisure = summary.categories.find((c) => c.category.id === 'c-leisure')!;
    expect(leisure.status).toBe('danger');
    expect(leisure.spent).toBe(600);
    expect(leisure.remaining).toBe(-100);

    const essential = summary.rule503020.find((r) => r.bucket === 'essential')!;
    expect(essential.actualPercent).toBe(20);
    const want = summary.rule503020.find((r) => r.bucket === 'want')!;
    expect(want.actualPercent).toBe(15);
    const inv = summary.rule503020.find((r) => r.bucket === 'investment')!;
    expect(inv.actualPercent).toBe(15);
  });
});
