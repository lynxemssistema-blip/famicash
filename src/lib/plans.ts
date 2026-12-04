import type { BillingPlanKey, Profile } from '../types/database';

export const PRO_MONTHLY_PRICE = 17.9;
export const PRO_ANNUAL_DISCOUNT_PERCENT = 40;
export const PRO_YEARLY_FULL_PRICE = Math.round(PRO_MONTHLY_PRICE * 12 * 100) / 100; // 214.80
export const PRO_YEARLY_PRICE =
  Math.round(PRO_YEARLY_FULL_PRICE * (1 - PRO_ANNUAL_DISCOUNT_PERCENT / 100) * 100) / 100; // 128.88
export const PRO_YEARLY_MONTHLY_EQUIV = Math.round((PRO_YEARLY_PRICE / 12) * 100) / 100; // 10.74
export const PRO_YEARLY_SAVINGS = Math.round((PRO_YEARLY_FULL_PRICE - PRO_YEARLY_PRICE) * 100) / 100; // 85.92
export const FREE_MAX_GROUPS = 1;

export interface BillingPlanOption {
  key: BillingPlanKey;
  title: string;
  badge?: string;
  price: number;
  periodLabel: string;
  monthlyEquivalent: number;
  description: string;
}

export const BILLING_PLANS: Record<BillingPlanKey, BillingPlanOption> = {
  pro_monthly: {
    key: 'pro_monthly',
    title: 'Pro Mensal',
    price: PRO_MONTHLY_PRICE,
    periodLabel: '/mês',
    monthlyEquivalent: PRO_MONTHLY_PRICE,
    description: 'Flexibilidade total para cancelar quando quiser.',
  },
  pro_yearly: {
    key: 'pro_yearly',
    title: 'Pro Anual',
    badge: '40% OFF',
    price: PRO_YEARLY_PRICE,
    periodLabel: '/ano',
    monthlyEquivalent: PRO_YEARLY_MONTHLY_EQUIV,
    description: '12 meses completos pelo equivalente a R$ 10,74/mês.',
  },
};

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
