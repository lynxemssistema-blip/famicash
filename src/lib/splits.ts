import type { PixKeyType } from './pixBrCode';

export type SplitMode = 'none' | 'equal' | 'exact' | 'percent' | 'shares';

export interface SplitParticipantInput {
  userId: string;
  exactAmount?: number;
  percent?: number;
  weight?: number;
}

export interface ComputedSplitShare {
  userId: string;
  shareAmount: number;
  sharePercent?: number;
  shareWeight?: number;
}

export interface SplitMemberProfile {
  userId: string;
  fullName: string;
  avatarUrl?: string | null;
  phone?: string | null;
  pixKeyType?: PixKeyType | null;
  pixKey?: string | null;
  pixCity?: string | null;
}

export interface MemberSplitBalance {
  userId: string;
  fullName: string;
  avatarUrl?: string | null;
  phone?: string | null;
  pixKeyType?: PixKeyType | null;
  pixKey?: string | null;
  pixCity?: string | null;
  totalPaid: number;
  totalShare: number;
  settledOut: number;
  settledIn: number;
  netBalance: number; // > 0 recebe, < 0 deve
}

export interface SuggestedTransfer {
  fromUserId: string;
  fromName: string;
  fromPhone?: string | null;
  toUserId: string;
  toName: string;
  toPhone?: string | null;
  toPixKeyType?: PixKeyType | null;
  toPixKey?: string | null;
  toPixCity?: string | null;
  amount: number;
}

export interface GroupSplitSummary {
  totalSplitExpenses: number;
  splitTransactionCount: number;
  memberBalances: MemberSplitBalance[];
  suggestedTransfers: SuggestedTransfer[];
  isAllSettled: boolean;
}

function toCents(value: number): number {
  return Math.round((Number(value) || 0) * 100);
}

function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

/**
 * Calcula divisão em centavos inteiros garantindo soma exata == totalAmount.
 */
export function computeExpenseSplits(params: {
  totalAmount: number;
  mode: Exclude<SplitMode, 'none'>;
  participants: SplitParticipantInput[];
}): ComputedSplitShare[] {
  const totalCents = toCents(params.totalAmount);
  if (totalCents <= 0) {
    throw new Error('Informe um valor maior que zero para dividir o rateio.');
  }
  const uniqueMap = new Map<string, SplitParticipantInput>();
  for (const p of params.participants) {
    if (p.userId && !uniqueMap.has(p.userId)) {
      uniqueMap.set(p.userId, p);
    }
  }
  const list = Array.from(uniqueMap.values());
  if (list.length === 0) {
    throw new Error('Selecione ao menos 1 integrante para o rateio.');
  }

  if (params.mode === 'equal') {
    const base = Math.floor(totalCents / list.length);
    let remainder = totalCents - base * list.length;
    const pct = Math.round((100 / list.length) * 100) / 100;
    return list.map((p) => {
      const extra = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder -= 1;
      return {
        userId: p.userId,
        shareAmount: fromCents(base + extra),
        sharePercent: pct,
        shareWeight: 1,
      };
    });
  }

  if (params.mode === 'exact') {
    const rawCents = list.map((p) => Math.max(0, toCents(p.exactAmount ?? 0)));
    const sum = rawCents.reduce((a, b) => a + b, 0);
    const diff = totalCents - sum;
    if (Math.abs(diff) > 1) {
      throw new Error(
        `A soma dos valores individuais (R$ ${(sum / 100).toFixed(2).replace('.', ',')}) deve ser igual ao total da despesa.`
      );
    }
    const adjusted = [...rawCents];
    if (diff !== 0 && adjusted.length > 0) {
      adjusted[0] = Math.max(0, adjusted[0] + diff);
    }
    return list.map((p, idx) => ({
      userId: p.userId,
      shareAmount: fromCents(adjusted[idx]),
      sharePercent: Math.round(((adjusted[idx] / totalCents) * 100) * 100) / 100,
    }));
  }

  if (params.mode === 'percent') {
    const percents = list.map((p) => Math.max(0, Number(p.percent ?? 0)));
    const totalPct = percents.reduce((a, b) => a + b, 0);
    if (Math.abs(totalPct - 100) > 0.1) {
      throw new Error(`As porcentagens devem somar 100% (atualmente ${totalPct.toFixed(1)}%).`);
    }
    const rawCents = percents.map((pct) => Math.floor((totalCents * pct) / 100));
    let remainder = totalCents - rawCents.reduce((a, b) => a + b, 0);

    // Distribui centavos restantes pelos maiores restos fracionários
    const fractions = percents.map((pct, idx) => ({
      idx,
      frac: (totalCents * pct) / 100 - rawCents[idx],
    }));
    fractions.sort((a, b) => b.frac - a.frac);
    let cursor = 0;
    while (remainder > 0 && fractions.length > 0) {
      rawCents[fractions[cursor % fractions.length].idx] += 1;
      remainder -= 1;
      cursor += 1;
    }

    return list.map((p, idx) => ({
      userId: p.userId,
      shareAmount: fromCents(rawCents[idx]),
      sharePercent: Math.round(percents[idx] * 100) / 100,
    }));
  }

  // mode === 'shares' (cotas / pesos / proporcional)
  const weights = list.map((p) => Math.max(0, Number(p.weight ?? 0)));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  if (totalWeight <= 0) {
    throw new Error('Informe cotas ou pesos maiores que zero para o rateio.');
  }

  const exactCents = weights.map((w) => (totalCents * w) / totalWeight);
  const floorCents = exactCents.map((v) => Math.floor(v));
  let remainder = totalCents - floorCents.reduce((a, b) => a + b, 0);
  const order = exactCents
    .map((v, idx) => ({ idx, frac: v - floorCents[idx] }))
    .sort((a, b) => b.frac - a.frac);

  let i = 0;
  while (remainder > 0 && order.length > 0) {
    floorCents[order[i % order.length].idx] += 1;
    remainder -= 1;
    i += 1;
  }

  return list.map((p, idx) => ({
    userId: p.userId,
    shareAmount: fromCents(floorCents[idx]),
    shareWeight: weights[idx],
    sharePercent: Math.round(((weights[idx] / totalWeight) * 100) * 100) / 100,
  }));
}

