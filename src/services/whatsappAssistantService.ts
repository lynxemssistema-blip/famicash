import { supabase } from '../lib/supabase';
import type { PixKeyType, WhatsAppLinkStatus } from '../types/database';

async function getBearerHeaders(): Promise<Record<string, string>> {
  if (!supabase) {
    throw new Error('Autenticação Supabase indisponível neste modo.');
  }
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function callAssistantEndpoint<T>(body: Record<string, unknown>): Promise<T> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/whatsapp-assistant.php', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let payload: (T & { ok?: boolean; error?: string }) | null = null;
  try {
    payload = JSON.parse(text) as T & { ok?: boolean; error?: string };
  } catch {
    throw new Error('O módulo Assistente WhatsApp (/api/whatsapp-assistant.php) está disponível após publicar na Hostinger.');
  }
  if (!res.ok || payload?.error) {
    throw new Error(payload?.error || 'Falha na comunicação com o Assistente WhatsApp.');
  }
  return payload;
}

export async function getWhatsAppAssistantStatus(): Promise<WhatsAppLinkStatus> {
  const res = await callAssistantEndpoint<{ status: WhatsAppLinkStatus }>({
    action: 'get_status',
  });
  return res.status;
}

export async function startWhatsAppLink(params: {
  phone: string;
  sendOtpMessage?: boolean;
}): Promise<{
  status: WhatsAppLinkStatus;
  code: string;
  expires_at: string;
  wa_link: string;
  dispatched_via_evolution: boolean;
  dispatch_warning?: string;
}> {
  return callAssistantEndpoint({
    action: 'start_link',
    phone: params.phone,
    send_otp_message: Boolean(params.sendOtpMessage),
  });
}

export async function verifyWhatsAppCodeInApp(code: string): Promise<WhatsAppLinkStatus> {
  const res = await callAssistantEndpoint<{ status: WhatsAppLinkStatus }>({
    action: 'verify_code_in_app',
    code,
  });
  return res.status;
}

export async function updateWhatsAppPreferences(prefs: {
  enabled: boolean;
  default_space_type: 'personal' | 'group';
  default_group_id: string | null;
  alert_due_bills: boolean;
  alert_thermometer: boolean;
  alert_group_splits: boolean;
  alert_weekly_summary: boolean;
}): Promise<WhatsAppLinkStatus> {
  const res = await callAssistantEndpoint<{ status: WhatsAppLinkStatus }>({
    action: 'update_preferences',
    ...prefs,
  });
  return res.status;
}

export async function unlinkWhatsAppAssistant(): Promise<WhatsAppLinkStatus> {
  const res = await callAssistantEndpoint<{ status: WhatsAppLinkStatus }>({
    action: 'unlink',
  });
  return res.status;
}

export async function sendWhatsAppTestMessage(): Promise<WhatsAppLinkStatus> {
  const res = await callAssistantEndpoint<{ status: WhatsAppLinkStatus }>({
    action: 'send_test_message',
  });
  return res.status;
}

export async function notifyGroupSplitViaWhatsApp(params: {
  groupId: string;
  description: string;
  amount: number;
}): Promise<{ notified: number }> {
  return callAssistantEndpoint({
    action: 'notify_group_split',
    group_id: params.groupId,
    description: params.description,
    amount: params.amount,
  });
}

export interface PublicSplitSummaryResponse {
  ok: true;
  group: {
    name: string;
    group_mode: 'continuous' | 'event';
    event_date: string | null;
    invite_code: string;
  };
  total_split_expenses: number;
  expenses_count: number;
  expenses: Array<{
    id: string;
    description: string;
    amount: number;
    date: string;
    payer_name: string;
    participants_count: number;
  }>;
  member_balances: Array<{
    user_id: string;
    short_name: string;
    paid: number;
    share: number;
    net_balance: number;
    has_pix: boolean;
  }>;
  transfers: Array<{
    from_name: string;
    to_name: string;
    amount: number;
    to_pix_key_type: PixKeyType | null;
    to_pix_key: string | null;
    to_pix_city: string | null;
  }>;
}

export async function fetchPublicSplitSummary(token: string): Promise<PublicSplitSummaryResponse> {
  const res = await fetch(`/api/public-split.php?t=${encodeURIComponent(token)}`);
  const text = await res.text();
  let payload: (PublicSplitSummaryResponse & { error?: string }) | null = null;
  try {
    payload = JSON.parse(text) as PublicSplitSummaryResponse & { error?: string };
  } catch {
    throw new Error('Link público de rateio indisponível neste ambiente.');
  }
  if (!res.ok || payload?.error) {
    throw new Error(payload?.error || 'Não foi possível carregar este rateio.');
  }
  return payload;
}
