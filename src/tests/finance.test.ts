import { beforeEach, describe, expect, it } from 'vitest';
import {
  calculateGoalProgress,
  calculateMonthlySummary,
  filterTransactionsByMonth,
  isOpeningBalanceTransaction,
} from '../lib/finance';
import {
  formatCurrency,
  formatDateBR,
  formatDisplayCurrency,
  getCurrentMonthPeriod,
  HIDDEN_CURRENCY_MASK,
  parseCurrencyInput,
  shiftMonthPeriod,
} from '../lib/format';
import { DEMO_USERS, demoService, resetDemoData } from '../services/demoService';
import { normalizeReceiptResult } from '../services/receiptScanner';
import type { Category, Transaction } from '../types/database';

describe('Formatação PT-BR e Parse de Moeda/Data', () => {
  it('formata valores em Real (BRL) corretamente', () => {
    const formatted = formatCurrency(1234.56).replace(/\u00a0/g, ' ');
    expect(formatted).toBe('R$ 1.234,56');
    expect(formatDisplayCurrency(1234.56, false).replace(/\u00a0/g, ' ')).toBe('R$ 1.234,56');
    expect(formatDisplayCurrency(1234.56, true)).toBe(HIDDEN_CURRENCY_MASK);
  });

  it('converte entradas numéricas brasileiras e decimais', () => {
    expect(parseCurrencyInput('1.250,50')).toBe(1250.5);
    expect(parseCurrencyInput('240,00')).toBe(240);
    expect(parseCurrencyInput('99.95')).toBe(99.95);
    expect(parseCurrencyInput('')).toBe(0);
  });

  it('formata datas YYYY-MM-DD para DD/MM/AAAA sem deslocamento de fuso UTC-3', () => {
    expect(formatDateBR('2026-12-01')).toBe('01/12/2026');
    expect(formatDateBR('2026-01-31')).toBe('31/01/2026');
    expect(formatDateBR('2026-12-02T05:30:00-03:00')).toBe('02/12/2026');
  });
});

