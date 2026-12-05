import { describe, expect, it } from 'vitest';
import bcbRatesPhp from '../../public/api/bcb-rates.php?raw';
import migrationSql from '../../supabase/migrations/20261205_investment_simulations.sql?raw';
import {
  compareAllInvestments,
  DEFAULT_MARKET_RATES,
  getIofRate,
  getIrRate,
  INVESTMENT_PRODUCT_GUIDES,
  simulateInvestment,
} from '../lib/investments';

describe('Brazilian Fixed-Income Investment Simulator', () => {
  it('applies exact official IOF regressive table for redemptions under 30 days', () => {
    expect(getIofRate(1)).toBe(0.96);
    expect(getIofRate(15)).toBe(0.5);
    expect(getIofRate(29)).toBe(0.03);
    expect(getIofRate(30)).toBe(0);
    expect(getIofRate(180)).toBe(0);
  });

  it('applies exact official IR regressive brackets by holding period', () => {
    expect(getIrRate(180)).toBe(0.225);
    expect(getIrRate(181)).toBe(0.2);
    expect(getIrRate(360)).toBe(0.2);
    expect(getIrRate(361)).toBe(0.175);
    expect(getIrRate(720)).toBe(0.175);
    expect(getIrRate(721)).toBe(0.15);
  });

  it('enforces real Poupança rules (0 profit before 30 days, 0.5% + TR above 8.5% Selic, 70% Selic below)', () => {
    const beforeBirthday = simulateInvestment({
      productId: 'poupanca',
      initialAmount: 5000,
      monthlyContribution: 0,
      termValue: 20,
      termUnit: 'days',
      rates: DEFAULT_MARKET_RATES,
    });
    expect(beforeBirthday.netProfit).toBe(0);
    expect(beforeBirthday.carenciaWarning).toContain('30 dias');

    const normalRule = simulateInvestment({
      productId: 'poupanca',
      initialAmount: 10000,
      monthlyContribution: 0,
      termValue: 1,
      termUnit: 'years',
      rates: { ...DEFAULT_MARKET_RATES, selic: 13.75, trMonthly: 0.1 },
    });
    expect(normalRule.iofAmount).toBe(0);
    expect(normalRule.irAmount).toBe(0);
    expect(normalRule.netProfit).toBeGreaterThan(700);
    expect(normalRule.netProfit).toBeLessThan(800);

    const lowSelic = simulateInvestment({
      productId: 'poupanca',
      initialAmount: 10000,
      monthlyContribution: 0,
      termValue: 1,
      termUnit: 'years',
      rates: { ...DEFAULT_MARKET_RATES, selic: 6.0, trMonthly: 0 },
    });
    expect(lowSelic.effectiveAnnualRate).toBeCloseTo(4.2, 2);
  });

  it('computes CDB 100% CDI with initial + monthly deposits and beats Poupança cleanly after IR', () => {
    const cdb = simulateInvestment({
      productId: 'cdb',
      initialAmount: 1000,
      monthlyContribution: 200,
      termValue: 2,
      termUnit: 'years',
      customRate: 100,
      rates: DEFAULT_MARKET_RATES,
    });
    const poupanca = simulateInvestment({
      productId: 'poupanca',
      initialAmount: 1000,
      monthlyContribution: 200,
      termValue: 2,
      termUnit: 'years',
      rates: DEFAULT_MARKET_RATES,
    });

    expect(cdb.totalInvested).toBe(5600);
    expect(cdb.iofAmount).toBe(0);
    expect(cdb.irAmount).toBeGreaterThan(0);
    expect(cdb.b3CustodyFee).toBe(0);
    expect(cdb.netBalance).toBeGreaterThan(poupanca.netBalance);
  });

  it('enforces Tesouro Selic B3 custody exemption up to R$ 10.000 and charges only on excess above R$ 10k', () => {
    const underLimit = simulateInvestment({
      productId: 'tesouro_selic',
      initialAmount: 8000,
      monthlyContribution: 0,
      termValue: 1,
      termUnit: 'years',
      customRate: 0.05,
      rates: DEFAULT_MARKET_RATES,
    });
    expect(underLimit.b3CustodyFee).toBe(0);

    const overLimit = simulateInvestment({
      productId: 'tesouro_selic',
      initialAmount: 50000,
      monthlyContribution: 0,
      termValue: 1,
      termUnit: 'years',
      customRate: 0.05,
      rates: DEFAULT_MARKET_RATES,
    });
    expect(overLimit.b3CustodyFee).toBeGreaterThan(75);
    expect(overLimit.b3CustodyFee).toBeLessThan(95);
  });

  it('keeps LCI/LCA tax-free and warns when term is below 6-month CMN nº 5.215 minimum maturity', () => {
    const shortLci = simulateInvestment({
      productId: 'lci_lca',
      initialAmount: 5000,
      monthlyContribution: 0,
      termValue: 90,
      termUnit: 'days',
      customRate: 90,
      rates: DEFAULT_MARKET_RATES,
    });
    expect(shortLci.iofAmount).toBe(0);
    expect(shortLci.irAmount).toBe(0);
    expect(shortLci.carenciaWarning).toContain('5.215');

    const legalLci = simulateInvestment({
      productId: 'lci_lca',
      initialAmount: 5000,
      monthlyContribution: 0,
      termValue: 6,
      termUnit: 'months',
      customRate: 90,
      rates: DEFAULT_MARKET_RATES,
    });
    expect(legalLci.carenciaWarning).toBeNull();
  });

  it('compares all 6 products sorted descending by net balance and provides plain-language guides', () => {
    expect(INVESTMENT_PRODUCT_GUIDES.length).toBe(6);
    const ranked = compareAllInvestments({
      initialAmount: 5000,
      monthlyContribution: 0,
      termValue: 3,
      termUnit: 'years',
      rates: DEFAULT_MARKET_RATES,
    });
    expect(ranked.length).toBe(6);
    expect(ranked[0].netBalance).toBeGreaterThanOrEqual(ranked[1].netBalance);
    expect(ranked[0].isBestOption).toBe(true);
    expect(ranked[0].realNetBalance).toBeGreaterThan(5000);
  });

  it('enforces RLS personal vs shared group isolation in Supabase migration and fetches BCB SGS rates', () => {
    expect(migrationSql).toContain('public.investment_simulations');
    expect(migrationSql).toContain('enable row level security');
    expect(migrationSql).toContain('public.is_group_member(group_id)');
    expect(migrationSql).toContain('to authenticated');
    expect(bcbRatesPhp).toContain('api.bcb.gov.br');
    expect(bcbRatesPhp).toContain('432');
    expect(bcbRatesPhp).toContain('4389');
    expect(bcbRatesPhp).toContain('13522');
  });
});
