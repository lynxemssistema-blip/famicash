import { describe, expect, it, vi } from 'vitest';
import htaccessRaw from '../../public/.htaccess?raw';
import evolutionAdminPhp from '../../public/api/evolution-admin.php?raw';
import evolutionCommonPhp from '../../public/api/evolution-common.php?raw';
import evolutionWebhookPhp from '../../public/api/evolution-webhook.php?raw';
import evolutionWorkerPhp from '../../public/api/evolution-worker.php?raw';
import trackClickPhp from '../../public/api/track-click.php?raw';
import migrationSql from '../../supabase/migrations/20261205_whatsapp_evolution_campaigns.sql?raw';
import {
  buildUniqueWhatsAppMessage,
  DEFAULT_DAILY_WA_LIMIT,
  FAMICASH_CREATIVES,
  HARD_MIN_WA_DELAY_SECONDS,
  isBlockedByMonthlyLimit,
  MAX_WA_DELAY_SECONDS,
  MIN_WA_DELAY_SECONDS,
  randomDelaySeconds,
  WA_BATCH_REST_EVERY,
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
  applyWorkerDeltasToOverview,
  getNextWorkerPollDelayMs,
  isWaAutoRunnerEnabled,
  setWaAutoRunnerEnabled,
  tryAcquireWorkerLease,
} from '../lib/waAutoRunner';
import type { EvolutionOverviewResponse } from '../services/evolutionService';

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
      expect(msg).toContain('PARAR');
      expect(msg).not.toContain('responda SAIR');
      expect(msg).toContain(`https://famicash.lynxems.com.br/r/code${i}`);
      expect(msg.length).toBeLessThanOrEqual(420);
      generated.add(msg);
    }
    expect(generated.size).toBe(20);
    expect(FAMICASH_CREATIVES.length).toBe(10);
  });

  it('keeps randomized send delays strictly inside Meta anti-ban pacing (90s to 210s)', () => {
    expect(HARD_MIN_WA_DELAY_SECONDS).toBe(60);
    expect(MIN_WA_DELAY_SECONDS).toBe(90);
    expect(MAX_WA_DELAY_SECONDS).toBe(210);
    expect(DEFAULT_DAILY_WA_LIMIT).toBe(60);
    expect(WA_BATCH_REST_EVERY).toBe(10);
    expect(randomDelaySeconds(90, 210, () => 0)).toBe(90);
    expect(randomDelaySeconds(90, 210, () => 0.99999)).toBe(210);
    for (let i = 0; i < 50; i++) {
      const delay = randomDelaySeconds();
      expect(delay).toBeGreaterThanOrEqual(90);
      expect(delay).toBeLessThanOrEqual(210);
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
    expect(evolutionAdminPhp).toContain('queue_action');
    expect(evolutionAdminPhp).toContain('pause_all');
    expect(evolutionAdminPhp).toContain('resume_all');
    expect(evolutionAdminPhp).toContain('stop_all');
    expect(evolutionAdminPhp).toContain('lockedPhones');
    expect(evolutionWorkerPhp).toContain('skipped_monthly_limit');
    expect(evolutionWorkerPhp).toContain('limit=1');
    expect(evolutionWorkerPhp).toContain('updatedDispatches');
    expect(evolutionWorkerPhp).toContain('updatedCampaigns');
    expect(evolutionWorkerPhp).toContain('dailyLimitReached');
    expect(evolutionWorkerPhp).toContain('outsideBusinessHours');
    expect(evolutionWebhookPhp).toContain('EVOLUTION_CRON_TOKEN');
    expect(evolutionWebhookPhp).toContain("'parar'");
    expect(evolutionWebhookPhp).toContain('opted_out');
    expect(evolutionWebhookPhp).not.toContain('sendText');
    expect(evolutionWebhookPhp).not.toContain('sendMedia');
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

  it('patches only the affected contact, dispatch and campaign in place without reloading', () => {
    const untouchedContact = {
      id: 'c-2',
      instance_name: 'Suporte Lynx',
      instance_display_name: 'Lynx EMS Sistema',
      phone: '553188888888',
      remote_jid: '553188888888@s.whatsapp.net',
      contact_name: 'Maria',
      profile_pic_url: null,
      opted_out: false,
      last_sent_at: null,
      last_sent_month: null,
      blocked_current_month: false,
      synced_at: '2026-12-05T18:00:00Z',
    };
    const untouchedDispatch = {
      id: 'd-2',
      campaign_id: 'camp-1',
      contact_id: 'c-2',
      instance_name: 'Suporte Lynx',
      instance_display_name: 'Lynx EMS Sistema',
      phone: '553188888888',
      contact_name: 'Maria',
      sent_month: '2026-12',
      tracking_code: 'code2',
      message_text: 'Oi Maria',
      creative_url: null,
      status: 'queued' as const,
      scheduled_for: '2026-12-05T23:05:00Z',
      sent_at: null,
      error_message: null,
      click_count: 0,
      first_clicked_at: null,
      last_clicked_at: null,
      registered_user_id: null,
      registered_at: null,
      funnel_stage: 'queued' as const,
      registered_user: null,
    };

    const overview: EvolutionOverviewResponse = {
      currentMonth: '2026-12',
      settings: {
        api_url: 'https://evo.lynxems.com.br',
        has_global_api_key: false,
        default_instance: 'Suporte Lynx',
        default_display_name: 'Lynx EMS Sistema',
        has_instance_token: true,
        min_delay_seconds: 90,
        max_delay_seconds: 210,
        daily_limit_per_instance: 60,
        cron_url_hint: null,
      },
      instances: [],
      contacts: [
        { ...untouchedContact, id: 'c-1', phone: '553199999999', contact_name: 'Edson' },
        untouchedContact,
      ],
      campaigns: [
        {
          id: 'camp-1',
          name: 'Campanha Teste',
          status: 'running',
          send_instance: 'Suporte Lynx',
          creative_path: null,
          min_delay_seconds: 90,
          max_delay_seconds: 210,
          include_optout_footer: true,
          scheduled_at: '2026-12-05T23:00:00Z',
          total_targets: 2,
          sent_count: 0,
          failed_count: 0,
          created_at: '2026-12-05T22:55:00Z',
        },
      ],
      dispatches: [
        { ...untouchedDispatch, id: 'd-1', contact_id: 'c-1', phone: '553199999999', contact_name: 'Edson' },
        untouchedDispatch,
      ],
    };

    const updated = applyWorkerDeltasToOverview(overview, {
      processed: 1,
      sent: 1,
      failed: 0,
      nextScheduledFor: '2026-12-05T23:05:00Z',
      updatedDispatches: [
        {
          id: 'd-1',
          campaign_id: 'camp-1',
          contact_id: 'c-1',
          phone: '553199999999',
          status: 'sent',
          sent_at: '2026-12-05T23:01:00Z',
          sent_month: '2026-12',
          error_message: null,
        },
      ],
      updatedCampaigns: [
        {
          id: 'camp-1',
          status: 'running',
          sent_count: 1,
          failed_count: 0,
        },
      ],
    });

    expect(updated.dispatches[0].status).toBe('sent');
    expect(updated.dispatches[0].funnel_stage).toBe('sent');
    expect(updated.dispatches[1]).toBe(untouchedDispatch);

    expect(updated.contacts[0].blocked_current_month).toBe(true);
    expect(updated.contacts[0].last_sent_month).toBe('2026-12');
    expect(updated.contacts[1]).toBe(untouchedContact);

    expect(updated.campaigns[0].sent_count).toBe(1);
    expect(updated.campaigns[0].status).toBe('running');
  });
});