describe('Cálculos do Termômetro Financeiro e Semáforo', () => {
  const makeTx = (type: 'income' | 'expense', amount: number, date = '2026-12-10'): Transaction => ({
    id: Math.random().toString(),
    user_id: 'u1',
    group_id: null,
    category_id: null,
    type,
    amount,
    description: 'Teste',
    transaction_date: date,
    created_at: date,
  });

  it('classifica como Saudável quando gasto <= 75% do orçamento', () => {
    const summary = calculateMonthlySummary(
      [makeTx('income', 5000), makeTx('expense', 3000)],
      4000
    );
    expect(summary.totalIncome).toBe(5000);
    expect(summary.totalExpense).toBe(3000);
    expect(summary.balance).toBe(2000);
    expect(summary.usagePercent).toBe(75);
    expect(summary.trafficLight).toBe('healthy');
    expect(summary.trafficLightLabel).toBe('Saudável');
  });

  it('classifica como Atenção quando gasto > 75% e < 100%', () => {
    const summary = calculateMonthlySummary(
      [makeTx('income', 5000), makeTx('expense', 3200)],
      4000
    );
    expect(summary.usagePercent).toBe(80);
    expect(summary.trafficLight).toBe('warning');
    expect(summary.trafficLightLabel).toBe('Atenção (>75%)');
  });

  it('classifica como Crítico quando gasto >= 100%', () => {
    const summary = calculateMonthlySummary(
      [makeTx('income', 3000), makeTx('expense', 3200)],
      0
    );
    expect(summary.trafficLight).toBe('critical');
    expect(summary.trafficLightLabel).toBe('Crítico');
  });

  it('filtra transações por mês usando prefixo YYYY-MM', () => {
    const list = [
      makeTx('expense', 100, '2026-12-01'),
      makeTx('expense', 200, '2026-11-30'),
      makeTx('income', 300, '2026-12-31'),
    ];
    const dec = filterTransactionsByMonth(list, 2026, 12);
    expect(dec).toHaveLength(2);
  });

  it('calcula progresso de metas corretamente', () => {
    const p1 = calculateGoalProgress({ current_amount: 4000, target_amount: 8000 });
    expect(p1.percent).toBe(50);
    expect(p1.remaining).toBe(4000);
    expect(p1.isCompleted).toBe(false);

    const p2 = calculateGoalProgress({ current_amount: 9000, target_amount: 8000 });
    expect(p2.clampedPercent).toBe(100);
    expect(p2.remaining).toBe(0);
    expect(p2.isCompleted).toBe(true);
  });

  it('transporta saldo positivo e negativo do mês anterior sem distorcer Entradas/Saídas do mês', () => {
    const summaryPositive = calculateMonthlySummary(
      [makeTx('income', 2000), makeTx('expense', 1500)],
      4000,
      1000
    );
    expect(summaryPositive.previousBalance).toBe(1000);
    expect(summaryPositive.totalIncome).toBe(2000);
    expect(summaryPositive.totalExpense).toBe(1500);
    expect(summaryPositive.monthlyBalance).toBe(500);
    expect(summaryPositive.balance).toBe(1500);
    expect(summaryPositive.usagePercent).toBe(37.5);
    expect(summaryPositive.trafficLight).toBe('healthy');

    // Déficit herdado mantém saldo negativo e alerta "Saldo Negativo" mesmo com gastos controlados no mês
    const summaryNegative = calculateMonthlySummary(
      [makeTx('income', 1000), makeTx('expense', 500)],
      4000,
      -800
    );
    expect(summaryNegative.previousBalance).toBe(-800);
    expect(summaryNegative.totalIncome).toBe(1000);
    expect(summaryNegative.totalExpense).toBe(500);
    expect(summaryNegative.monthlyBalance).toBe(500);
    expect(summaryNegative.balance).toBe(-300);
    expect(summaryNegative.trafficLight).toBe('warning');
    expect(summaryNegative.trafficLightLabel).toBe('Saldo Negativo');

    // Quando o superávit do mês quita o déficit anterior, volta para Saudável
    const summaryRecovered = calculateMonthlySummary(
      [makeTx('income', 1500), makeTx('expense', 500)],
      4000,
      -800
    );
    expect(summaryRecovered.balance).toBe(200);
    expect(summaryRecovered.trafficLight).toBe('healthy');
  });

  it('isola ajustes de Saldo Inicial no previousBalance sem inflar Entradas ou Saídas', () => {
    const openingPos: Transaction = {
      ...makeTx('income', 1200),
      external_id: 'opening_saldo_inicial_nubank',
      description: 'Saldo Inicial (Nubank)',
    };
    const openingNeg: Transaction = {
      ...makeTx('expense', 450),
      external_id: 'opening_saldo_inicial_inter',
      description: 'Saldo Inicial (Inter)',
    };
    expect(isOpeningBalanceTransaction(openingPos)).toBe(true);
    expect(isOpeningBalanceTransaction(makeTx('income', 500))).toBe(false);

    const summary = calculateMonthlySummary(
      [openingPos, openingNeg, makeTx('income', 3000), makeTx('expense', 2000)],
      0,
      100
    );
    expect(summary.previousBalance).toBe(850); // 100 + 1200 - 450
    expect(summary.totalIncome).toBe(3000);
    expect(summary.totalExpense).toBe(2000);
    expect(summary.monthlyBalance).toBe(1000);
    expect(summary.balance).toBe(1850);
  });

  it('carrega saldo anterior positivo e negativo corretamente entre meses no demoService', async () => {
    resetDemoData();
    const cur = getCurrentMonthPeriod();
    const next = shiftMonthPeriod(cur, 1);
    const nextStart = `${next.year}-${String(next.month).padStart(2, '0')}-01`;

    const curTxs = await demoService.getTransactions(DEMO_USERS.lucas, null, cur);
    const curSummary = calculateMonthlySummary(curTxs, 0, 0);
    const carriedPositive = await demoService.getBalanceBeforeDate(DEMO_USERS.lucas, null, nextStart);
    expect(carriedPositive).toBe(curSummary.balance);

    await demoService.createTransaction(DEMO_USERS.lucas, {
      group_id: null,
      category_id: null,
      type: 'expense',
      amount: curSummary.balance + 350,
      description: 'Despesa alta teste déficit',
      transaction_date: `${cur.year}-${String(cur.month).padStart(2, '0')}-15`,
    });

    const carriedNegative = await demoService.getBalanceBeforeDate(DEMO_USERS.lucas, null, nextStart);
    expect(carriedNegative).toBe(-350);
  });
});

