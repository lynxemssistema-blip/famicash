import { describe, expect, it } from 'vitest';
import {
  formatCpfCnpj,
  isProPlanActive,
  isValidCnpj,
  isValidCpf,
  isValidCpfCnpj,
  PRO_ANNUAL_DISCOUNT_PERCENT,
  PRO_MONTHLY_PRICE,
  PRO_YEARLY_FULL_PRICE,
  PRO_YEARLY_MONTHLY_EQUIV,
  PRO_YEARLY_PRICE,
  PRO_YEARLY_SAVINGS,
} from '../lib/plans';
import type { Profile } from '../types/database';

const BASE_PROFILE: Profile = {
  id: 'u1',
  full_name: 'Maria Teste',
  email: 'maria@teste.com',
  avatar_url: null,
  monthly_budget_limit: 0,
  plan_tier: 'free',
  plan_status: 'active',
  created_at: '2026-01-01T00:00:00Z',
};

describe('plans and Asaas billing helpers', () => {
  it('computes monthly R$ 17,90 and yearly 40% OFF (R$ 128,88) accurately', () => {
    expect(PRO_MONTHLY_PRICE).toBe(17.9);
    expect(PRO_ANNUAL_DISCOUNT_PERCENT).toBe(40);
    expect(PRO_YEARLY_FULL_PRICE).toBe(214.8);
    expect(PRO_YEARLY_PRICE).toBe(128.88);
    expect(PRO_YEARLY_MONTHLY_EQUIV).toBe(10.74);
    expect(PRO_YEARLY_SAVINGS).toBe(85.92);
  });

  it('activates new users in free plan by default and checks pro expiration/status', () => {
    expect(isProPlanActive(BASE_PROFILE, 'supabase', '2026-12-04T00:00:00Z')).toBe(false);
    expect(isProPlanActive(BASE_PROFILE, 'demo', '2026-12-04T00:00:00Z')).toBe(true);

    expect(
      isProPlanActive(
        { ...BASE_PROFILE, is_super_admin: true },
        'supabase',
        '2026-12-04T00:00:00Z'
      )
    ).toBe(true);

    expect(
      isProPlanActive(
        {
          ...BASE_PROFILE,
          plan_tier: 'pro',
          plan_status: 'active',
          plan_expires_at: '2027-01-04T00:00:00Z',
        },
        'supabase',
        '2026-12-04T00:00:00Z'
      )
    ).toBe(true);

    expect(
      isProPlanActive(
        {
          ...BASE_PROFILE,
          plan_tier: 'pro',
          plan_status: 'canceled',
          plan_expires_at: '2027-01-04T00:00:00Z',
        },
        'supabase',
        '2026-12-04T00:00:00Z'
      )
    ).toBe(true);

    expect(
      isProPlanActive(
        {
          ...BASE_PROFILE,
          plan_tier: 'pro',
          plan_status: 'past_due',
          plan_expires_at: '2027-01-04T00:00:00Z',
        },
        'supabase',
        '2026-12-04T00:00:00Z'
      )
    ).toBe(false);

    expect(
      isProPlanActive(
        {
          ...BASE_PROFILE,
          plan_tier: 'pro',
          plan_status: 'active',
          plan_expires_at: '2026-11-01T00:00:00Z',
        },
        'supabase',
        '2026-12-04T00:00:00Z'
      )
    ).toBe(false);
  });

  it('validates and masks Brazilian CPF and CNPJ numbers', () => {
    expect(isValidCpf('52998224725')).toBe(true);
    expect(isValidCpf('11111111111')).toBe(false);
    expect(isValidCpf('52998224720')).toBe(false);
    expect(isValidCnpj('11222333000181')).toBe(true);
    expect(isValidCnpj('11222333000180')).toBe(false);
    expect(isValidCpfCnpj('529.982.247-25')).toBe(true);
    expect(isValidCpfCnpj('11.222.333/0001-81')).toBe(true);
    expect(formatCpfCnpj('52998224725')).toBe('529.982.247-25');
    expect(formatCpfCnpj('11222333000181')).toBe('11.222.333/0001-81');
  });
});
