import type { Goal, Transaction } from '../types/database';

export type TrafficLightStatus = 'healthy' | 'warning' | 'critical';

export interface MonthlySummary {
  totalIncome: number;
  totalExpense: number;
  balance: number;
  referenceBase: number;
  referenceType: 'budget' | 'income' | 'none';
  usagePercent: number;
  clampedPercent: number;
  trafficLight: TrafficLightStatus;
  trafficLightLabel: string;
  trafficLightDescription: string;
}

export interface GoalProgress {
  percent: number;
  clampedPercent: number;
  remaining: number;
  isCompleted: boolean;
}

export function filterTransactionsByMonth<T extends Pick<Transaction, 'transaction_date'>>(
  transactions: T[],
  year: number,
  month: number
): T[] {
  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  return transactions.filter((tx) => tx.transaction_date.startsWith(prefix));
}

export function calculateMonthlySummary(
  transactions: Pick<Transaction, 'type' | 'amount' | 'is_settlement'>[],
  monthlyBudgetLimit = 0
): MonthlySummary {
  let totalIncome = 0;
  let totalExpense = 0;

  for (const tx of transactions) {
    if (tx.is_settlement) continue; // Acertos Pix de rateio não distorcem receitas/despesas do Semáforo
    const amount = Number(tx.amount) || 0;
    if (tx.type === 'income') {
      totalIncome += amount;
    } else {
      totalExpense += amount;
    }
  }

  totalIncome = Math.round(totalIncome * 100) / 100;
  totalExpense = Math.round(totalExpense * 100) / 100;
  const balance = Math.round((totalIncome - totalExpense) * 100) / 100;

  const cleanBudget = Number(monthlyBudgetLimit) > 0 ? Number(monthlyBudgetLimit) : 0;
  const referenceType: MonthlySummary['referenceType'] =
    cleanBudget > 0 ? 'budget' : totalIncome > 0 ? 'income' : 'none';
  const referenceBase =
    referenceType === 'budget' ? cleanBudget : referenceType === 'income' ? totalIncome : 0;

  let usagePercent = 0;
  if (referenceBase > 0) {
    usagePercent = (totalExpense / referenceBase) * 100;
  } else if (totalExpense > 0) {
    usagePercent = 100;
  }

  usagePercent = Math.round(usagePercent * 10) / 10;
  const clampedPercent = Math.min(100, Math.max(0, usagePercent));

  let trafficLight: TrafficLightStatus = 'healthy';
  let trafficLightLabel = 'Saudável';
  let trafficLightDescription = 'Gastos dentro da faixa confortável para o mês.';

  if (usagePercent >= 100) {
    trafficLight = 'critical';
    trafficLightLabel = 'Crítico';
    trafficLightDescription =
      referenceType === 'budget'
        ? 'O limite mensal definido foi atingido ou ultrapassado.'
        : 'As despesas superaram ou igualaram as receitas do mês.';
  } else if (usagePercent > 75) {
    trafficLight = 'warning';
    trafficLightLabel = 'Atenção (>75%)';
    trafficLightDescription = 'Você já consumiu mais de 75% do limite de referência.';
  }

  return {
    totalIncome,
    totalExpense,
    balance,
    referenceBase,
    referenceType,
    usagePercent,
    clampedPercent,
    trafficLight,
    trafficLightLabel,
    trafficLightDescription,
  };
}

export function calculateGoalProgress(
  goal: Pick<Goal, 'current_amount' | 'target_amount'>
): GoalProgress {
  const current = Math.max(0, Number(goal.current_amount) || 0);
  const target = Math.max(0, Number(goal.target_amount) || 0);

  if (target <= 0) {
    return {
      percent: 0,
      clampedPercent: 0,
      remaining: 0,
      isCompleted: false,
    };
  }

  const rawPercent = (current / target) * 100;
  const percent = Math.round(rawPercent * 10) / 10;
  const clampedPercent = Math.min(100, Math.max(0, percent));
  const remaining = Math.max(0, Math.round((target - current) * 100) / 100);
  const isCompleted = current >= target;

  return {
    percent,
    clampedPercent,
    remaining,
    isCompleted,
  };
}
