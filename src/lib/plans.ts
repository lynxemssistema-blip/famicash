import type { BillingPlanKey, FamilyGroup, GroupPlanTier, Profile } from '../types/database';

export const PRO_MONTHLY_PRICE = 17.9;
export const PRO_ANNUAL_DISCOUNT_PERCENT = 40;
export const PRO_YEARLY_FULL_PRICE = Math.round(PRO_MONTHLY_PRICE * 12 * 100) / 100; // 214.80
export const PRO_YEARLY_PRICE =
  Math.round(PRO_YEARLY_FULL_PRICE * (1 - PRO_ANNUAL_DISCOUNT_PERCENT / 100) * 100) / 100; // 128.88
export const PRO_YEARLY_MONTHLY_EQUIV = Math.round((PRO_YEARLY_PRICE / 12) * 100) / 100; // 10.74
export const PRO_YEARLY_SAVINGS = Math.round((PRO_YEARLY_FULL_PRICE - PRO_YEARLY_PRICE) * 100) / 100; // 85.92
export const FREE_MAX_GROUPS = 1;

export const FREE_GROUP_MAX_MEMBERS = 2;
export const GROUP_ANNUAL_DISCOUNT_PERCENT = 30;

export const EVENT_PASS_DURATION_DAYS = 30;

export interface GroupPackageSpec {
  tier: Exclude<GroupPlanTier, 'free' | 'event_15' | 'event_50'>;
  title: string;
  shortTitle: string;
  maxMembers: number;
  monthlyPrice: number;
  yearlyFullPrice: number;
  yearlyPrice: number;
  yearlyMonthlyEquiv: number;
  yearlySavings: number;
  monthlyKey: BillingPlanKey;
  yearlyKey: BillingPlanKey;
  description: string;
}

export interface EventPassSpec {
  key: 'event_15_once' | 'event_50_once';
  tier: 'event_15' | 'event_50';
  title: string;
  shortTitle: string;
  maxMembers: number;
  price: number;
  durationDays: number;
  description: string;
}

export const EVENT_PASS_PACKAGES: EventPassSpec[] = [
  {
    key: 'event_15_once',
    tier: 'event_15',
    title: 'Passe Festa / Viagem (30 dias)',
    shortTitle: 'Evento 15p',
    maxMembers: 15,
    price: 14.9,
    durationDays: EVENT_PASS_DURATION_DAYS,
    description: 'Pagamento único para até 15 pessoas: rateio, Pix e Notinha IA por 30 dias sem assinatura.',
  },
  {
    key: 'event_50_once',
    tier: 'event_50',
    title: 'Passe Evento Grande (30 dias)',
    shortTitle: 'Evento 50p',
    maxMembers: 50,
    price: 24.9,
    durationDays: EVENT_PASS_DURATION_DAYS,
    description: 'Pagamento único para até 50 pessoas (formatura, churrasco, retiro) por 30 dias.',
  },
];

function buildGroupPackage(spec: {
  tier: Exclude<GroupPlanTier, 'free' | 'event_15' | 'event_50'>;
  title: string;
  shortTitle: string;
  maxMembers: number;
  monthlyPrice: number;
  monthlyKey: BillingPlanKey;
  yearlyKey: BillingPlanKey;
  description: string;
}): GroupPackageSpec {
  const yearlyFullPrice = Math.round(spec.monthlyPrice * 12 * 100) / 100;
  const yearlyPrice =
    Math.round(yearlyFullPrice * (1 - GROUP_ANNUAL_DISCOUNT_PERCENT / 100) * 100) / 100;
  const yearlyMonthlyEquiv = Math.round((yearlyPrice / 12) * 100) / 100;
  const yearlySavings = Math.round((yearlyFullPrice - yearlyPrice) * 100) / 100;
  return {
    ...spec,
    yearlyFullPrice,
    yearlyPrice,
    yearlyMonthlyEquiv,
    yearlySavings,
  };
}

export const GROUP_PACKAGES: GroupPackageSpec[] = [
  buildGroupPackage({
    tier: 'group_2',
    title: 'Pacote 2 Pessoas',
    shortTitle: '2 Pessoas',
    maxMembers: 2,
    monthlyPrice: 19.9,
    monthlyKey: 'group_2_monthly',
    yearlyKey: 'group_2_yearly',
    description: 'Ideal para casal ou dupla com todos os recursos Pro no grupo.',
  }),
  buildGroupPackage({
    tier: 'group_5',
    title: 'Pacote 5 Pessoas',
    shortTitle: '5 Pessoas',
    maxMembers: 5,
    monthlyPrice: 25.9,
    monthlyKey: 'group_5_monthly',
    yearlyKey: 'group_5_yearly',
    description: 'Perfeito para família, república ou pequeno grupo.',
  }),
  buildGroupPackage({
    tier: 'group_15',
    title: 'Pacote Amigos 15 Pessoas',
    shortTitle: 'Amigos 15',
    maxMembers: 15,
    monthlyPrice: 31.9,
    monthlyKey: 'group_15_monthly',
    yearlyKey: 'group_15_yearly',
    description: 'Churrascos, viagens e festas da turma com IA e rateio.',
  }),
  buildGroupPackage({
    tier: 'group_50',
    title: 'Pacote Amigos 50 Pessoas',
    shortTitle: 'Amigos 50',
    maxMembers: 50,
    monthlyPrice: 41.99,
    monthlyKey: 'group_50_monthly',
    yearlyKey: 'group_50_yearly',
    description: 'Eventos grandes, formaturas, times e grandes confraternizações.',
  }),
];

