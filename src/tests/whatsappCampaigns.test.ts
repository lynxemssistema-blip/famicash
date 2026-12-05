import { describe, expect, it, vi } from 'vitest';
import htaccessRaw from '../../public/.htaccess?raw';
import evolutionAdminPhp from '../../public/api/evolution-admin.php?raw';
import evolutionCommonPhp from '../../public/api/evolution-common.php?raw';
import evolutionWorkerPhp from '../../public/api/evolution-worker.php?raw';
import trackClickPhp from '../../public/api/track-click.php?raw';
import migrationSql from '../../supabase/migrations/20261205_whatsapp_evolution_campaigns.sql?raw';
import {
  buildUniqueWhatsAppMessage,
  FAMICASH_CREATIVES,
  isBlockedByMonthlyLimit,
  MAX_WA_DELAY_SECONDS,
  MIN_WA_DELAY_SECONDS,
  randomDelaySeconds,
} from '../lib/whatsappCampaigns';
import {
  formatDateTimeBR,
  isoToDateBRInput,
  maskDateBR,
  maskTimeBR,
  parseDateBRToEndIso,
  parseDateTimeBRToIso,
} from '../lib/format';
import {
  getNextWorkerPollDelayMs,
  isWaAutoRunnerEnabled,
  setWaAutoRunnerEnabled,
  tryAcquireWorkerLease,
} from '../lib/waAutoRunner';

describe('WhatsApp Evolution campaigns, 0.3-2.3m pacing and monthly cap', () => {
  it('generates varied, concise FamiCash + Versão Grátis messages for every recipient', () => {
    const generated = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const msg = buildUniqueWhatsAppMessage({
        contactName: i % 2 === 0 ? 'Ana Paula' : 'Marcos',
        trackingUrl: `https://famicash.lynxems.com.br/r/code${i}`,
        variantSeed: i,
        includeOptOutFooter: true,
      });
      expect(msg).toContain('FamiCash');
      expect(msg).toContain('Versão Grátis');
      expect(msg).toContain(`https://famicash.lynxems.com.br/r/code${i}`);
      expect(msg.length).toBeLessThanOrEqual(420);
      generated.add(msg);
    }
    expect(generated.size).toBe(20);
    expect(FAMICASH_CREATIVES.length).toBe(10);
  });

  it('keeps randomized send delays strictly between 0.3 and 2.3 minutes (18s to 138s)', () => {
    expect(MIN_WA_DELAY_SECONDS).toBe(18);
    expect(MAX_WA_DELAY_SECONDS).toBe(138);
    expect(randomDelaySeconds(18, 138, () => 0)).toBe(18);
    expect(randomDelaySeconds(18, 138, () => 0.99999)).toBe(138);
    for (let i = 0; i < 50; i++) {
      const delay = randomDelaySeconds();
      expect(delay).toBeGreaterThanOrEqual(18);
      expect(delay).toBeLessThanOrEqual(138);
    }
  });

  it('enforces the 1-message-per-phone-per-month lock cleanly', () => {
    expect(isBlockedByMonthlyLimit('2026-12', '2026-12')).toBe(true);
    expect(isBlockedByMonthlyLimit('2026-11', '2026-12')).toBe(false);
    expect(isBlockedByMonthlyLimit(null, '2026-12')).toBe(false);
  });

  it('enforces Lynx EMS Sistema alias, Super Admin auth, preview-bot filter and SQL monthly index', () => {
    expect(migrationSql).toContain('idx_wa_dispatches_unique_phone_month');
    expect(migrationSql).toContain('public.is_super_admin()');
    expect(migrationSql).toContain('Lynx EMS Sistema');

    expect(evolutionCommonPhp).toContain('requireSuperAdminAuth');
    expect(evolutionCommonPhp).toContain('Lynx EMS Sistema');
    expect(evolutionAdminPhp).toContain('create_campaign');
    expect(evolutionAdminPhp).toContain('lockedPhones');
    expect(evolutionWorkerPhp).toContain('skipped_monthly_limit');
    expect(trackClickPhp).toContain('whatsapp');
    expect(htaccessRaw).toContain('evolution-common');
    expect(htaccessRaw).toContain('track-click.php?code=$1');
  });

  it('enforces Brazilian DD/MM/AAAA dates and 24h HH:MM times cleanly', () => {
    expect(maskDateBR('0512')).toBe('05/12');
    expect(maskDateBR('05122026')).toBe('05/12/2026');
    expect(maskTimeBR('1845')).toBe('18:45');
    expect(isoToDateBRInput('2026-12-05T23:59:59.000Z')).toBe('05/12/2026');
    expect(isoToDateBRInput(null)).toBe('');

    expect(parseDateBRToEndIso('05/12/2026')).toBe('2026-12-05T23:59:59.000Z');
    expect(parseDateBRToEndIso('')).toBeNull();
    expect(() => parseDateBRToEndIso('31/02/2026')).toThrow();

    const iso = parseDateTimeBRToIso('05/12/2026', '18:45');
    const parsed = new Date(iso);
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(11);
    expect(parsed.getDate()).toBe(5);
    expect(parsed.getHours()).toBe(18);
    expect(parsed.getMinutes()).toBe(45);
    expect(formatDateTimeBR(iso)).toBe('05/12/2026 18:45');

    expect(() => parseDateTimeBRToIso('05/12/2026', '25:99')).toThrow();
  });

  it('manages global auto-runner default, cross-tab lease and adaptive polling cleanly', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });

    try {
      expect(isWaAutoRunnerEnabled()).toBe(true);
      setWaAutoRunnerEnabled(false);
      expect(isWaAutoRunnerEnabled()).toBe(false);
      setWaAutoRunnerEnabled(true);
      expect(isWaAutoRunnerEnabled()).toBe(true);

      expect(tryAcquireWorkerLease(1000, 12000)).toBe(true);
      expect(tryAcquireWorkerLease(5000, 12000)).toBe(false);
      expect(tryAcquireWorkerLease(14000, 12000)).toBe(true);

      const baseNow = Date.UTC(2026, 11, 5, 22, 0, 0);
      expect(getNextWorkerPollDelayMs(null, baseNow)).toBe(60000);
      expect(
        getNextWorkerPollDelayMs(new Date(baseNow + 5000).toISOString(), baseNow)
      ).toBe(15000);
      expect(
        getNextWorkerPollDelayMs(new Date(baseNow + 120000).toISOString(), baseNow)
      ).toBeLessThanOrEqual(30000);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
