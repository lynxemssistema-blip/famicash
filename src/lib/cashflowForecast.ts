import type {
  BankAccount,
  ScheduledItem,
  TransactionType,
  TransactionWithRelations,
} from '../types/database';
import {
  addDaysIso,
  clampDateIso,
  diffDaysIso,
  getInvoiceCycleForDate,
  shiftYearMonth,
} from './creditCard';

export interface CashflowEvent {
  dateIso: string;
  title: string;
  type: TransactionType;
  amount: number;
  source: 'scheduled' | 'card_invoice' | 'future_tx';
}

export interface CashflowPoint {
  dayOffset: number;
  dateIso: string;
  balance: number;
}

export interface CashflowForecastResult {
  startingBalance: number;
  balanceSourceLabel: string;
  projected30: number;
  projected60: number;
  projected90: number;
  lowestPoint: CashflowPoint;
  firstNegativeDate: string | null;
  totalUpcomingInflow90: number;
  totalUpcomingOutflow90: number;
  timelinePoints: CashflowPoint[];
  upcomingEvents: CashflowEvent[];
}

export interface DetectedSubscription {
  key: string;
  name: string;
  averageAmount: number;
  monthlyCost: number;
  annualCost: number;
  monthsObserved: number;
  lastDateIso: string;
  categoryId: string | null;
  matchedBrand: boolean;
  alreadyTracked: boolean;
}

const KNOWN_SUBSCRIPTION_KEYWORDS: Array<{ keyword: string; label: string }> = [
  { keyword: 'netflix', label: 'Netflix' },
  { keyword: 'spotify', label: 'Spotify' },
  { keyword: 'amazon prime', label: 'Amazon Prime' },
  { keyword: 'prime video', label: 'Prime Video' },
  { keyword: 'disney', label: 'Disney+' },
  { keyword: 'hbo', label: 'Max / HBO' },
  { keyword: 'max.com', label: 'Max' },
  { keyword: 'globoplay', label: 'Globoplay' },
  { keyword: 'youtube', label: 'YouTube Premium' },
  { keyword: 'icloud', label: 'iCloud+' },
  { keyword: 'apple.com/bill', label: 'Apple Services' },
  { keyword: 'google one', label: 'Google One' },
  { keyword: 'chatgpt', label: 'ChatGPT Plus' },
  { keyword: 'openai', label: 'OpenAI' },
  { keyword: 'canva', label: 'Canva Pro' },
  { keyword: 'adobe', label: 'Adobe Creative' },
  { keyword: 'smart fit', label: 'Smart Fit' },
  { keyword: 'totalpass', label: 'TotalPass' },
  { keyword: 'wellhub', label: 'Wellhub / Gympass' },
  { keyword: 'gympass', label: 'Gympass' },
  { keyword: 'ifood club', label: 'iFood Club' },
  { keyword: 'meli+', label: 'Meli+' },
  { keyword: 'uber one', label: 'Uber One' },
  { keyword: 'sem parar', label: 'Sem Parar' },
  { keyword: 'veloe', label: 'Veloe' },
  { keyword: 'vivo', label: 'Vivo Plano' },
  { keyword: 'claro', label: 'Claro Plano' },
  { keyword: 'tim', label: 'TIM Plano' },
  { keyword: 'xbox', label: 'Xbox Game Pass' },
  { keyword: 'playstation', label: 'PlayStation Plus' },
];