/**
 * Calcula saldos individuais no grupo e gera o menor número possível de transferências (Splitwise/Tricount).
 */
export function calculateGroupSplitSummary(params: {
  members: SplitMemberProfile[];
  transactions: Array<{
    id: string;
    type: 'income' | 'expense';
    amount: number;
    user_id: string;
    paid_by_user_id?: string | null;
    is_settlement?: boolean;
    split_mode?: SplitMode | null;
  }>;
  splits: Array<{
    transaction_id: string;
    user_id: string;
    share_amount: number;
  }>;
  settlements: Array<{
    from_user_id: string;
    to_user_id: string;
    amount: number;
    status: 'pending' | 'paid';
  }>;
}): GroupSplitSummary {
  const splitsByTx = new Map<string, Array<{ user_id: string; share_amount: number }>>();
  for (const s of params.splits) {
    const list = splitsByTx.get(s.transaction_id) ?? [];
    list.push({ user_id: s.user_id, share_amount: Number(s.share_amount) || 0 });
    splitsByTx.set(s.transaction_id, list);
  }

  const paidCents = new Map<string, number>();
  const shareCents = new Map<string, number>();
  const settledOutCents = new Map<string, number>();
  const settledInCents = new Map<string, number>();

  const ensureMember = (userId: string) => {
    if (!paidCents.has(userId)) paidCents.set(userId, 0);
    if (!shareCents.has(userId)) shareCents.set(userId, 0);
    if (!settledOutCents.has(userId)) settledOutCents.set(userId, 0);
    if (!settledInCents.has(userId)) settledInCents.set(userId, 0);
  };

  for (const m of params.members) {
    ensureMember(m.userId);
  }

  let totalSplitExpenseCents = 0;
  let splitTransactionCount = 0;

  for (const tx of params.transactions) {
    if (tx.type !== 'expense' || tx.is_settlement) continue;
    const txSplits = splitsByTx.get(tx.id);
    if (!txSplits || txSplits.length === 0) continue;

    const payerId = tx.paid_by_user_id || tx.user_id;
    const txCents = toCents(tx.amount);
    if (txCents <= 0) continue;

    ensureMember(payerId);
    paidCents.set(payerId, (paidCents.get(payerId) ?? 0) + txCents);
    totalSplitExpenseCents += txCents;
    splitTransactionCount += 1;

    for (const sp of txSplits) {
      ensureMember(sp.user_id);
      shareCents.set(sp.user_id, (shareCents.get(sp.user_id) ?? 0) + toCents(sp.share_amount));
    }
  }

  for (const st of params.settlements) {
    if (st.status !== 'paid') continue;
    const amt = toCents(st.amount);
    if (amt <= 0) continue;
    ensureMember(st.from_user_id);
    ensureMember(st.to_user_id);
    settledOutCents.set(st.from_user_id, (settledOutCents.get(st.from_user_id) ?? 0) + amt);
    settledInCents.set(st.to_user_id, (settledInCents.get(st.to_user_id) ?? 0) + amt);
  }

  const profileMap = new Map(params.members.map((m) => [m.userId, m]));
  const allUserIds = Array.from(paidCents.keys());

  const memberBalances: MemberSplitBalance[] = allUserIds.map((userId) => {
    const prof = profileMap.get(userId);
    const p = paidCents.get(userId) ?? 0;
    const sh = shareCents.get(userId) ?? 0;
    const out = settledOutCents.get(userId) ?? 0;
    const inp = settledInCents.get(userId) ?? 0;
    // Quem pagou > cota recebe; se pagou acerto (out) sua dívida diminui (+out); se recebeu acerto (inp) seu saldo a receber diminui (-inp)
    const net = p - sh + out - inp;

    return {
      userId,
      fullName: prof?.fullName || 'Integrante',
      avatarUrl: prof?.avatarUrl ?? null,
      phone: prof?.phone ?? null,
      pixKeyType: prof?.pixKeyType ?? null,
      pixKey: prof?.pixKey ?? null,
      pixCity: prof?.pixCity ?? null,
      totalPaid: fromCents(p),
      totalShare: fromCents(sh),
      settledOut: fromCents(out),
      settledIn: fromCents(inp),
      netBalance: fromCents(net),
    };
  });

  memberBalances.sort((a, b) => b.netBalance - a.netBalance);

  // Greedy simplification in cents
  const creditors = memberBalances
    .map((m) => ({ userId: m.userId, cents: toCents(m.netBalance) }))
    .filter((x) => x.cents > 1)
    .sort((a, b) => b.cents - a.cents);

  const debtors = memberBalances
    .map((m) => ({ userId: m.userId, cents: -toCents(m.netBalance) }))
    .filter((x) => x.cents > 1)
    .sort((a, b) => b.cents - a.cents);

  const suggestedTransfers: SuggestedTransfer[] = [];
  let ci = 0;
  let di = 0;

  while (ci < creditors.length && di < debtors.length) {
    const cred = creditors[ci];
    const debt = debtors[di];
    const payCents = Math.min(cred.cents, debt.cents);
    if (payCents > 1) {
      const fromProf = profileMap.get(debt.userId);
      const toProf = profileMap.get(cred.userId);
      suggestedTransfers.push({
        fromUserId: debt.userId,
        fromName: fromProf?.fullName || 'Integrante',
        fromPhone: fromProf?.phone ?? null,
        toUserId: cred.userId,
        toName: toProf?.fullName || 'Integrante',
        toPhone: toProf?.phone ?? null,
        toPixKeyType: toProf?.pixKeyType ?? null,
        toPixKey: toProf?.pixKey ?? null,
        toPixCity: toProf?.pixCity ?? null,
        amount: fromCents(payCents),
      });
    }
    cred.cents -= payCents;
    debt.cents -= payCents;
    if (cred.cents <= 1) ci += 1;
    if (debt.cents <= 1) di += 1;
  }

  return {
    totalSplitExpenses: fromCents(totalSplitExpenseCents),
    splitTransactionCount,
    memberBalances,
    suggestedTransfers,
    isAllSettled: suggestedTransfers.length === 0,
  };
}