export interface BillingPlanOption {
  key: BillingPlanKey;
  scope: 'personal' | 'group';
  isOneTime?: boolean;
  durationDays?: number;
  title: string;
  badge?: string;
  price: number;
  periodLabel: string;
  monthlyEquivalent: number;
  maxMembers?: number;
  description: string;
}

function groupPlanOption(pkg: GroupPackageSpec, cycle: 'monthly' | 'yearly'): BillingPlanOption {
  if (cycle === 'yearly') {
    return {
      key: pkg.yearlyKey,
      scope: 'group',
      title: `${pkg.title} (Anual)`,
      badge: `${GROUP_ANNUAL_DISCOUNT_PERCENT}% OFF`,
      price: pkg.yearlyPrice,
      periodLabel: '/ano',
      monthlyEquivalent: pkg.yearlyMonthlyEquiv,
      maxMembers: pkg.maxMembers,
      description: `${pkg.maxMembers} pessoas no grupo com 30% OFF no plano anual.`,
    };
  }
  return {
    key: pkg.monthlyKey,
    scope: 'group',
    title: `${pkg.title} (Mensal)`,
    price: pkg.monthlyPrice,
    periodLabel: '/mês',
    monthlyEquivalent: pkg.monthlyPrice,
    maxMembers: pkg.maxMembers,
    description: `${pkg.maxMembers} pessoas no grupo com cobrança mensal flexível.`,
  };
}

export const BILLING_PLANS: Record<BillingPlanKey, BillingPlanOption> = {
  pro_monthly: {
    key: 'pro_monthly',
    scope: 'personal',
    title: 'Pro Mensal',
    price: PRO_MONTHLY_PRICE,
    periodLabel: '/mês',
    monthlyEquivalent: PRO_MONTHLY_PRICE,
    description: 'Flexibilidade total para cancelar quando quiser.',
  },
  pro_yearly: {
    key: 'pro_yearly',
    scope: 'personal',
    title: 'Pro Anual',
    badge: '40% OFF',
    price: PRO_YEARLY_PRICE,
    periodLabel: '/ano',
    monthlyEquivalent: PRO_YEARLY_MONTHLY_EQUIV,
    description: '12 meses completos pelo equivalente a R$ 10,74/mês.',
  },
  group_2_monthly: groupPlanOption(GROUP_PACKAGES[0], 'monthly'),
  group_2_yearly: groupPlanOption(GROUP_PACKAGES[0], 'yearly'),
  group_5_monthly: groupPlanOption(GROUP_PACKAGES[1], 'monthly'),
  group_5_yearly: groupPlanOption(GROUP_PACKAGES[1], 'yearly'),
  group_15_monthly: groupPlanOption(GROUP_PACKAGES[2], 'monthly'),
  group_15_yearly: groupPlanOption(GROUP_PACKAGES[2], 'yearly'),
  group_50_monthly: groupPlanOption(GROUP_PACKAGES[3], 'monthly'),
  group_50_yearly: groupPlanOption(GROUP_PACKAGES[3], 'yearly'),
  event_15_once: {
    key: 'event_15_once',
    scope: 'group',
    isOneTime: true,
    durationDays: EVENT_PASS_DURATION_DAYS,
    title: EVENT_PASS_PACKAGES[0].title,
    badge: 'AVULSO 30d',
    price: EVENT_PASS_PACKAGES[0].price,
    periodLabel: '/30 dias',
    monthlyEquivalent: EVENT_PASS_PACKAGES[0].price,
    maxMembers: EVENT_PASS_PACKAGES[0].maxMembers,
    description: EVENT_PASS_PACKAGES[0].description,
  },
  event_50_once: {
    key: 'event_50_once',
    scope: 'group',
    isOneTime: true,
    durationDays: EVENT_PASS_DURATION_DAYS,
    title: EVENT_PASS_PACKAGES[1].title,
    badge: 'AVULSO 30d',
    price: EVENT_PASS_PACKAGES[1].price,
    periodLabel: '/30 dias',
    monthlyEquivalent: EVENT_PASS_PACKAGES[1].price,
    maxMembers: EVENT_PASS_PACKAGES[1].maxMembers,
    description: EVENT_PASS_PACKAGES[1].description,
  },
};

export function isBillingPlanKey(value: string | null | undefined): value is BillingPlanKey {
  return Boolean(value && Object.prototype.hasOwnProperty.call(BILLING_PLANS, value));
}

export function isGroupBillingPlan(key: BillingPlanKey): boolean {
  return BILLING_PLANS[key]?.scope === 'group';
}

