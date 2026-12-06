import { describe, expect, it } from 'vitest';
import {
  BILLING_PLANS,
  EVENT_PASS_PACKAGES,
  formatCpfCnpj,
  getEffectiveGroupMaxMembers,
  GROUP_ANNUAL_DISCOUNT_PERCENT,
  GROUP_PACKAGES,
  hasProAccessInWorkspace,
  isGroupPlanActive,
  isOneTimeBillingPlan,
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
import type { FamilyGroup, Profile } from '../types/database';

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

  it('computes all 4 group packages monthly and 30% OFF yearly prices accurately', () => {
    expect(GROUP_ANNUAL_DISCOUNT_PERCENT).toBe(30);
    expect(GROUP_PACKAGES).toHaveLength(4);

    const [p2, p5, p15, p50] = GROUP_PACKAGES;
    expect(p2.maxMembers).toBe(2);
    expect(p2.monthlyPrice).toBe(19.9);
    expect(p2.yearlyPrice).toBe(167.16);
    expect(p2.yearlyMonthlyEquiv).toBe(13.93);

    expect(p5.maxMembers).toBe(5);
    expect(p5.monthlyPrice).toBe(25.9);
    expect(p5.yearlyPrice).toBe(217.56);
    expect(p5.yearlyMonthlyEquiv).toBe(18.13);

    expect(p15.maxMembers).toBe(15);
    expect(p15.monthlyPrice).toBe(31.9);
    expect(p15.yearlyPrice).toBe(267.96);
    expect(p15.yearlyMonthlyEquiv).toBe(22.33);

    expect(p50.maxMembers).toBe(50);
    expect(p50.monthlyPrice).toBe(41.99);
    expect(p50.yearlyPrice).toBe(352.72);
    expect(p50.yearlyMonthlyEquiv).toBe(29.39);

    expect(BILLING_PLANS.group_50_yearly.price).toBe(352.72);
    expect(BILLING_PLANS.group_2_monthly.price).toBe(19.9);
  });

  it('unlocks Pro features in workspace when active group has a paid package and respects expiry', () => {
    const baseGroup: FamilyGroup = {
      id: 'g1',
      name: 'Churrasco da Turma',
      invite_code: 'FAM-1234',
      owner_id: 'u1',
      monthly_budget_limit: 500,
      space_kind: 'group',
      plan_tier: 'free',
      plan_status: 'active',
      max_members: 2,
      created_at: '2026-01-01T00:00:00Z',
    };

    expect(isGroupPlanActive(baseGroup, 'supabase', '2026-12-05T00:00:00Z')).toBe(false);
    expect(hasProAccessInWorkspace(BASE_PROFILE, baseGroup, 'supabase', '2026-12-05T00:00:00Z')).toBe(
      false
    );
    expect(getEffectiveGroupMaxMembers(baseGroup, 'supabase', '2026-12-05T00:00:00Z')).toBe(2);

    const active15Group: FamilyGroup = {
      ...baseGroup,
      plan_tier: 'group_15',
      plan_status: 'active',
      max_members: 15,
      plan_expires_at: '2027-06-01T00:00:00Z',
    };
    expect(isGroupPlanActive(active15Group, 'supabase', '2026-12-05T00:00:00Z')).toBe(true);
    expect(
      hasProAccessInWorkspace(BASE_PROFILE, active15Group, 'supabase', '2026-12-05T00:00:00Z')
    ).toBe(true);
    expect(getEffectiveGroupMaxMembers(active15Group, 'supabase', '2026-12-05T00:00:00Z')).toBe(
      15
    );

    const expired15Group: FamilyGroup = {
      ...active15Group,
      plan_expires_at: '2026-11-01T00:00:00Z',
    };
    expect(isGroupPlanActive(expired15Group, 'supabase', '2026-12-05T00:00:00Z')).toBe(false);
    expect(getEffectiveGroupMaxMembers(expired15Group, 'supabase', '2026-12-05T00:00:00Z')).toBe(
      2
    );
  });

  it('defines one-time 30-day Event Pass packages for 15 and 50 guests', () => {
    expect(EVENT_PASS_PACKAGES).toHaveLength(2);
    expect(BILLING_PLANS.event_15_once.price).toBe(14.9);
    expect(BILLING_PLANS.event_50_once.price).toBe(24.9);
    expect(isOneTimeBillingPlan('event_15_once')).toBe(true);
    expect(isOneTimeBillingPlan('event_50_once')).toBe(true);
    expect(isOneTimeBillingPlan('group_5_yearly')).toBe(false);

    const eventGroup: FamilyGroup = {
      id: 'g-evt',
      name: 'Churrasco Sábado',
      invite_code: 'FAM-7777',
      owner_id: 'u1',
      monthly_budget_limit: 0,
      space_kind: 'group',
      group_mode: 'event',
      plan_tier: 'event_50',
      plan_status: 'active',
      max_members: 50,
      plan_expires_at: '2027-01-05T00:00:00Z',
      created_at: '2026-12-06T00:00:00Z',
    };
    expect(isGroupPlanActive(eventGroup, 'supabase', '2026-12-10T00:00:00Z')).toBe(true);
    expect(getEffectiveGroupMaxMembers(eventGroup, 'supabase', '2026-12-10T00:00:00Z')).toBe(50);
    expect(hasProAccessInWorkspace(BASE_PROFILE, eventGroup, 'supabase', '2026-12-10T00:00:00Z')).toBe(true);
  });
});
