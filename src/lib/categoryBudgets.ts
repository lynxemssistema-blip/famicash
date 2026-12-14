import type {
  BudgetBucket,
  Category,
  CategoryBudget,
  TransactionWithRelations,
} from '../types/database';
import { isOpeningBalanceTransaction } from './finance';

export type CategoryBudgetStatus = 'none' | 'safe' | 'warning' | 'danger';

export interface CategoryBudgetProgress {
  category: Category;
  budgetId: string | null;
  bucket: BudgetBucket;
  monthlyLimit: number;
  spent: number;
  remaining: number;
  percent: number;
  status: CategoryBudgetStatus;
}

export interface Rule503020BucketSummary {
  bucket: BudgetBucket;
  label: string;
  targetPercent: number;
  spent: number;
  actualPercent: number;
  diffPercent: number;
}

export interface CategoryBudgetSummary {
  categories: CategoryBudgetProgress[];
  totalSpent: number;
  totalConfiguredLimit: number;
  referenceBase: number;
  overBudgetCount: number;
  warningCount: number;
  rule503020: Rule503020BucketSummary[];
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function inferDefaultBudgetBucket(categoryName: string): BudgetBucket {
  const n = normalizeText(categoryName);

  if (
    n.includes('invest') ||
    n.includes('poupanc') ||
    n.includes('reserva') ||
    n.includes('patrimon') ||
    n.includes('aposentad') ||
    n.includes('tesouro') ||
    n.includes('cdb')
  ) {
    return 'investment';
  }

  if (
    n.includes('lazer') ||
    n.includes('delivery') ||
    n.includes('restaur') ||
    n.includes('viagem') ||
    n.includes('compra') ||
    n.includes('assinat') ||
    n.includes('stream') ||
    n.includes('entreten') ||
    n.includes('bar') ||
    n.includes('fest') ||
    n.includes('presente') ||
    n.includes('vestuar') ||
    n.includes('beleza')
  ) {
    return 'want';
  }

  return 'essential';
}

export function computeCategoryBudgetSummary(params: {
  transactions: TransactionWithRelations[];
  categories: Category[];
  budgets: CategoryBudget[];
  monthlyIncomeReference?: number;
}): CategoryBudgetSummary {
  const { transactions, categories, budgets, monthlyIncomeReference = 0 } = params;

  const budgetByCategoryId = new Map<string, CategoryBudget>();
  for (const b of budgets) {
    budgetByCategoryId.set(b.category_id, b);
  }

  const spentByCategory = new Map<string, number>();
  let totalSpent = 0;

  for (const tx of transactions) {
    if (tx.is_settlement) continue;
    if (isOpeningBalanceTransaction(tx)) continue;
    if (tx.type !== 'expense') continue;
    totalSpent = Math.round((totalSpent + tx.amount) * 100) / 100;
    if (!tx.category_id) continue;
    const prev = spentByCategory.get(tx.category_id) ?? 0;
    spentByCategory.set(tx.category_id, Math.round((prev + tx.amount) * 100) / 100);
  }

  const expenseCategories = categories.filter((c) => c.type === 'expense');
  const progressList: CategoryBudgetProgress[] = [];

  const bucketTotals: Record<BudgetBucket, number> = {
    essential: 0,
    want: 0,
    investment: 0,
  };

  let overBudgetCount = 0;
  let warningCount = 0;
  let totalConfiguredLimit = 0;

  for (const cat of expenseCategories) {
    const budget = budgetByCategoryId.get(cat.id);
    const bucket: BudgetBucket = budget?.bucket ?? inferDefaultBudgetBucket(cat.name);
    const monthlyLimit = Math.max(0, Number(budget?.monthly_limit ?? 0));
    const spent = spentByCategory.get(cat.id) ?? 0;

    bucketTotals[bucket] = Math.round((bucketTotals[bucket] + spent) * 100) / 100;

    let status: CategoryBudgetStatus = 'none';
    let percent = 0;
    const remaining = monthlyLimit > 0 ? Math.round((monthlyLimit - spent) * 100) / 100 : 0;

    if (monthlyLimit > 0) {
      totalConfiguredLimit = Math.round((totalConfiguredLimit + monthlyLimit) * 100) / 100;
      percent = Math.round((spent / monthlyLimit) * 1000) / 10;
      if (percent >= 100) {
        status = 'danger';
        overBudgetCount += 1;
      } else if (percent >= 75) {
        status = 'warning';
        warningCount += 1;
      } else {
        status = 'safe';
      }
    }

    progressList.push({
      category: cat,
      budgetId: budget?.id ?? null,
      bucket,
      monthlyLimit,
      spent,
      remaining,
      percent,
      status,
    });
  }

  // Sort: over-budget first, then warning, then configured budgets, then highest spend
  const rank = (s: CategoryBudgetStatus): number =>
    s === 'danger' ? 0 : s === 'warning' ? 1 : s === 'safe' ? 2 : 3;

  progressList.sort((a, b) => {
    const diffRank = rank(a.status) - rank(b.status);
    if (diffRank !== 0) return diffRank;
    if (b.spent !== a.spent) return b.spent - a.spent;
    return b.monthlyLimit - a.monthlyLimit;
  });

  const referenceBase =
    monthlyIncomeReference > 0
      ? monthlyIncomeReference
      : Math.max(totalSpent, bucketTotals.essential + bucketTotals.want + bucketTotals.investment);

  const calcPct = (val: number) =>
    referenceBase > 0 ? Math.round((val / referenceBase) * 1000) / 10 : 0;

  const essentialPct = calcPct(bucketTotals.essential);
  const wantPct = calcPct(bucketTotals.want);
  const investPct = calcPct(bucketTotals.investment);

  const rule503020: Rule503020BucketSummary[] = [
    {
      bucket: 'essential',
      label: 'Essenciais',
      targetPercent: 50,
      spent: bucketTotals.essential,
      actualPercent: essentialPct,
      diffPercent: Math.round((essentialPct - 50) * 10) / 10,
    },
    {
      bucket: 'want',
      label: 'Desejos',
      targetPercent: 30,
      spent: bucketTotals.want,
      actualPercent: wantPct,
      diffPercent: Math.round((wantPct - 30) * 10) / 10,
    },
    {
      bucket: 'investment',
      label: 'Investimentos',
      targetPercent: 20,
      spent: bucketTotals.investment,
      actualPercent: investPct,
      diffPercent: Math.round((investPct - 20) * 10) / 10,
    },
  ];

  return {
    categories: progressList,
    totalSpent,
    totalConfiguredLimit,
    referenceBase,
    overBudgetCount,
    warningCount,
    rule503020,
  };
}
