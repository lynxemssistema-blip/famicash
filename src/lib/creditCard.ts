import type {
  BankAccount,
  TransactionInput,
  TransactionSource,
  TransactionWithRelations,
} from '../types/database';

export interface InvoiceCycleInfo {
  cycleKey: string; // YYYY-MM of closing date
  label: string;
  closingDateIso: string;
  dueDateIso: string;
  startIso: string;
  endIso: string;
}

export interface CardInvoiceCycleBucket extends InvoiceCycleInfo {
  totalExpense: number;
  totalCredit: number;
  netTotal: number;
  transactions: TransactionWithRelations[];
  isCurrent: boolean;
  isPastDueOrClosed: boolean;
}

export interface BestPurchaseDayInfo {
  bestDay: number;
  maxDaysToPay: number;
  isTodayBestWindow: boolean;
  message: string;
}

export interface CardInvoiceSummary {
  card: BankAccount;
  closingDay: number;
  dueDay: number;
  currentCycle: InvoiceCycleInfo;
  cycles: CardInvoiceCycleBucket[];
  committedLimit: number;
  availableLimit: number;
  utilizationPercent: number;
  bestPurchaseDay: BestPurchaseDayInfo;
}

const MONTH_SHORT_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getDaysInMonth(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

export function clampDateIso(year: number, month1to12: number, targetDay: number): string {
  const maxDay = getDaysInMonth(year, month1to12);
  const safeDay = Math.max(1, Math.min(targetDay, maxDay));
  return `${year}-${String(month1to12).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function shiftYearMonth(
  year: number,
  month1to12: number,
  deltaMonths: number
): { year: number; month: number } {
  const totalMonths = year * 12 + (month1to12 - 1) + deltaMonths;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = ((totalMonths % 12) + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}

export function addDaysIso(dateIso: string, deltaDays: number): string {
  const [y, m, d] = dateIso.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.slice(0, 10).split('-').map(Number);
  const [y2, m2, d2] = toIso.slice(0, 10).split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function getInvoiceCycleForDate(
  dateIso: string,
  closingDayRaw: number | null | undefined,
  dueDayRaw: number | null | undefined
): InvoiceCycleInfo {
  const closingDay = Math.max(1, Math.min(31, Math.round(Number(closingDayRaw) || 10)));
  const dueDay = Math.max(1, Math.min(31, Math.round(Number(dueDayRaw) || 17)));

  const [y, m, d] = dateIso.slice(0, 10).split('-').map(Number);
  const rollsToNext = d >= closingDay;
  const closePeriod = shiftYearMonth(y, m, rollsToNext ? 1 : 0);
  const prevClosePeriod = shiftYearMonth(closePeriod.year, closePeriod.month, -1);

  const closingDateIso = clampDateIso(closePeriod.year, closePeriod.month, closingDay);
  const startIso = clampDateIso(prevClosePeriod.year, prevClosePeriod.month, closingDay);
  const endIso = addDaysIso(closingDateIso, -1);

  const dueInNextMonth = dueDay <= closingDay;
  const duePeriod = shiftYearMonth(closePeriod.year, closePeriod.month, dueInNextMonth ? 1 : 0);
  const dueDateIso = clampDateIso(duePeriod.year, duePeriod.month, dueDay);

  const cycleKey = `${duePeriod.year}-${String(duePeriod.month).padStart(2, '0')}`;
  const label = `Fatura ${MONTH_SHORT_PT[duePeriod.month - 1]}/${duePeriod.year}`;

  return {
    cycleKey,
    label,
    closingDateIso,
    dueDateIso,
    startIso,
    endIso,
  };
}

export function getBestPurchaseDayInfo(
  closingDayRaw: number | null | undefined,
  dueDayRaw: number | null | undefined,
  todayIso: string
): BestPurchaseDayInfo {
  const closingDay = Math.max(1, Math.min(31, Math.round(Number(closingDayRaw) || 10)));
  const dueDay = Math.max(1, Math.min(31, Math.round(Number(dueDayRaw) || 17)));
  const [y, m, d] = todayIso.slice(0, 10).split('-').map(Number);
  const effectiveBestDay = Math.min(closingDay, getDaysInMonth(y, m));

  const buyOnBestIso = clampDateIso(y, m, closingDay);
  const cycleOnBest = getInvoiceCycleForDate(buyOnBestIso, closingDay, dueDay);
  const maxDaysToPay = Math.max(1, diffDaysIso(buyOnBestIso, cycleOnBest.dueDateIso));

  const isTodayBestWindow = d >= closingDay && d <= closingDay + 2;
  const message = isTodayBestWindow
    ? `Hoje está na melhor janela (até ${maxDaysToPay} dias para pagar)`
    : `Dia ${effectiveBestDay} dá até ${maxDaysToPay} dias para pagar`;

  return {
    bestDay: effectiveBestDay,
    maxDaysToPay,
    isTodayBestWindow,
    message,
  };
}

export function buildInstallmentTransactions(params: {
  groupId: string | null;
  categoryId: string | null;
  bankAccountId: string | null;
  totalAmount: number;
  installments: number;
  description: string;
  firstDateIso: string;
  paidByUserId?: string | null;
  source?: TransactionSource;
}): TransactionInput[] {
  const count = Math.max(1, Math.min(24, Math.round(params.installments)));
  const totalCents = Math.round(Math.max(0, params.totalAmount) * 100);
  const baseCents = Math.floor(totalCents / count);
  const remainderCents = totalCents - baseCents * count;

  const cleanDesc = params.description.trim() || 'Compra parcelada';
  const [startYear, startMonth, startDay] = params.firstDateIso.slice(0, 10).split('-').map(Number);
  const installmentGroupId = count > 1 ? generateUuid() : null;

  const rows: TransactionInput[] = [];
  for (let i = 0; i < count; i++) {
    const cents = baseCents + (i < remainderCents ? 1 : 0);
    const period = shiftYearMonth(startYear, startMonth, i);
    const dateIso = clampDateIso(period.year, period.month, startDay);
    const desc = count > 1 ? `${cleanDesc} (${i + 1}/${count})` : cleanDesc;

    rows.push({
      group_id: params.groupId,
      category_id: params.categoryId,
      bank_account_id: params.bankAccountId,
      type: 'expense',
      amount: Math.round(cents) / 100,
      description: desc,
      transaction_date: dateIso,
      paid_by_user_id: params.paidByUserId ?? null,
      split_mode: 'none',
      installment_group_id: installmentGroupId,
      installment_index: count > 1 ? i + 1 : null,
      installment_total: count > 1 ? count : null,
      source: params.source ?? 'app',
    });
  }

  return rows;
}

export function computeCardInvoiceSummary(
  card: BankAccount,
  allTransactions: TransactionWithRelations[],
  todayIso: string
): CardInvoiceSummary {
  const closingDay = Math.max(1, Math.min(31, Math.round(Number(card.closing_day) || 10)));
  const dueDay = Math.max(1, Math.min(31, Math.round(Number(card.due_day) || 17)));
  const currentCycle = getInvoiceCycleForDate(todayIso, closingDay, dueDay);

  const buckets = new Map<string, CardInvoiceCycleBucket>();
  const ensureBucket = (cycle: InvoiceCycleInfo): CardInvoiceCycleBucket => {
    const existing = buckets.get(cycle.cycleKey);
    if (existing) return existing;
    const created: CardInvoiceCycleBucket = {
      ...cycle,
      totalExpense: 0,
      totalCredit: 0,
      netTotal: 0,
      transactions: [],
      isCurrent: cycle.cycleKey === currentCycle.cycleKey,
      isPastDueOrClosed: cycle.dueDateIso < todayIso,
    };
    buckets.set(cycle.cycleKey, created);
    return created;
  };

  // Seed -1m, current, +1m, +2m so user can always browse nearby cycles cleanly
  const [ty, tm, td] = todayIso.slice(0, 10).split('-').map(Number);
  for (const offset of [-1, 0, 1, 2]) {
    const targetPeriod = shiftYearMonth(ty, tm, offset);
    const probeIso = clampDateIso(targetPeriod.year, targetPeriod.month, Math.min(td, 28));
    ensureBucket(getInvoiceCycleForDate(probeIso, closingDay, dueDay));
  }

  const cardTxs = allTransactions.filter(
    (tx) => tx.bank_account_id === card.id && !tx.is_settlement
  );

  for (const tx of cardTxs) {
    const cycle = getInvoiceCycleForDate(tx.transaction_date, closingDay, dueDay);
    const bucket = ensureBucket(cycle);
    bucket.transactions.push(tx);
    if (tx.type === 'expense') {
      bucket.totalExpense = Math.round((bucket.totalExpense + tx.amount) * 100) / 100;
    } else {
      bucket.totalCredit = Math.round((bucket.totalCredit + tx.amount) * 100) / 100;
    }
    bucket.netTotal = Math.max(
      0,
      Math.round((bucket.totalExpense - bucket.totalCredit) * 100) / 100
    );
  }

  const cycles = Array.from(buckets.values()).sort((a, b) =>
    a.cycleKey.localeCompare(b.cycleKey)
  );
  for (const b of cycles) {
    b.transactions.sort((a, bTx) => bTx.transaction_date.localeCompare(a.transaction_date));
  }

  // Open/upcoming cycles count toward committed credit limit
  const committedFromCycles = cycles
    .filter((b) => b.dueDateIso >= todayIso)
    .reduce((acc, b) => acc + b.netTotal, 0);
  const committedLimit = Math.round(committedFromCycles * 100) / 100;
  const totalLimit = Math.max(0, Number(card.credit_limit) || 0);
  const availableLimit = Math.max(0, Math.round((totalLimit - committedLimit) * 100) / 100);
  const utilizationPercent =
    totalLimit > 0 ? Math.min(100, Math.round((committedLimit / totalLimit) * 1000) / 10) : 0;

  return {
    card,
    closingDay,
    dueDay,
    currentCycle,
    cycles,
    committedLimit,
    availableLimit,
    utilizationPercent,
    bestPurchaseDay: getBestPurchaseDayInfo(closingDay, dueDay, todayIso),
  };
}
