import type {
  AuditLog,
  BankAccount,
  BankStatement,
  FamilyGroup,
  Goal,
  Profile,
  ScheduledItem,
  Transaction,
  UserGroupMembership,
} from '../types/database';

export const LEGAL_TERMS_VERSION = '2026-12-05';
export const DPO_CONTACT_EMAIL = 'suporte@lynxems.com.br';
export const CONTROLLER_NAME = 'FamiCash / Sistema Lynx EMS';

export interface LgpdDataExportPayload {
  schema_version: 'lgpd-art18-v1';
  exported_at: string;
  controller: string;
  dpo_contact: string;
  terms_version: string;
  holder: {
    id: string;
    full_name: string;
    email: string;
    phone?: string | null;
    pix_key_type?: Profile['pix_key_type'];
    pix_key?: string | null;
    pix_city?: string | null;
    monthly_budget_limit: number;
    plan_tier?: Profile['plan_tier'];
    plan_status?: Profile['plan_status'];
    plan_expires_at?: string | null;
    privacy_accepted_at?: string | null;
    terms_version?: string | null;
    created_at: string;
  };
  groups: Array<{
    group_id: string;
    name: string;
    space_kind: FamilyGroup['space_kind'];
    role: string;
    joined_at: string;
  }>;
  transactions: Transaction[];
  bank_accounts: BankAccount[];
  bank_statements: BankStatement[];
  scheduled_items: ScheduledItem[];
  goals: Goal[];
  audit_logs: AuditLog[];
}

export function buildLgpdExportPayload(params: {
  profile: Profile;
  memberships: UserGroupMembership[];
  transactions: Transaction[];
  bankAccounts: BankAccount[];
  bankStatements: BankStatement[];
  scheduledItems: ScheduledItem[];
  goals: Goal[];
  auditLogs: AuditLog[];
}): LgpdDataExportPayload {
  const { profile } = params;
  return {
    schema_version: 'lgpd-art18-v1',
    exported_at: new Date().toISOString(),
    controller: CONTROLLER_NAME,
    dpo_contact: DPO_CONTACT_EMAIL,
    terms_version: profile.terms_version ?? LEGAL_TERMS_VERSION,
    holder: {
      id: profile.id,
      full_name: profile.full_name,
      email: profile.email,
      phone: profile.phone ?? null,
      pix_key_type: profile.pix_key_type ?? null,
      pix_key: profile.pix_key ?? null,
      pix_city: profile.pix_city ?? null,
      monthly_budget_limit: profile.monthly_budget_limit,
      plan_tier: profile.plan_tier,
      plan_status: profile.plan_status,
      plan_expires_at: profile.plan_expires_at ?? null,
      privacy_accepted_at: profile.privacy_accepted_at ?? null,
      terms_version: profile.terms_version ?? null,
      created_at: profile.created_at,
    },
    groups: params.memberships.map(({ group, membership }) => ({
      group_id: group.id,
      name: group.name,
      space_kind: group.space_kind ?? 'group',
      role: membership.role,
      joined_at: membership.joined_at,
    })),
    transactions: params.transactions,
    bank_accounts: params.bankAccounts,
    bank_statements: params.bankStatements,
    scheduled_items: params.scheduledItems,
    goals: params.goals,
    audit_logs: params.auditLogs,
  };
}

export function downloadLgpdJsonExport(payload: LgpdDataExportPayload): void {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const link = document.createElement('a');
  link.href = url;
  link.download = `famicash-meus-dados-lgpd-${dateStamp}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