function normalizeMerchantKey(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(\d+\/\d+\)/g, ' ')
    .replace(/\b\d{1,2}\/\d{1,4}\b/g, ' ')
    .replace(/[^a-z0-9\s+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeCashflowForecast(params: {
  startingBalance: number;
  balanceSourceLabel?: string;
  scheduledItems: ScheduledItem[];
  futureTransactions: TransactionWithRelations[];
  bankAccounts?: BankAccount[];
  todayIso: string;
}): CashflowForecastResult {
  const {
    startingBalance,
    balanceSourceLabel = 'Saldo consolidado das contas',
    scheduledItems,
    futureTransactions,
    bankAccounts = [],
    todayIso,
  } = params;

  const end90Iso = addDaysIso(todayIso, 90);
  const events: CashflowEvent[] = [];

  // 1. Expand active scheduled items over the next 90 days
  for (const item of scheduledItems) {
    if (item.status !== 'active' || item.amount <= 0 || !item.next_due_date) continue;

    const remainingLimit =
      item.total_installments !== null && item.total_installments !== undefined
        ? Math.max(0, item.total_installments - (item.paid_installments ?? 0))
        : 12;
    if (remainingLimit === 0) continue;

    const [startY, startM, startD] = item.next_due_date.slice(0, 10).split('-').map(Number);
    const targetDay = item.due_day ?? startD;

    let emitted = 0;
    for (let step = 0; step < 12 && emitted < remainingLimit; step++) {
      const period = shiftYearMonth(startY, startM, step);
      const occIso = clampDateIso(period.year, period.month, step === 0 ? startD : targetDay);
      if (occIso > end90Iso) break;
      if (occIso < todayIso) {
        if (item.total_installments) {
          // Installment overdue/current: skip past window for projection unless due >= today
          continue;
        }
        continue;
      }

      events.push({
        dateIso: occIso,
        title: item.title,
        type: item.type,
        amount: item.amount,
        source: 'scheduled',
      });
      emitted += 1;
    }
  }

  // 2. Credit card invoice cycles + future non-scheduled transactions
  const cardById = new Map<string, BankAccount>();
  for (const acc of bankAccounts) {
    if (acc.account_type === 'credit_card') {
      cardById.set(acc.id, acc);
    }
  }

  // Group card expenses into invoice due dates within (todayIso .. end90Iso]
  const cardInvoiceBuckets = new Map<
    string,
    { dueDateIso: string; cardName: string; netTotal: number }
  >();

  for (const tx of futureTransactions) {
    if (tx.is_settlement || tx.scheduled_item_id || tx.amount <= 0) continue;

    if (tx.bank_account_id && cardById.has(tx.bank_account_id)) {
      const card = cardById.get(tx.bank_account_id)!;
      const cycle = getInvoiceCycleForDate(
        tx.transaction_date,
        card.closing_day,
        card.due_day
      );
      if (cycle.dueDateIso >= todayIso && cycle.dueDateIso <= end90Iso) {
        const key = `${card.id}:${cycle.dueDateIso}`;
        const existing = cardInvoiceBuckets.get(key) ?? {
          dueDateIso: cycle.dueDateIso,
          cardName: card.nickname || card.bank_name,
          netTotal: 0,
        };
        const delta = tx.type === 'expense' ? tx.amount : -tx.amount;
        existing.netTotal = Math.round((existing.netTotal + delta) * 100) / 100;
        cardInvoiceBuckets.set(key, existing);
      }
      continue;
    }

    if (tx.transaction_date > todayIso && tx.transaction_date <= end90Iso) {
      events.push({
        dateIso: tx.transaction_date.slice(0, 10),
        title: tx.description,
        type: tx.type,
        amount: tx.amount,
        source: 'future_tx',
      });
    }
  }

  for (const inv of cardInvoiceBuckets.values()) {
    if (inv.netTotal > 0) {
      events.push({
        dateIso: inv.dueDateIso,
        title: `Fatura ${inv.cardName}`,
        type: 'expense',
        amount: inv.netTotal,
        source: 'card_invoice',
      });
    }
  }

  events.sort((a, b) => a.dateIso.localeCompare(b.dateIso));

  const dailyDelta = new Map<number, number>();
  let totalUpcomingInflow90 = 0;
  let totalUpcomingOutflow90 = 0;

  for (const ev of events) {
    const offset = diffDaysIso(todayIso, ev.dateIso);
    if (offset < 0 || offset > 90) continue;
    const signed = ev.type === 'income' ? ev.amount : -ev.amount;
    dailyDelta.set(offset, Math.round(((dailyDelta.get(offset) ?? 0) + signed) * 100) / 100);
    if (ev.type === 'income') {
      totalUpcomingInflow90 = Math.round((totalUpcomingInflow90 + ev.amount) * 100) / 100;
    } else {
      totalUpcomingOutflow90 = Math.round((totalUpcomingOutflow90 + ev.amount) * 100) / 100;
    }
  }

  let runningBalance = Math.round(startingBalance * 100) / 100;
  let projected30 = runningBalance;
  let projected60 = runningBalance;
  let projected90 = runningBalance;
  let lowestPoint: CashflowPoint = { dayOffset: 0, dateIso: todayIso, balance: runningBalance };
  let firstNegativeDate: string | null = runningBalance < 0 ? todayIso : null;
  const timelinePoints: CashflowPoint[] = [];

  for (let day = 0; day <= 90; day++) {
    if (dailyDelta.has(day)) {
      runningBalance = Math.round((runningBalance + dailyDelta.get(day)!) * 100) / 100;
    }
    const dIso = addDaysIso(todayIso, day);
    if (runningBalance < lowestPoint.balance) {
      lowestPoint = { dayOffset: day, dateIso: dIso, balance: runningBalance };
    }
    if (firstNegativeDate === null && runningBalance < 0) {
      firstNegativeDate = dIso;
    }
    if (day === 30) projected30 = runningBalance;
    if (day === 60) projected60 = runningBalance;
    if (day === 90) projected90 = runningBalance;

    if (day === 0 || day % 5 === 0 || day === 90) {
      timelinePoints.push({ dayOffset: day, dateIso: dIso, balance: runningBalance });
    }
  }

  return {
    startingBalance,
    balanceSourceLabel,
    projected30,
    projected60,
    projected90,
    lowestPoint,
    firstNegativeDate,
    totalUpcomingInflow90,
    totalUpcomingOutflow90,
    timelinePoints,
    upcomingEvents: events,
  };
}

export function detectRecurringSubscriptions(
  historicalTransactions: TransactionWithRelations[],
  scheduledItems: ScheduledItem[]
): DetectedSubscription[] {
  const trackedKeys = scheduledItems
    .filter((s) => s.status === 'active')
    .map((s) => normalizeMerchantKey(s.title))
    .filter(Boolean);

  const grouped = new Map<
    string,
    {
      displayName: string;
      matchedBrand: boolean;
      amounts: number[];
      months: Set<string>;
      lastDateIso: string;
      categoryId: string | null;
    }
  >();

  for (const tx of historicalTransactions) {
    if (tx.is_settlement || tx.type !== 'expense' || tx.scheduled_item_id) continue;
    if (tx.installment_total && tx.installment_total > 1) continue;

    const norm = normalizeMerchantKey(tx.description);
    if (norm.length < 3) continue;

    const brandHit = KNOWN_SUBSCRIPTION_KEYWORDS.find((k) => norm.includes(k.keyword));
    const key = brandHit ? brandHit.keyword : norm;
    const displayName = brandHit ? brandHit.label : tx.description.trim();

    const entry = grouped.get(key) ?? {
      displayName,
      matchedBrand: Boolean(brandHit),
      amounts: [],
      months: new Set<string>(),
      lastDateIso: tx.transaction_date,
      categoryId: tx.category_id ?? null,
    };

    entry.amounts.push(tx.amount);
    entry.months.add(tx.transaction_date.slice(0, 7));
    if (tx.transaction_date > entry.lastDateIso) {
      entry.lastDateIso = tx.transaction_date;
      entry.categoryId = tx.category_id ?? entry.categoryId;
    }
    grouped.set(key, entry);
  }

  const results: DetectedSubscription[] = [];
  for (const [key, entry] of grouped.entries()) {
    const minAmt = Math.min(...entry.amounts);
    const maxAmt = Math.max(...entry.amounts);
    const varianceOk = maxAmt > 0 && maxAmt - minAmt <= Math.max(5, maxAmt * 0.15);
    const repeatedMonths = entry.months.size >= 2 && varianceOk;

    if (!entry.matchedBrand && !repeatedMonths) continue;

    const avg =
      Math.round((entry.amounts.reduce((acc, a) => acc + a, 0) / entry.amounts.length) * 100) /
      100;
    const normDisplay = normalizeMerchantKey(entry.displayName);
    const alreadyTracked = trackedKeys.some(
      (tk) => tk.includes(key) || key.includes(tk) || tk.includes(normDisplay)
    );

    results.push({
      key,
      name: entry.displayName,
      averageAmount: avg,
      monthlyCost: avg,
      annualCost: Math.round(avg * 12 * 100) / 100,
      monthsObserved: entry.months.size,
      lastDateIso: entry.lastDateIso,
      categoryId: entry.categoryId,
      matchedBrand: entry.matchedBrand,
      alreadyTracked,
    });
  }

  results.sort((a, b) => {
    if (a.alreadyTracked !== b.alreadyTracked) return a.alreadyTracked ? 1 : -1;
    return b.annualCost - a.annualCost;
  });

  return results;
}
