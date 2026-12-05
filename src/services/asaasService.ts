import { supabase } from '../lib/supabase';
import type { BillingPlanKey, GroupPlanTier, PlanStatus, PlanTier } from '../types/database';

export interface AsaasPixQrCode {
  encodedImage: string;
  payload: string;
  expirationDate: string;
}

export interface AsaasCheckoutResult {
  subscriptionId: string;
  paymentId: string;
  plan: BillingPlanKey;
  groupId?: string | null;
  value: number;
  billingType: 'PIX' | 'CREDIT_CARD';
  invoiceUrl: string;
  pixQrCode: AsaasPixQrCode | null;
}

export interface AsaasSubscriptionStatusResult {
  profile?: {
    plan_tier?: PlanTier;
    plan_status?: PlanStatus;
    plan_expires_at?: string | null;
    asaas_customer_id?: string | null;
    asaas_subscription_id?: string | null;
  };
  group?: {
    id: string;
    name: string;
    plan_tier?: GroupPlanTier;
    plan_status?: PlanStatus;
    plan_expires_at?: string | null;
    max_members?: number;
    asaas_subscription_id?: string | null;
  };
  latestPaymentStatus: string | null;
  invoiceUrl: string | null;
}

export interface AsaasSyncResult {
  balance: number | null;
  checkedCount: number;
  importedCount: number;
  skippedCount: number;
  totalImportedAmount: number;
  customerGroup: string;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  if (!supabase) {
    throw new Error('Autenticação Supabase indisponível neste modo.');
  }
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Sessão expirada. Entre novamente para continuar.');
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function callAsaasEndpoint<T>(url: string, body: Record<string, unknown>): Promise<T> {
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
    throw new Error('O serviço Asaas está disponível após publicar na Hostinger.');
  }
  if (!res.ok || payload?.error) {
    throw new Error(payload?.error || 'Falha na comunicação com o Asaas.');
  }
  return payload;
}

export async function syncCustomerToAsaas(params: {
  fullName?: string;
  cpfCnpj?: string;
  phone?: string;
} = {}): Promise<{ asaasCustomerId: string; groupName: string }> {
  return callAsaasEndpoint('/api/asaas-customer.php', {
    full_name: params.fullName ?? '',
    cpf_cnpj: params.cpfCnpj ?? '',
    phone: params.phone ?? '',
  });
}

export async function createAsaasSubscription(params: {
  plan: BillingPlanKey;
  billingType: 'PIX' | 'CREDIT_CARD';
  cpfCnpj: string;
  phone?: string;
  groupId?: string | null;
}): Promise<AsaasCheckoutResult> {
  return callAsaasEndpoint('/api/asaas-checkout.php', {
    ...params,
    groupId: params.groupId ?? undefined,
  });
}

export async function checkAsaasSubscriptionStatus(
  groupId?: string | null
): Promise<AsaasSubscriptionStatusResult> {
  return callAsaasEndpoint('/api/asaas-subscription.php', {
    action: 'status',
    groupId: groupId ?? undefined,
  });
}

export async function cancelAsaasSubscription(
  groupId?: string | null
): Promise<{ plan_status: string; groupId?: string }> {
  return callAsaasEndpoint('/api/asaas-subscription.php', {
    action: 'cancel',
    groupId: groupId ?? undefined,
  });
}

export async function syncAsaasReceivedPayments(params: {
  onlyFamicashGroup: boolean;
  targetGroupId?: string | null;
}): Promise<AsaasSyncResult> {
  return callAsaasEndpoint('/api/asaas-sync.php', params);
}
