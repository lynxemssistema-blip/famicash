import { supabase } from '../lib/supabase';

export interface EvolutionSettingsSummary {
  api_url: string;
  has_global_api_key: boolean;
  default_instance: string;
  assistant_instance?: string;
  assistant_phone?: string;
  default_display_name: string;
  has_instance_token: boolean;
  min_delay_seconds: number;
  max_delay_seconds: number;
  daily_limit_per_instance: number;
  cron_url_hint: string | null;
  alerts_cron_url_hint?: string | null;
}

export interface EvolutionInstanceInfo {
  name: string;
  displayName: string;
  contactCount: number;
}

export interface WaContactRow {
  id: string;
  instance_name: string;
  instance_display_name: string;
  phone: string;
  remote_jid: string;
  contact_name: string;
  profile_pic_url: string | null;
  opted_out: boolean;
  last_sent_at: string | null;
  last_sent_month: string | null;
  blocked_current_month: boolean;
  synced_at: string;
}

export interface WaCampaignRow {
  id: string;
  name: string;
  status: 'draft' | 'scheduled' | 'running' | 'paused' | 'completed' | 'canceled';
  send_instance: string | null;
  creative_path: string | null;
  min_delay_seconds: number;
  max_delay_seconds: number;
  include_optout_footer: boolean;
  scheduled_at: string;
  total_targets: number;
  sent_count: number;
  failed_count: number;
  created_at: string;
}

export interface WaDispatchRow {
  id: string;
  campaign_id: string;
  contact_id: string | null;
  instance_name: string;
  instance_display_name: string;
  phone: string;
  contact_name: string;
  sent_month: string;
  tracking_code: string;
  message_text: string;
  creative_url: string | null;
  status: 'queued' | 'sending' | 'sent' | 'failed' | 'skipped_monthly_limit' | 'canceled';
  scheduled_for: string;
  sent_at: string | null;
  error_message: string | null;
  click_count: number;
  first_clicked_at: string | null;
  last_clicked_at: string | null;
  registered_user_id: string | null;
  registered_at: string | null;
  funnel_stage: 'queued' | 'sending' | 'sent' | 'failed' | 'canceled' | 'skipped_monthly_limit' | 'clicked' | 'free' | 'paid';
  registered_user: {
    full_name: string;
    email: string;
    plan_tier: string;
    group_plan_tier: string | null;
  } | null;
}

export interface EvolutionOverviewResponse {
  currentMonth: string;
  settings: EvolutionSettingsSummary;
  verified_assistant_users?: number;
  instances: EvolutionInstanceInfo[];
  contacts: WaContactRow[];
  campaigns: WaCampaignRow[];
  dispatches: WaDispatchRow[];
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  if (!supabase) {
    throw new Error('Autenticação Supabase indisponível neste modo.');
  }
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Sessão expirada. Entre novamente para acessar o módulo WhatsApp.');
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function callEvolutionEndpoint<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let payload: (T & { ok?: boolean; error?: string }) | null = null;
  try {
    payload = JSON.parse(text) as T & { ok?: boolean; error?: string };
  } catch {
    throw new Error('O módulo WhatsApp Evolution (/api/evolution-admin.php) está disponível após publicar na Hostinger.');
  }
  if (!res.ok || payload?.error) {
    throw new Error(payload?.error || 'Falha na comunicação com a Evolution API.');
  }
  return payload;
}

export async function getEvolutionOverview(): Promise<EvolutionOverviewResponse> {
  return callEvolutionEndpoint('/api/evolution-admin.php', { action: 'get_overview' });
}

export async function saveEvolutionSettings(params: {
  api_url: string;
  global_api_key?: string;
  default_instance: string;
  assistant_instance?: string;
  assistant_phone?: string;
  default_display_name: string;
  instance_token?: string;
  min_delay_seconds: number;
  max_delay_seconds: number;
  daily_limit_per_instance?: number;
}): Promise<void> {
  await callEvolutionEndpoint('/api/evolution-admin.php', {
    action: 'save_settings',
    ...params,
  });
}

export async function syncEvolutionContacts(): Promise<{
  totalSynced: number;
  instances: Array<{
    name: string;
    displayName: string;
    synced: number;
    status?: string;
    error?: string;
  }>;
}> {
  return callEvolutionEndpoint('/api/evolution-admin.php', { action: 'sync_contacts' });
}

export async function toggleContactOptOut(contactId: string, optedOut: boolean): Promise<void> {
  await callEvolutionEndpoint('/api/evolution-admin.php', {
    action: 'toggle_optout',
    contactId,
    optedOut,
  });
}

export async function createWhatsAppCampaign(params: {
  name: string;
  sendInstance?: string;
  creativePath?: string;
  customCreativeUrl?: string;
  scheduledAt?: string;
  minDelaySeconds: number;
  maxDelaySeconds: number;
  includeOptOutFooter: boolean;
  contactIds: string[];
}): Promise<{
  campaign: WaCampaignRow;
  queuedCount: number;
  skippedMonthly: number;
  skippedOptOut: number;
  sentMonth: string;
}> {
  return callEvolutionEndpoint('/api/evolution-admin.php', {
    action: 'create_campaign',
    ...params,
  });
}

export async function updateWhatsAppCampaignStatus(
  campaignId: string,
  op: 'pause' | 'resume' | 'cancel'
): Promise<void> {
  await callEvolutionEndpoint('/api/evolution-admin.php', {
    action: 'campaign_action',
    campaignId,
    op,
  });
}

export interface EvolutionWorkerDispatchDelta {
  id: string;
  campaign_id: string;
  contact_id: string | null;
  phone: string;
  status: WaDispatchRow['status'];
  scheduled_for?: string;
  sent_at: string | null;
  sent_month: string;
  error_message: string | null;
}

export interface EvolutionWorkerCampaignDelta {
  id: string;
  status: WaCampaignRow['status'];
  sent_count: number;
  failed_count: number;
}

export interface EvolutionWorkerStepResult {
  processed: number;
  sent: number;
  failed: number;
  nextScheduledFor: string | null;
  updatedDispatches?: EvolutionWorkerDispatchDelta[];
  updatedCampaigns?: EvolutionWorkerCampaignDelta[];
  cooldownRemainingSeconds?: number;
  dailyLimitReached?: boolean;
  outsideBusinessHours?: boolean;
}

export async function runWhatsAppQueueAction(
  op: 'pause_all' | 'resume_all' | 'stop_all'
): Promise<{ ok: boolean; op: string; canceledCampaignIds?: string[] }> {
  return callEvolutionEndpoint('/api/evolution-admin.php', {
    action: 'queue_action',
    op,
  });
}

export async function runEvolutionWorkerStep(): Promise<EvolutionWorkerStepResult> {
  return callEvolutionEndpoint('/api/evolution-worker.php', {});
}

export async function trackCampaignSignupRef(ref: string): Promise<void> {
  if (!supabase || !ref.trim()) return;
  try {
    await callEvolutionEndpoint('/api/track-signup.php', { ref: ref.trim() });
  } catch {
    // Non-blocking attribution telemetry
  }
}