describe('Isolamento Multi-usuário e Permissões no Modo Demo', () => {
  beforeEach(() => {
    resetDemoData();
  });

  it('mantém transações individuais estritamente privadas por usuário', async () => {
    const period = getCurrentMonthPeriod();
    const lucasPersonal = await demoService.getTransactions(DEMO_USERS.lucas, null, period);
    const mariaPersonal = await demoService.getTransactions(DEMO_USERS.maria, null, period);

    expect(lucasPersonal.every((t) => t.user_id === DEMO_USERS.lucas && t.group_id === null)).toBe(true);
    expect(mariaPersonal.every((t) => t.user_id === DEMO_USERS.maria && t.group_id === null)).toBe(true);
    expect(lucasPersonal.some((t) => t.description.includes('arquitetura'))).toBe(false);
    expect(mariaPersonal.some((t) => t.description.includes('design UI'))).toBe(false);
  });

  it('oculta lançamentos de outros familiares quando can_view_group_balance é false', async () => {
    const period = getCurrentMonthPeriod();
    const groups = await demoService.getUserGroups(DEMO_USERS.pedro);
    const groupId = groups[0].group.id;

    // Pedro inicia com can_view_group_balance = false
    const pedroGroupTx = await demoService.getTransactions(DEMO_USERS.pedro, groupId, period);
    expect(pedroGroupTx.length).toBeGreaterThan(0);
    expect(pedroGroupTx.every((t) => t.user_id === DEMO_USERS.pedro)).toBe(true);

    // Maria tem can_view_group_balance = true
    const mariaGroupTx = await demoService.getTransactions(DEMO_USERS.maria, groupId, period);
    expect(mariaGroupTx.some((t) => t.user_id === DEMO_USERS.lucas)).toBe(true);
  });

  it('permite entrar no grupo por código e contribuir em metas compartilhadas', async () => {
    const { user } = await demoService.signUp('ana@familia.demo', '123456', 'Ana Silva', '31995574906');
    expect(user).not.toBeNull();

    const joinedGroupId = await demoService.joinGroupByCode(user!.id, 'FAM-8492');
    const goals = await demoService.getGoals(user!.id, joinedGroupId);
    expect(goals.length).toBeGreaterThan(0);

    const targetGoal = goals[0];
    const before = targetGoal.current_amount;
    await demoService.contributeToGoal(user!.id, targetGoal.id, 250);

    const updatedGoals = await demoService.getGoals(user!.id, joinedGroupId);
    const updated = updatedGoals.find((g) => g.id === targetGoal.id)!;
    expect(updated.current_amount).toBe(before + 250);
  });
});

describe('Normalização da Leitura de Notinhas (Agente IA)', () => {
  const sampleCategories: Category[] = [
    { id: 'cat-market', group_id: null, user_id: null, name: 'Supermercado', type: 'expense', icon: 'shopping-cart' },
    { id: 'cat-food', group_id: null, user_id: null, name: 'Alimentação', type: 'expense', icon: 'utensils' },
    { id: 'cat-salary', group_id: null, user_id: null, name: 'Salário', type: 'income', icon: 'briefcase' },
  ];

  it('normaliza corretamente retorno válido de despesa', () => {
    const res = normalizeReceiptResult(
      {
        is_receipt: true,
        description: 'Supermercado Assaí',
        amount: 243.678,
        transaction_date: '2026-12-03',
        type: 'expense',
        category_id: 'cat-market',
        confidence: 'high',
        items_summary: 'Compras gerais no débito',
        warning: '',
      },
      sampleCategories,
      '2026-12-01'
    );

    expect(res.is_receipt).toBe(true);
    expect(res.amount).toBe(243.68);
    expect(res.transaction_date).toBe('2026-12-03');
    expect(res.category_id).toBe('cat-market');
    expect(res.confidence).toBe('high');
  });

  it('aplica fallback de data, categoria e valor positivo quando IA retorna campos inválidos', () => {
    const res = normalizeReceiptResult(
      {
        is_receipt: true,
        description: '',
        amount: -10,
        transaction_date: '03/12/2026',
        type: 'expense',
        category_id: 'cat-salary', // tipo errado para expense
        confidence: 'medium',
      },
      sampleCategories,
      '2026-12-03'
    );

    expect(res.amount).toBe(0);
    expect(res.transaction_date).toBe('2026-12-03');
    expect(res.category_id).toBe('cat-market');
    expect(res.description).toBe('Despesa da notinha');
  });

  it('preserva sinalização quando a foto não é um cupom fiscal', () => {
    const res = normalizeReceiptResult(
      {
        is_receipt: false,
        description: '',
        amount: 0,
        confidence: 'low',
        warning: 'Foto fora de foco',
      },
      sampleCategories,
      '2026-12-03'
    );

    expect(res.is_receipt).toBe(false);
    expect(res.confidence).toBe('low');
    expect(res.warning).toBe('Foto fora de foco');
  });
});