export function isOneTimeBillingPlan(key: BillingPlanKey): boolean {
  return Boolean(BILLING_PLANS[key]?.isOneTime);
}

export function getGroupPlanTierLabel(tier: GroupPlanTier | undefined): string {
  switch (tier) {
    case 'group_2':
      return 'Pacote 2 Pessoas';
    case 'group_5':
      return 'Pacote 5 Pessoas';
    case 'group_15':
      return 'Pacote Amigos 15';
    case 'group_50':
      return 'Pacote Amigos 50';
    case 'event_15':
      return 'Passe Festa/Viagem (15p)';
    case 'event_50':
      return 'Passe Evento Grande (50p)';
    default:
      return 'Grupo Grátis (até 2p)';
  }
}

export function getGroupTierDefaultMaxMembers(tier: GroupPlanTier | undefined): number {
  const evt = EVENT_PASS_PACKAGES.find((p) => p.tier === tier);
  if (evt) return evt.maxMembers;
  const pkg = GROUP_PACKAGES.find((p) => p.tier === tier);
  return pkg ? pkg.maxMembers : FREE_GROUP_MAX_MEMBERS;
}

export function isGroupPlanActive(
  group: FamilyGroup | null | undefined,
  mode: 'supabase' | 'demo' = 'supabase',
  nowIso: string = new Date().toISOString()
): boolean {
  if (mode === 'demo') return true;
  if (!group) return false;
  if (!group.plan_tier || group.plan_tier === 'free') return false;
  if (group.plan_status === 'past_due' || group.plan_status === 'pending') return false;
  if (group.plan_expires_at && group.plan_expires_at <= nowIso) return false;
  return true;
}

export function getEffectiveGroupMaxMembers(
  group: FamilyGroup | null | undefined,
  mode: 'supabase' | 'demo' = 'supabase',
  nowIso: string = new Date().toISOString()
): number {
  if (!group) return FREE_GROUP_MAX_MEMBERS;
  if (mode === 'demo' && group.max_members) {
    return Math.max(group.max_members, FREE_GROUP_MAX_MEMBERS);
  }
  const activeStatus = group.plan_status !== 'past_due' && group.plan_status !== 'pending';
  const unexpired = !group.plan_expires_at || group.plan_expires_at > nowIso;
  if (activeStatus && unexpired) {
    return Math.max(group.max_members ?? FREE_GROUP_MAX_MEMBERS, FREE_GROUP_MAX_MEMBERS);
  }
  return FREE_GROUP_MAX_MEMBERS;
}

export function isProPlanActive(
  profile: Profile | null | undefined,
  mode: 'supabase' | 'demo' = 'supabase',
  nowIso: string = new Date().toISOString()
): boolean {
  if (mode === 'demo') return true;
  if (!profile) return false;
  if (profile.is_super_admin) return true;
  if (profile.plan_tier !== 'pro') return false;
  if (profile.plan_status === 'past_due') return false;
  if (profile.plan_status === 'pending') return false;
  if (profile.plan_expires_at && profile.plan_expires_at <= nowIso) {
    return false;
  }
  return true;
}

export function hasProAccessInWorkspace(
  profile: Profile | null | undefined,
  activeSharedGroup: FamilyGroup | null | undefined,
  mode: 'supabase' | 'demo' = 'supabase',
  nowIso: string = new Date().toISOString()
): boolean {
  if (isProPlanActive(profile, mode, nowIso)) return true;
  if (activeSharedGroup && isGroupPlanActive(activeSharedGroup, mode, nowIso)) return true;
  return false;
}

export function cleanDigits(raw: string): string {
  return (raw ?? '').replace(/\D+/g, '');
}

export function formatCpfCnpj(raw: string): string {
  const digits = cleanDigits(raw).slice(0, 14);
  if (digits.length <= 11) {
    return digits
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1-$2');
  }
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

export function isValidCpf(cpfRaw: string): boolean {
  const cpf = cleanDigits(cpfRaw);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

  const calcDigit = (sliceLen: number): number => {
    let sum = 0;
    for (let i = 0; i < sliceLen; i++) {
      sum += Number(cpf[i]) * (sliceLen + 1 - i);
    }
    const rem = (sum * 10) % 11;
    return rem === 10 ? 0 : rem;
  };

  return calcDigit(9) === Number(cpf[9]) && calcDigit(10) === Number(cpf[10]);
}

export function isValidCnpj(cnpjRaw: string): boolean {
  const cnpj = cleanDigits(cnpjRaw);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;

  const calcDigit = (len: number): number => {
    const weights =
      len === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i++) {
      sum += Number(cnpj[i]) * weights[i];
    }
    const rem = sum % 11;
    return rem < 2 ? 0 : 11 - rem;
  };

  return calcDigit(12) === Number(cnpj[12]) && calcDigit(13) === Number(cnpj[13]);
}

export function isValidCpfCnpj(raw: string): boolean {
  const digits = cleanDigits(raw);
  if (digits.length === 11) return isValidCpf(digits);
  if (digits.length === 14) return isValidCnpj(digits);
  return false;
}
