import { buildTransactionFingerprint } from '../lib/bankStatement';
import { dataUrlToBlob } from '../lib/imageCompress';
import { buildLgpdExportPayload, LEGAL_TERMS_VERSION } from '../lib/lgpd';
import { normalizeBrPhoneE164 } from '../lib/phone';
import { supabase } from '../lib/supabase';

const MINIMAL_PROFILE_COLUMNS = 'id, full_name, avatar_url, phone, pix_key_type, pix_key, pix_city, created_at';

function mapMinimalProfile(raw: unknown): Profile | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!r.id) return null;
  return {
    id: String(r.id),
    full_name: String(r.full_name ?? ''),
    email: '',
    phone: r.phone ? String(r.phone) : null,
    pix_key_type: (r.pix_key_type as PixKeyType) ?? null,
    pix_key: r.pix_key ? String(r.pix_key) : null,
    pix_city: r.pix_city ? String(r.pix_city) : null,
    avatar_url: r.avatar_url ? String(r.avatar_url) : null,
    monthly_budget_limit: 0,
    created_at: String(r.created_at ?? ''),
  };
}

const receiptUrlCache = new Map<string, { url: string; expiresAt: number }>();
const RECEIPT_CACHE_TTL_MS = 50 * 60 * 1000;
const HIDDEN_CATEGORIES_STORAGE_KEY = 'famicash_hidden_cats_v1';

function readScopedHiddenCategories(userId: string, groupId: string | null): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HIDDEN_CATEGORIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, string[]>;
    const key = groupId ? `group:${groupId}` : `personal:${userId}`;
    return Array.isArray(parsed[key]) ? Array.from(new Set(parsed[key].map(String))) : [];
  } catch {
    return [];
  }
}

function writeScopedHiddenCategories(userId: string, groupId: string | null, ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(HIDDEN_CATEGORIES_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
    const key = groupId ? `group:${groupId}` : `personal:${userId}`;
    parsed[key] = ids;
    window.localStorage.setItem(HIDDEN_CATEGORIES_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // ignore storage quota errors
  }
}

function resolveHiddenCategoryIds(value: unknown, userId: string, groupId: string | null): string[] {
  if (Array.isArray(value)) {
    return Array.from(new Set(value.map(String)));
  }
  return readScopedHiddenCategories(userId, groupId);
}

function mapProfileRecord(raw: Record<string, unknown>, fallbackUserId: string): Profile {
  return {
    ...(raw as unknown as Profile),
    phone: raw.phone ? String(raw.phone) : null,
    pix_key_type: (raw.pix_key_type as PixKeyType) ?? null,
    pix_key: raw.pix_key ? String(raw.pix_key) : null,
    pix_city: raw.pix_city ? String(raw.pix_city) : null,
    monthly_budget_limit: Number(raw.monthly_budget_limit ?? 0),
    hidden_category_ids: resolveHiddenCategoryIds(raw.hidden_category_ids, fallbackUserId, null),
    plan_tier: ((raw.plan_tier as PlanTier) ?? 'free'),
    plan_status: ((raw.plan_status as PlanStatus) ?? 'active'),
    plan_expires_at: raw.plan_expires_at ? String(raw.plan_expires_at) : null,
    asaas_customer_id: raw.asaas_customer_id ? String(raw.asaas_customer_id) : null,
    asaas_subscription_id: raw.asaas_subscription_id ? String(raw.asaas_subscription_id) : null,
    privacy_accepted_at: raw.privacy_accepted_at ? String(raw.privacy_accepted_at) : null,
    terms_version: raw.terms_version ? String(raw.terms_version) : null,
  };
}
import type {
  AuditLog,
  BankAccount,
  BankAccountInput,
  BankStatement,
  BankStatementInput,
  BudgetBucket,
  Category,
  CategoryBudget,
  CategoryBudgetInput,
  FamilyGroup,
  FamilyMember,
  FamilyMemberWithProfile,
  Goal,
  GoalContribution,
  GoalContributionWithProfile,
  GoalInput,
  GoalWithContributions,
  GroupMode,
  GroupPlanTier,
  GroupSettlement,
  GroupSettlementInput,
  InvestmentProductId,
  InvestmentSimulation,
  InvestmentSimulationInput,
  InvestmentTermUnit,
  MonthPeriod,
  PixKeyType,
  PlanStatus,
  PlanTier,
  Profile,
  ScheduledItem,
  ScheduledItemInput,
  SpaceKind,
  SplitMode,
  Transaction,
  TransactionInput,
  TransactionSource,
  TransactionSplit,
  TransactionSplitInput,
  TransactionType,
  TransactionWithRelations,
  UserGroupMembership,
} from '../types/database';
import type { AuthUser, DataService, GroupAccessUpdate, UserAccessUpdate } from './dataService';

function mapGroupRecord(
  rawGroup: Record<string, unknown>,
  fallbackUserId = ''
): FamilyGroup {
  const spaceKind = (rawGroup.space_kind as SpaceKind) ?? 'group';
  return {
    id: String(rawGroup.id),
    name: String(rawGroup.name ?? ''),
    invite_code: String(rawGroup.invite_code ?? ''),
    owner_id: String(rawGroup.owner_id ?? ''),
    monthly_budget_limit: Number(rawGroup.monthly_budget_limit ?? 0),
    space_kind: spaceKind,
    group_mode: ((rawGroup.group_mode as GroupMode) ?? 'continuous'),
    event_date: rawGroup.event_date ? String(rawGroup.event_date) : null,
    public_split_token: rawGroup.public_split_token ? String(rawGroup.public_split_token) : null,
    hidden_category_ids: resolveHiddenCategoryIds(
      rawGroup.hidden_category_ids,
      fallbackUserId,
      String(rawGroup.id)
    ),
    plan_tier: ((rawGroup.plan_tier as GroupPlanTier) ?? 'free'),
    plan_status: ((rawGroup.plan_status as PlanStatus) ?? 'active'),
    plan_expires_at: rawGroup.plan_expires_at ? String(rawGroup.plan_expires_at) : null,
    max_members:
      rawGroup.max_members !== null && rawGroup.max_members !== undefined
        ? Number(rawGroup.max_members)
        : 2,
    asaas_subscription_id: rawGroup.asaas_subscription_id
      ? String(rawGroup.asaas_subscription_id)
      : null,
    created_at: String(rawGroup.created_at ?? ''),
  };
}

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase não está configurado neste ambiente.');
  }
  return supabase;
}

function translateError(error: unknown, fallback = 'Ocorreu um erro inesperado.'): Error {
  if (error && typeof error === 'object') {
    const errObj = error as { code?: string; message?: string };
    const msg = errObj.message || '';
    const code = errObj.code || '';
    if (code === '23505' || msg.includes('duplicate key value')) {
      return new Error('Alguns lançamentos já constam no banco de dados (duplicados).');
    }
    if (msg.includes('Invalid login credentials')) {
      return new Error('E-mail ou senha incorretos.');
    }
    if (msg.includes('User already registered')) {
      return new Error('Este e-mail já está cadastrado.');
    }
    if (msg.includes('Password should be at least')) {
      return new Error('A senha deve ter pelo menos 6 caracteres.');
    }
    if (msg.includes('Email not confirmed')) {
      return new Error('Confirme seu e-mail antes de entrar.');
    }
    if (msg.includes('row-level security')) {
      return new Error('Você não tem permissão para realizar esta operação.');
    }
    return new Error(msg || fallback);
  }
  return new Error(fallback);
}

function getMonthDateBounds(period: MonthPeriod): { start: string; end: string } {
  const start = `${period.year}-${String(period.month).padStart(2, '0')}-01`;
  const lastDay = new Date(period.year, period.month, 0).getDate();
  const end = `${period.year}-${String(period.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
}

function mapTransactionRecord(row: Record<string, unknown>): Transaction {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    group_id: row.group_id ? String(row.group_id) : null,
    category_id: row.category_id ? String(row.category_id) : null,
    type: row.type as TransactionType,
    amount: Number(row.amount),
    description: String(row.description),
    transaction_date: String(row.transaction_date),
    receipt_path: row.receipt_path ? String(row.receipt_path) : null,
    reconciled: Boolean(row.reconciled),
    reconciled_at: row.reconciled_at ? String(row.reconciled_at) : null,
    bank_statement_id: row.bank_statement_id ? String(row.bank_statement_id) : null,
    bank_account_id: row.bank_account_id ? String(row.bank_account_id) : null,
    scheduled_item_id: row.scheduled_item_id ? String(row.scheduled_item_id) : null,
    bank_name: row.bank_name ? String(row.bank_name) : null,
    external_id: row.external_id ? String(row.external_id) : null,
    paid_by_user_id: row.paid_by_user_id ? String(row.paid_by_user_id) : null,
    split_mode: (row.split_mode as SplitMode) ?? 'none',
    is_settlement: Boolean(row.is_settlement),
    installment_group_id: row.installment_group_id ? String(row.installment_group_id) : null,
    installment_index:
      row.installment_index !== null && row.installment_index !== undefined
        ? Number(row.installment_index)
        : null,
    installment_total:
      row.installment_total !== null && row.installment_total !== undefined
        ? Number(row.installment_total)
        : null,
    counterparty_name: row.counterparty_name ? String(row.counterparty_name) : null,
    counterparty_document: row.counterparty_document ? String(row.counterparty_document) : null,
    counterparty_bank: row.counterparty_bank ? String(row.counterparty_bank) : null,
    payment_method: row.payment_method ? String(row.payment_method) : null,
    statement_details: row.statement_details ? String(row.statement_details) : null,
    source: (row.source as TransactionSource) ?? 'app',
    source_transcript: row.source_transcript ? String(row.source_transcript) : null,
    created_at: String(row.created_at),
  };
}

function mapTransactionWithRelations(row: Record<string, unknown>): TransactionWithRelations {
  const rawSplits = Array.isArray(row.splits) ? (row.splits as Array<Record<string, unknown>>) : undefined;
  return {
    ...mapTransactionRecord(row),
    author: mapMinimalProfile(row.author),
    payer: row.payer ? mapMinimalProfile(row.payer) : null,
    category: (row.category as Category | null) ?? null,
    splits: rawSplits?.map((s) => ({
      id: String(s.id),
      transaction_id: String(s.transaction_id),
      group_id: String(s.group_id),
      user_id: String(s.user_id),
      share_amount: Number(s.share_amount ?? 0),
      share_weight: s.share_weight !== null && s.share_weight !== undefined ? Number(s.share_weight) : null,
      share_percent: s.share_percent !== null && s.share_percent !== undefined ? Number(s.share_percent) : null,
      created_at: String(s.created_at ?? ''),
    })),
  };
}

function mapBankAccountRow(row: Record<string, unknown>): BankAccount {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    group_id: row.group_id ? String(row.group_id) : null,
    bank_name: String(row.bank_name),
    account_type: (row.account_type as BankAccount['account_type']) ?? 'checking',
    account_number: String(row.account_number ?? ''),
    branch: String(row.branch ?? ''),
    nickname: String(row.nickname ?? ''),
    current_balance: Number(row.current_balance ?? 0),
    credit_limit: Number(row.credit_limit ?? 0),
    closing_day: row.closing_day !== null && row.closing_day !== undefined ? Number(row.closing_day) : null,
    due_day: row.due_day !== null && row.due_day !== undefined ? Number(row.due_day) : null,
    created_at: String(row.created_at),
  };
}

function mapBankStatementRow(row: Record<string, unknown>): BankStatement {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    group_id: row.group_id ? String(row.group_id) : null,
    bank_account_id: row.bank_account_id ? String(row.bank_account_id) : null,
    bank_name: String(row.bank_name),
    account_type: (row.account_type as BankStatement['account_type']) ?? 'checking',
    account_number: String(row.account_number ?? ''),
    file_name: String(row.file_name ?? ''),
    file_format: (row.file_format as BankStatement['file_format']) ?? 'csv',
    period_start: row.period_start ? String(row.period_start) : null,
    period_end: row.period_end ? String(row.period_end) : null,
    opening_balance:
      row.opening_balance !== null && row.opening_balance !== undefined ? Number(row.opening_balance) : null,
    closing_balance:
      row.closing_balance !== null && row.closing_balance !== undefined ? Number(row.closing_balance) : null,
    total_income: Number(row.total_income ?? 0),
    total_expense: Number(row.total_expense ?? 0),
    imported_count: Number(row.imported_count ?? 0),
    reconciled_count: Number(row.reconciled_count ?? 0),
    created_at: String(row.created_at),
  };
}

function mapScheduledItemRow(row: Record<string, unknown>): ScheduledItem {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    group_id: row.group_id ? String(row.group_id) : null,
    bank_account_id: row.bank_account_id ? String(row.bank_account_id) : null,
    category_id: row.category_id ? String(row.category_id) : null,
    kind: (row.kind as ScheduledItem['kind']) ?? 'recurring',
    type: (row.type as TransactionType) ?? 'expense',
    title: String(row.title),
    amount: Number(row.amount ?? 0),
    total_installments:
      row.total_installments !== null && row.total_installments !== undefined
        ? Number(row.total_installments)
        : null,
    paid_installments: Number(row.paid_installments ?? 0),
    due_day: row.due_day !== null && row.due_day !== undefined ? Number(row.due_day) : null,
    next_due_date: String(row.next_due_date),
    last_paid_date: row.last_paid_date ? String(row.last_paid_date) : null,
    status: (row.status as ScheduledItem['status']) ?? 'active',
    notes: String(row.notes ?? ''),
    created_at: String(row.created_at),
  };
}

export const supabaseService: DataService = {
  async getCurrentUser(): Promise<AuthUser | null> {
    const client = requireClient();
    const { data: sessionData } = await client.auth.getSession();
    if (!sessionData.session) return null;
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) {
      const status = typeof error?.status === 'number' ? error.status : 0;
      const msg = (error?.message ?? '').toLowerCase();
      const isInvalidAuth =
        status === 400 ||
        status === 401 ||
        status === 403 ||
        msg.includes('user from sub claim') ||
        msg.includes('session_not_found') ||
        msg.includes('invalid jwt');
      if (isInvalidAuth) {
        await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
      }
      return null;
    }
    return { id: data.user.id, email: data.user.email ?? '' };
  },

  async signInWithPassword(email: string, password: string): Promise<AuthUser> {
    const client = requireClient();
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw translateError(error, 'Não foi possível entrar.');
    if (!data.user) throw new Error('Usuário não encontrado.');
    return { id: data.user.id, email: data.user.email ?? email };
  },

  async signUp(email: string, password: string, fullName: string, phone: string) {
    const client = requireClient();
    const normalizedPhone = normalizeBrPhoneE164(phone);
    if (!normalizedPhone) {
      throw new Error('Informe um número de telefone/WhatsApp válido com DDD.');
    }
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName.trim(),
          phone: normalizedPhone,
          terms_version: LEGAL_TERMS_VERSION,
          privacy_accepted_at: new Date().toISOString(),
        },
      },
    });
    if (error) {
      if (/already registered|already exists|already been registered/i.test(error.message ?? '')) {
        return { user: null, needsEmailConfirmation: false, alreadyRegistered: true };
      }
      throw translateError(error, 'Não foi possível criar sua conta.');
    }
    // Supabase returns a user without session and empty identities when email confirmation is enabled for an existing account
    if (
      data.user &&
      !data.session &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    ) {
      return { user: null, needsEmailConfirmation: false, alreadyRegistered: true };
    }
    const user = data.user ? { id: data.user.id, email: data.user.email ?? email } : null;
    const needsEmailConfirmation = Boolean(data.user && !data.session);
    return { user, needsEmailConfirmation, alreadyRegistered: false };
  },

  async requestTemporaryPassword(email: string): Promise<{ message: string; demoTempPassword?: string }> {
    const res = await fetch('/api/recover-password.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });

    const text = await res.text();
    let payload: { ok?: boolean; message?: string; error?: string } | null = null;
    try {
      payload = JSON.parse(text) as { ok?: boolean; message?: string; error?: string };
    } catch {
      throw new Error(
        'O serviço de recuperação por e-mail (/api/recover-password.php) está disponível no servidor Hostinger.'
      );
    }

    if (!res.ok || payload?.error) {
      throw new Error(payload?.error || 'Não foi possível enviar a senha temporária.');
    }

    return {
      message:
        payload?.message ||
        'Se este e-mail estiver cadastrado, enviamos uma senha temporária para você entrar.',
    };
  },

  async completePasswordChange(userId: string, newPassword: string): Promise<Profile> {
    const client = requireClient();
    const { error: authErr } = await client.auth.updateUser({ password: newPassword });
    if (authErr) throw translateError(authErr, 'Não foi possível atualizar a senha.');

    const { data, error } = await client
      .from('profiles')
      .update({ must_change_password: false })
      .eq('id', userId)
      .select('*')
      .single();

    if (error) throw translateError(error, 'Senha alterada, mas erro ao atualizar perfil.');

    await this.recordAuditLog({
      userId,
      actorEmail: data.email,
      actorName: data.full_name,
      action: 'password_changed',
      entityType: 'auth',
      entityId: userId,
      summary: 'Alterou a senha de acesso da conta',
    }).catch(() => undefined);

    return mapProfileRecord(data as Record<string, unknown>, userId);
  },

  async signOut(): Promise<void> {
    const client = requireClient();
    const { error } = await client.auth.signOut();
    if (error) throw translateError(error);
  },

  onAuthStateChange(callback: (user: AuthUser | null) => void): () => void {
    const client = requireClient();
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return;
      if (session?.user) {
        callback({ id: session.user.id, email: session.user.email ?? '' });
      } else {
        callback(null);
      }
    });
    return () => data.subscription.unsubscribe();
  },

  async getProfile(userId: string): Promise<Profile> {
    const client = requireClient();
    const { data, error } = await client
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();
    if (error) throw translateError(error, 'Erro ao carregar perfil.');
    return mapProfileRecord(data as Record<string, unknown>, userId);
  },

  async updateProfile(userId, updates): Promise<Profile> {
    const client = requireClient();
    const { data, error } = await client
      .from('profiles')
      .update(updates)
      .eq('id', userId)
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao atualizar perfil.');
    return mapProfileRecord(data as Record<string, unknown>, userId);
  },

  async setUserPlanTier(targetUserId: string, planTier: PlanTier): Promise<Profile> {
    return this.updateUserAccessBySuperAdmin(targetUserId, {
      plan_tier: planTier,
      plan_status: 'active',
      plan_expires_at: null,
    });
  },

  async updateUserAccessBySuperAdmin(targetUserId: string, access: UserAccessUpdate): Promise<Profile> {
    const client = requireClient();
    const { data, error } = await client
      .from('profiles')
      .update({
        plan_tier: access.plan_tier,
        plan_status: access.plan_status,
        plan_expires_at: access.plan_expires_at,
      })
      .eq('id', targetUserId)
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao atualizar acesso do usuário.');
    return mapProfileRecord(data as Record<string, unknown>, targetUserId);
  },

  async updateGroupAccessBySuperAdmin(groupId: string, access: GroupAccessUpdate): Promise<FamilyGroup> {
    const client = requireClient();
    const { data, error } = await client
      .from('family_groups')
      .update({
        plan_tier: access.plan_tier,
        plan_status: access.plan_status,
        max_members: Math.max(1, Math.round(access.max_members)),
        plan_expires_at: access.plan_expires_at,
      })
      .eq('id', groupId)
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao atualizar pacote e validade do grupo.');
    return mapGroupRecord(data as Record<string, unknown>);
  },

  async getAllGroupsForSuperAdmin(userId: string): Promise<UserGroupMembership[]> {
    const client = requireClient();
    const [groupsRes, membersRes] = await Promise.all([
      client.from('family_groups').select('*').order('created_at', { ascending: true }),
      client.from('family_members').select('*').eq('user_id', userId),
    ]);
    if (groupsRes.error) throw translateError(groupsRes.error, 'Erro ao carregar grupos.');

    const memberMap = new Map<string, FamilyMember>();
    for (const m of membersRes.data ?? []) {
      memberMap.set(String(m.group_id), m as FamilyMember);
    }

    return (groupsRes.data ?? [])
      .filter((rawGroup) => {
        const sk = ((rawGroup as Record<string, unknown>).space_kind as SpaceKind) ?? 'group';
        return sk === 'group' || String(rawGroup.owner_id) === userId;
      })
      .map((rawGroup) => {
        const group = mapGroupRecord(rawGroup as Record<string, unknown>, userId);
        const existing = memberMap.get(group.id);
        const membership: FamilyMember = existing ?? {
          id: `super-admin-${group.id}`,
          group_id: group.id,
          user_id: userId,
          role: 'admin',
          can_view_group_balance: true,
          joined_at: group.created_at,
        };
        return { group, membership };
      });
  },

  async getAllProfilesForSuperAdmin(): Promise<Profile[]> {
    const client = requireClient();
    const { data, error } = await client
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw translateError(error, 'Erro ao carregar usuários.');
    return (data ?? []).map((p) => mapProfileRecord(p as Record<string, unknown>, String(p.id)));
  },

  async recordAuditLog(input): Promise<void> {
    const client = requireClient();
    await client.from('audit_logs').insert({
      user_id: input.userId,
      actor_email: input.actorEmail ?? '',
      actor_name: input.actorName ?? '',
      group_id: input.groupId ?? null,
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      summary: input.summary,
      metadata: input.metadata ?? {},
    });
  },

  async getAuditLogs(limit = 100): Promise<AuditLog[]> {
    const client = requireClient();
    const { data, error } = await client
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw translateError(error, 'Erro ao carregar histórico de atividades.');
    return (data ?? []) as AuditLog[];
  },

  async getUserGroups(userId: string): Promise<UserGroupMembership[]> {
    const client = requireClient();
    const { data, error } = await client
      .from('family_members')
      .select('*, family_groups(*)')
      .eq('user_id', userId)
      .order('joined_at', { ascending: true });

    if (error) throw translateError(error, 'Erro ao carregar grupos familiares.');

    return (data ?? [])
      .filter((row: Record<string, unknown>) => {
        const rawGroup = row.family_groups as FamilyGroup | null;
        if (!rawGroup) return false;
        const sk = ((rawGroup as unknown as Record<string, unknown>).space_kind as SpaceKind) ?? 'group';
        return sk === 'group' || rawGroup.owner_id === userId;
      })
      .map((row: Record<string, unknown>) => {
        const rawGroup = row.family_groups as FamilyGroup;
        const membership: FamilyMember = {
          id: String(row.id),
          group_id: String(row.group_id),
          user_id: String(row.user_id),
          role: row.role as FamilyMember['role'],
          can_view_group_balance: Boolean(row.can_view_group_balance),
          joined_at: String(row.joined_at),
        };
        const group = mapGroupRecord(rawGroup as unknown as Record<string, unknown>, userId);
        return { group, membership };
      });
  },

  async createGroup(
    userId: string,
    name: string,
    monthlyBudgetLimit: number,
    spaceKind: SpaceKind = 'group',
    groupMode: GroupMode = 'continuous',
    eventDate: string | null = null
  ): Promise<UserGroupMembership> {
    const client = requireClient();
    let res = await client
      .from('family_groups')
      .insert({
        name: name.trim(),
        owner_id: userId,
        monthly_budget_limit: monthlyBudgetLimit,
        space_kind: spaceKind,
        group_mode: spaceKind === 'group' ? groupMode : 'continuous',
        event_date: spaceKind === 'group' && groupMode === 'event' ? eventDate || null : null,
      })
      .select('*')
      .single();

    if (res.error) {
      const code = (res.error as { code?: string }).code ?? '';
      const msg = res.error.message ?? '';
      const isMissingCol = code === '42703' || code === 'PGRST204' || msg.includes('space_kind');
      if (isMissingCol) {
        if (spaceKind === 'personal') {
          throw new Error(
            'Execute a migração SQL 20261205_multi_accounts_spaces.sql no Supabase para habilitar múltiplas contas individuais.'
          );
        }
        res = await client
          .from('family_groups')
          .insert({
            name: name.trim(),
            owner_id: userId,
            monthly_budget_limit: monthlyBudgetLimit,
          })
          .select('*')
          .single();
      }
    }

    const { data: group, error } = res;
    if (error || !group) {
      throw translateError(
        error,
        spaceKind === 'personal'
          ? 'Não foi possível criar a conta individual.'
          : 'Não foi possível criar o grupo.'
      );
    }

    // Trigger on_family_group_created already inserts the admin membership
    const { data: membership, error: memberError } = await client
      .from('family_members')
      .select('*')
      .eq('group_id', group.id)
      .eq('user_id', userId)
      .single();

    if (memberError) throw translateError(memberError, 'Espaço criado, mas erro ao carregar permissão.');

    return {
      group: mapGroupRecord(group as unknown as Record<string, unknown>, userId),
      membership,
    };
  },

  async joinGroupByCode(_userId: string, inviteCode: string): Promise<string> {
    const client = requireClient();
    const { data, error } = await client.rpc('join_group_by_invite_code', {
      p_invite_code: inviteCode.trim().toUpperCase(),
    });
    if (error) throw translateError(error, 'Código de convite inválido.');
    return String(data);
  },

  async updateGroup(groupId: string, updates): Promise<FamilyGroup> {
    const client = requireClient();
    const { data, error } = await client
      .from('family_groups')
      .update(updates)
      .eq('id', groupId)
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao atualizar grupo.');
    return mapGroupRecord(data as unknown as Record<string, unknown>);
  },

  async regenerateInviteCode(groupId: string): Promise<string> {
    const client = requireClient();
    const { data, error } = await client.rpc('regenerate_invite_code', {
      p_group_id: groupId,
    });
    if (error) throw translateError(error, 'Não foi possível gerar novo código.');
    return String(data);
  },

  async rotatePublicSplitToken(groupId: string): Promise<string> {
    const client = requireClient();
    const { data, error } = await client.rpc('rotate_public_split_token', {
      p_group_id: groupId,
    });
    if (error) throw translateError(error, 'Não foi possível gerar link público do rateio.');
    return String(data);
  },

  async getGroupMembers(groupId: string): Promise<FamilyMemberWithProfile[]> {
    const client = requireClient();
    const { data, error } = await client
      .from('family_members')
      .select(`*, profiles(${MINIMAL_PROFILE_COLUMNS})`)
      .eq('group_id', groupId)
      .order('joined_at', { ascending: true });

    if (error) throw translateError(error, 'Erro ao carregar membros do grupo.');

    return (data ?? []).map((row: Record<string, unknown>) => {
      const minimal = mapMinimalProfile(row.profiles);
      return {
        id: String(row.id),
        group_id: String(row.group_id),
        user_id: String(row.user_id),
        role: row.role as FamilyMember['role'],
        can_view_group_balance: Boolean(row.can_view_group_balance),
        joined_at: String(row.joined_at),
        profile: minimal ?? {
          id: String(row.user_id),
          full_name: 'Integrante',
          email: '',
          avatar_url: null,
          monthly_budget_limit: 0,
          created_at: String(row.joined_at ?? ''),
        },
      };
    });
  },

  async updateMemberPermission(memberId: string, canViewGroupBalance: boolean): Promise<void> {
    const client = requireClient();
    const { error } = await client
      .from('family_members')
      .update({ can_view_group_balance: canViewGroupBalance })
      .eq('id', memberId);
    if (error) throw translateError(error, 'Erro ao atualizar permissão do membro.');
  },

  async removeMember(memberId: string): Promise<void> {
    const client = requireClient();
    const { error } = await client.from('family_members').delete().eq('id', memberId);
    if (error) throw translateError(error, 'Erro ao remover membro.');
  },

  async getCategories(userId: string, groupId: string | null): Promise<Category[]> {
    const client = requireClient();
    let query = client.from('categories').select('*');

    if (groupId) {
      query = query.or(`and(group_id.is.null,user_id.is.null),group_id.eq.${groupId}`);
    } else {
      query = query.or(`and(group_id.is.null,user_id.is.null),and(group_id.is.null,user_id.eq.${userId})`);
    }

    const { data, error } = await query.order('name', { ascending: true });
    if (error) throw translateError(error, 'Erro ao carregar categorias.');
    return (data ?? []) as Category[];
  },

  async createCategory(
    userId: string,
    groupId: string | null,
    name: string,
    type: TransactionType,
    icon: string
  ): Promise<Category> {
    const client = requireClient();
    const { data, error } = await client
      .from('categories')
      .insert({
        user_id: groupId ? null : userId,
        group_id: groupId,
        name: name.trim(),
        type,
        icon,
      })
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao criar categoria.');
    return data as Category;
  },

  async deleteCategory(categoryId: string): Promise<void> {
    const client = requireClient();
    const { error } = await client.from('categories').delete().eq('id', categoryId);
    if (error) throw translateError(error, 'Erro ao excluir categoria.');
  },

  async updateHiddenCategories(
    userId: string,
    groupId: string | null,
    hiddenIds: string[]
  ): Promise<string[]> {
    const clean = Array.from(new Set(hiddenIds.map((id) => id.trim()).filter(Boolean)));
    writeScopedHiddenCategories(userId, groupId, clean);

    const client = requireClient();
    const table = groupId ? 'family_groups' : 'profiles';
    const targetId = groupId ?? userId;
    const { error } = await client
      .from(table)
      .update({ hidden_category_ids: clean })
      .eq('id', targetId);

    if (error) {
      const code = (error as { code?: string }).code ?? '';
      const msg = error.message ?? '';
      const isMissingCol =
        code === '42703' || code === 'PGRST204' || msg.includes('hidden_category_ids');
      if (!isMissingCol) {
        throw translateError(error, 'Erro ao salvar preferências de categorias.');
      }
    }

    return clean;
  },

  async getTransactions(
    userId: string,
    groupId: string | null,
    period: MonthPeriod
  ): Promise<TransactionWithRelations[]> {
    const client = requireClient();
    const { start, end } = getMonthDateBounds(period);

    let query = client
      .from('transactions')
      .select(`*, author:profiles!transactions_user_id_fkey(${MINIMAL_PROFILE_COLUMNS}), category:categories(*), splits:transaction_splits(*)`)
      .gte('transaction_date', start)
      .lte('transaction_date', end)
      .order('transaction_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (groupId) {
      query = query.eq('group_id', groupId);
    } else {
      query = query.is('group_id', null).eq('user_id', userId);
    }

    const { data, error } = await query;
    if (error) throw translateError(error, 'Erro ao carregar lançamentos.');

    return (data ?? []).map((row) => mapTransactionWithRelations(row as Record<string, unknown>));
  },

  async getTransactionsByDateRange(
    userId: string,
    groupId: string | null,
    startDate: string,
    endDate: string
  ): Promise<TransactionWithRelations[]> {
    const client = requireClient();
    const pageSize = 1000;
    const allRows: TransactionWithRelations[] = [];
    let offset = 0;

    while (true) {
      let query = client
        .from('transactions')
        .select(`*, author:profiles!transactions_user_id_fkey(${MINIMAL_PROFILE_COLUMNS}), category:categories(*), splits:transaction_splits(*)`)
        .gte('transaction_date', startDate)
        .lte('transaction_date', endDate)
        .order('transaction_date', { ascending: false })
        .order('created_at', { ascending: false })
        .range(offset, offset + pageSize - 1);

      if (groupId) {
        query = query.eq('group_id', groupId);
      } else {
        query = query.is('group_id', null).eq('user_id', userId);
      }

      const { data, error } = await query;
      if (error) throw translateError(error, 'Erro ao buscar lançamentos do período.');
      const page = (data ?? []).map((row) => mapTransactionWithRelations(row as Record<string, unknown>));
      allRows.push(...page);
      if (page.length < pageSize) break;
      offset += pageSize;
    }

    return allRows;
  },

  async getBalanceBeforeDate(
    userId: string,
    groupId: string | null,
    beforeDateIso: string
  ): Promise<number> {
    const client = requireClient();
    const pageSize = 1000;
    let total = 0;
    let offset = 0;

    while (true) {
      let query = client
        .from('transactions')
        .select('type, amount, is_settlement')
        .lt('transaction_date', beforeDateIso)
        .range(offset, offset + pageSize - 1);

      if (groupId) {
        query = query.eq('group_id', groupId);
      } else {
        query = query.is('group_id', null).eq('user_id', userId);
      }

      const { data, error } = await query;
      if (error) throw translateError(error, 'Erro ao calcular saldo acumulado anterior.');
      const rows = data ?? [];
      for (const row of rows) {
        if ((row as { is_settlement?: boolean }).is_settlement) continue;
        const amt = Number((row as { amount?: number }).amount) || 0;
        total += (row as { type?: string }).type === 'income' ? amt : -amt;
      }
      if (rows.length < pageSize) break;
      offset += pageSize;
    }

    return Math.round(total * 100) / 100;
  },

  async createTransaction(userId: string, input: TransactionInput): Promise<Transaction> {
    const client = requireClient();
    const { data, error } = await client
      .from('transactions')
      .insert({
        user_id: userId,
        group_id: input.group_id,
        category_id: input.category_id,
        type: input.type,
        amount: input.amount,
        description: input.description.trim(),
        transaction_date: input.transaction_date,
        receipt_path: input.receipt_path ?? null,
        reconciled: input.reconciled ?? false,
        reconciled_at: input.reconciled_at ?? null,
        bank_statement_id: input.bank_statement_id ?? null,
        bank_account_id: input.bank_account_id ?? null,
        scheduled_item_id: input.scheduled_item_id ?? null,
        bank_name: input.bank_name ?? null,
        external_id: input.external_id ?? null,
        paid_by_user_id: input.paid_by_user_id ?? (input.group_id ? userId : null),
        split_mode: input.split_mode ?? 'none',
        is_settlement: Boolean(input.is_settlement),
        installment_group_id: input.installment_group_id ?? null,
        installment_index: input.installment_index ?? null,
        installment_total: input.installment_total ?? null,
        counterparty_name: input.counterparty_name ?? null,
        counterparty_document: input.counterparty_document ?? null,
        counterparty_bank: input.counterparty_bank ?? null,
        payment_method: input.payment_method ?? null,
        statement_details: input.statement_details ?? null,
        source: input.source ?? 'app',
        source_transcript: input.source_transcript ?? null,
      })
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao salvar lançamento.');
    const created = mapTransactionRecord(data as Record<string, unknown>);
    if (input.group_id && input.split_mode && input.split_mode !== 'none' && input.splits && input.splits.length > 0) {
      await this.saveTransactionSplits(created.id, input.group_id, input.splits);
    }
    return created;
  },

  async createTransactionsBatch(userId: string, inputs: TransactionInput[]): Promise<Transaction[]> {
    if (inputs.length === 0) return [];
    const client = requireClient();

    // Determine workspace and date range for existing duplicate check
    const batchGroupId = inputs[0]?.group_id ?? null;
    let minDate = inputs[0].transaction_date.slice(0, 10);
    let maxDate = minDate;
    for (const inp of inputs) {
      const d = inp.transaction_date.slice(0, 10);
      if (d < minDate) minDate = d;
      if (d > maxDate) maxDate = d;
    }

    const existingInRange = await this.getTransactionsByDateRange(
      userId,
      batchGroupId,
      minDate,
      maxDate
    );
    const existingExternalIds = new Set<string>();
    const existingFingerprintCounts = new Map<string, number>();
    for (const tx of existingInRange) {
      if (tx.external_id) existingExternalIds.add(tx.external_id);
      const fp = buildTransactionFingerprint(
        tx.transaction_date,
        tx.type,
        tx.amount,
        tx.description
      );
      existingFingerprintCounts.set(fp, (existingFingerprintCounts.get(fp) ?? 0) + 1);
    }

    const rowsToInsert: Array<Record<string, unknown>> = [];
    inputs.forEach((input, i) => {
      let externalId = input.external_id ?? null;
      if (externalId && existingExternalIds.has(externalId)) {
        return; // skip exact external_id duplicate already saved
      }

      const fp = buildTransactionFingerprint(
        input.transaction_date,
        input.type,
        input.amount,
        input.description.trim()
      );
      const existingMatchCount = existingFingerprintCounts.get(fp) ?? 0;
      if (existingMatchCount > 0 && (input.bank_statement_id || input.external_id)) {
        existingFingerprintCounts.set(fp, existingMatchCount - 1);
        return; // disregard repeated row already in DB
      }

      if (externalId) {
        // Guard against intra-batch collision (should not occur after parser dedup)
        if (rowsToInsert.some((r) => r.external_id === externalId)) {
          let suffix = i;
          while (
            existingExternalIds.has(`${externalId}_batch${suffix}`) ||
            rowsToInsert.some((r) => r.external_id === `${externalId}_batch${suffix}`)
          ) {
            suffix++;
          }
          externalId = `${externalId}_batch${suffix}`;
        }
        existingExternalIds.add(externalId);
      }

      rowsToInsert.push({
        user_id: userId,
        group_id: input.group_id,
        category_id: input.category_id,
        type: input.type,
        amount: input.amount,
        description: input.description.trim(),
        transaction_date: input.transaction_date,
        receipt_path: input.receipt_path ?? null,
        reconciled: input.reconciled ?? false,
        reconciled_at: input.reconciled_at ?? null,
        bank_statement_id: input.bank_statement_id ?? null,
        bank_account_id: input.bank_account_id ?? null,
        scheduled_item_id: input.scheduled_item_id ?? null,
        bank_name: input.bank_name ?? null,
        external_id: externalId,
        paid_by_user_id: input.paid_by_user_id ?? (input.group_id ? userId : null),
        split_mode: input.split_mode ?? 'none',
        is_settlement: Boolean(input.is_settlement),
        installment_group_id: input.installment_group_id ?? null,
        installment_index: input.installment_index ?? null,
        installment_total: input.installment_total ?? null,
        counterparty_name: input.counterparty_name ?? null,
        counterparty_document: input.counterparty_document ?? null,
        counterparty_bank: input.counterparty_bank ?? null,
        payment_method: input.payment_method ?? null,
        statement_details: input.statement_details ?? null,
        source: input.source ?? 'app',
      });
    });

    if (rowsToInsert.length === 0) return [];

    const chunkSize = 200;
    const inserted: Transaction[] = [];
    for (let offset = 0; offset < rowsToInsert.length; offset += chunkSize) {
      const chunk = rowsToInsert.slice(offset, offset + chunkSize);
      const { data, error } = await client.from('transactions').insert(chunk).select('*');
      if (error) {
        const errObj = error as { code?: string; message?: string };
        const isDuplicate =
          errObj.code === '23505' || (errObj.message ?? '').includes('duplicate key value');
        if (!isDuplicate) {
          throw translateError(error, 'Erro ao importar lançamentos do extrato.');
        }
        // Fallback: insert row-by-row ignoring 23505 conflicts
        for (const singleRow of chunk) {
          const { data: singleData, error: singleErr } = await client
            .from('transactions')
            .insert(singleRow)
            .select('*')
            .maybeSingle();
          if (singleErr) {
            const sObj = singleErr as { code?: string; message?: string };
            const sDup = sObj.code === '23505' || (sObj.message ?? '').includes('duplicate key value');
            if (!sDup) {
              throw translateError(singleErr, 'Erro ao importar lançamentos do extrato.');
            }
            continue;
          }
          if (singleData) {
            inserted.push(mapTransactionRecord(singleData as Record<string, unknown>));
          }
        }
      } else {
        for (const r of data ?? []) {
          inserted.push(mapTransactionRecord(r as Record<string, unknown>));
        }
      }
    }
    return inserted;
  },

  async updateTransaction(transactionId: string, updates: Partial<TransactionInput>): Promise<Transaction> {
    const client = requireClient();
    const { splits, ...rest } = updates;
    const payload = {
      ...rest,
      ...(rest.description !== undefined ? { description: rest.description.trim() } : {}),
    };
    const { data, error } = await client
      .from('transactions')
      .update(payload)
      .eq('id', transactionId)
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao atualizar lançamento.');
    const updated = mapTransactionRecord(data as Record<string, unknown>);
    if (updated.group_id && (updates.split_mode === 'none' || splits !== undefined)) {
      await this.saveTransactionSplits(
        updated.id,
        updated.group_id,
        updates.split_mode === 'none' ? [] : splits ?? []
      );
    }
    return updated;
  },

  async markTransactionsReconciled(
    updates: Array<{
      id: string;
      bankStatementId: string;
      bankAccountId?: string | null;
      bankName: string;
      externalId?: string | null;
      counterpartyName?: string | null;
      counterpartyDocument?: string | null;
      counterpartyBank?: string | null;
      paymentMethod?: string | null;
      statementDetails?: string | null;
    }>
  ): Promise<void> {
    if (updates.length === 0) return;
    const client = requireClient();
    const nowIso = new Date().toISOString();
    await Promise.all(
      updates.map(async (u) => {
        const payload: Record<string, unknown> = {
          reconciled: true,
          reconciled_at: nowIso,
          bank_statement_id: u.bankStatementId,
          bank_name: u.bankName,
        };
        if (u.bankAccountId !== undefined) payload.bank_account_id = u.bankAccountId;
        if (u.externalId) payload.external_id = u.externalId;
        if (u.counterpartyName) payload.counterparty_name = u.counterpartyName;
        if (u.counterpartyDocument) payload.counterparty_document = u.counterpartyDocument;
        if (u.counterpartyBank) payload.counterparty_bank = u.counterpartyBank;
        if (u.paymentMethod) payload.payment_method = u.paymentMethod;
        if (u.statementDetails) payload.statement_details = u.statementDetails;
        const { error } = await client.from('transactions').update(payload).eq('id', u.id);
        if (error) throw translateError(error, 'Erro ao conciliar lançamento existente.');
      })
    );
  },

  async deleteTransaction(transactionId: string): Promise<void> {
    const client = requireClient();
    const { data, error } = await client
      .from('transactions')
      .delete()
      .eq('id', transactionId)
      .select('receipt_path')
      .maybeSingle();
    if (error) throw translateError(error, 'Erro ao excluir lançamento.');
    if (data?.receipt_path) {
      await this.deleteTransactionReceipt(String(data.receipt_path)).catch(() => undefined);
    }
  },

  async uploadTransactionReceipt(
    userId: string,
    groupId: string | null,
    imageDataUrl: string
  ): Promise<string> {
    const client = requireClient();
    const blob = dataUrlToBlob(imageDataUrl);
    const fileId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    const path = groupId
      ? `group/${groupId}/${userId}/${fileId}.jpg`
      : `personal/${userId}/${fileId}.jpg`;

    const { error } = await client.storage.from('receipts').upload(path, blob, {
      contentType: 'image/jpeg',
      cacheControl: '31536000',
      upsert: false,
    });
    if (error) throw translateError(error, 'Não foi possível salvar a foto do comprovante.');
    return path;
  },

  async getTransactionReceiptUrl(receiptPath: string): Promise<string | null> {
    if (!receiptPath) return null;
    if (
      receiptPath.startsWith('data:') ||
      receiptPath.startsWith('http://') ||
      receiptPath.startsWith('https://')
    ) {
      return receiptPath;
    }
    const cached = receiptUrlCache.get(receiptPath);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.url;
    }
    const client = requireClient();
    const { data, error } = await client.storage.from('receipts').createSignedUrl(receiptPath, 3600);
    if (error || !data?.signedUrl) {
      throw translateError(
        error ?? new Error('Erro ao abrir foto.'),
        'Não foi possível carregar a foto do comprovante.'
      );
    }
    receiptUrlCache.set(receiptPath, {
      url: data.signedUrl,
      expiresAt: Date.now() + RECEIPT_CACHE_TTL_MS,
    });
    return data.signedUrl;
  },

  async deleteTransactionReceipt(receiptPath: string): Promise<void> {
    if (!receiptPath || receiptPath.startsWith('data:') || receiptPath.startsWith('http')) {
      return;
    }
    receiptUrlCache.delete(receiptPath);
    const client = requireClient();
    const { error } = await client.storage.from('receipts').remove([receiptPath]);
    if (error) throw translateError(error, 'Erro ao remover imagem do comprovante.');
  },

  clearReceiptUrlCache(): void {
    receiptUrlCache.clear();
  },

  async getBankAccounts(userId: string, groupId: string | null): Promise<BankAccount[]> {
    const client = requireClient();
    let query = client.from('bank_accounts').select('*').order('created_at', { ascending: true });
    if (groupId) {
      query = query.eq('group_id', groupId);
    } else {
      query = query.is('group_id', null).eq('user_id', userId);
    }
    const { data, error } = await query;
    if (error) throw translateError(error, 'Erro ao carregar contas e cartões.');
    return (data ?? []).map((r) => mapBankAccountRow(r as Record<string, unknown>));
  },

  async createBankAccount(userId: string, input: BankAccountInput): Promise<BankAccount> {
    const client = requireClient();
    const { data, error } = await client
      .from('bank_accounts')
      .insert({
        user_id: userId,
        group_id: input.group_id,
        bank_name: input.bank_name.trim(),
        account_type: input.account_type,
        account_number: input.account_number.trim(),
        branch: (input.branch ?? '').trim(),
        nickname: (input.nickname ?? '').trim(),
        current_balance: Number(input.current_balance ?? 0),
        credit_limit: Number(input.credit_limit ?? 0),
        closing_day: input.closing_day ?? null,
        due_day: input.due_day ?? null,
      })
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao cadastrar conta ou cartão.');
    return mapBankAccountRow(data as Record<string, unknown>);
  },

  async updateBankAccount(accountId: string, updates: Partial<BankAccountInput>): Promise<BankAccount> {
    const client = requireClient();
    const payload = { ...updates };
    if (payload.bank_name !== undefined) payload.bank_name = payload.bank_name.trim();
    if (payload.account_number !== undefined) payload.account_number = payload.account_number.trim();
    if (payload.branch !== undefined) payload.branch = payload.branch.trim();
    if (payload.nickname !== undefined) payload.nickname = payload.nickname.trim();
    const { data, error } = await client
      .from('bank_accounts')
      .update(payload)
      .eq('id', accountId)
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao atualizar conta ou cartão.');

    if (payload.bank_name) {
      await Promise.all([
        client
          .from('bank_statements')
          .update({ bank_name: payload.bank_name })
          .eq('bank_account_id', accountId),
        client
          .from('transactions')
          .update({ bank_name: payload.bank_name })
          .eq('bank_account_id', accountId),
      ]).catch(() => undefined);
    }

    return mapBankAccountRow(data as Record<string, unknown>);
  },

  async deleteBankAccount(accountId: string): Promise<void> {
    const client = requireClient();
    const { error } = await client.from('bank_accounts').delete().eq('id', accountId);
    if (error) throw translateError(error, 'Erro ao excluir conta ou cartão.');
  },

  async getBankStatements(userId: string, groupId: string | null): Promise<BankStatement[]> {
    const client = requireClient();
    let query = client.from('bank_statements').select('*').order('created_at', { ascending: false }).limit(30);
    if (groupId) {
      query = query.eq('group_id', groupId);
    } else {
      query = query.is('group_id', null).eq('user_id', userId);
    }
    const { data, error } = await query;
    if (error) throw translateError(error, 'Erro ao carregar extratos importados.');
    return (data ?? []).map((r) => mapBankStatementRow(r as Record<string, unknown>));
  },

  async createBankStatement(userId: string, input: BankStatementInput): Promise<BankStatement> {
    const client = requireClient();
    const { data, error } = await client
      .from('bank_statements')
      .insert({
        user_id: userId,
        group_id: input.group_id,
        bank_account_id: input.bank_account_id ?? null,
        bank_name: input.bank_name,
        account_type: input.account_type,
        account_number: input.account_number,
        file_name: input.file_name,
        file_format: input.file_format,
        period_start: input.period_start,
        period_end: input.period_end,
        opening_balance: input.opening_balance,
        closing_balance: input.closing_balance,
        total_income: input.total_income,
        total_expense: input.total_expense,
        imported_count: input.imported_count,
        reconciled_count: input.reconciled_count,
      })
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao registrar extrato importado.');
    return mapBankStatementRow(data as Record<string, unknown>);
  },

  async getScheduledItems(userId: string, groupId: string | null): Promise<ScheduledItem[]> {
    const client = requireClient();
    let query = client
      .from('scheduled_items')
      .select('*')
      .order('status', { ascending: true })
      .order('next_due_date', { ascending: true });
    if (groupId) {
      query = query.eq('group_id', groupId);
    } else {
      query = query.is('group_id', null).eq('user_id', userId);
    }
    const { data, error } = await query;
    if (error) throw translateError(error, 'Erro ao carregar financiamentos e programações.');
    return (data ?? []).map((r) => mapScheduledItemRow(r as Record<string, unknown>));
  },

  async createScheduledItem(userId: string, input: ScheduledItemInput): Promise<ScheduledItem> {
    const client = requireClient();
    const { data, error } = await client
      .from('scheduled_items')
      .insert({
        user_id: userId,
        group_id: input.group_id,
        bank_account_id: input.bank_account_id,
        category_id: input.category_id,
        kind: input.kind,
        type: input.type,
        title: input.title.trim(),
        amount: Number(input.amount),
        total_installments: input.total_installments,
        paid_installments: Number(input.paid_installments ?? 0),
        due_day: input.due_day,
        next_due_date: input.next_due_date,
        last_paid_date: input.last_paid_date ?? null,
        status: input.status ?? 'active',
        notes: (input.notes ?? '').trim(),
      })
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao salvar programação.');
    return mapScheduledItemRow(data as Record<string, unknown>);
  },

  async updateScheduledItem(itemId: string, updates: Partial<ScheduledItemInput>): Promise<ScheduledItem> {
    const client = requireClient();
    const payload = { ...updates };
    if (payload.title !== undefined) payload.title = payload.title.trim();
    if (payload.notes !== undefined) payload.notes = payload.notes.trim();
    const { data, error } = await client
      .from('scheduled_items')
      .update(payload)
      .eq('id', itemId)
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao atualizar programação.');
    return mapScheduledItemRow(data as Record<string, unknown>);
  },

  async deleteScheduledItem(itemId: string): Promise<void> {
    const client = requireClient();
    const { error } = await client.from('scheduled_items').delete().eq('id', itemId);
    if (error) throw translateError(error, 'Erro ao remover programação.');
  },

  async getGoals(userId: string, groupId: string | null): Promise<GoalWithContributions[]> {
    const client = requireClient();
    let query = client
      .from('goals')
      .select(`*, goal_contributions(*, contributor:profiles!goal_contributions_user_id_fkey(${MINIMAL_PROFILE_COLUMNS}))`)
      .order('status', { ascending: true })
      .order('created_at', { ascending: false });

    if (groupId) {
      query = query.eq('group_id', groupId);
    } else {
      query = query.is('group_id', null).eq('user_id', userId);
    }

    const { data, error } = await query;
    if (error) throw translateError(error, 'Erro ao carregar metas.');

    return (data ?? []).map((row: Record<string, unknown>) => {
      const rawContributions = (row.goal_contributions as Array<Record<string, unknown>> | null) ?? [];
      const contributions: GoalContributionWithProfile[] = rawContributions
        .map((c) => ({
          id: String(c.id),
          goal_id: String(c.goal_id),
          user_id: String(c.user_id),
          amount: Number(c.amount),
          created_at: String(c.created_at),
          contributor: mapMinimalProfile(c.contributor),
        }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));

      return {
        id: String(row.id),
        user_id: String(row.user_id),
        group_id: row.group_id ? String(row.group_id) : null,
        title: String(row.title),
        target_amount: Number(row.target_amount),
        current_amount: Number(row.current_amount),
        deadline: row.deadline ? String(row.deadline) : null,
        status: row.status as Goal['status'],
        created_at: String(row.created_at),
        contributions,
      };
    });
  },

  async createGoal(userId: string, input: GoalInput): Promise<Goal> {
    const client = requireClient();
    const { data, error } = await client
      .from('goals')
      .insert({
        user_id: userId,
        group_id: input.group_id,
        title: input.title.trim(),
        target_amount: input.target_amount,
        deadline: input.deadline || null,
      })
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao criar meta.');
    return {
      ...data,
      target_amount: Number(data.target_amount),
      current_amount: Number(data.current_amount),
    };
  },

  async updateGoal(goalId: string, updates): Promise<Goal> {
    const client = requireClient();
    const payload = {
      ...updates,
      ...(updates.title !== undefined ? { title: updates.title.trim() } : {}),
    };
    const { data, error } = await client
      .from('goals')
      .update(payload)
      .eq('id', goalId)
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao atualizar meta.');
    return {
      ...data,
      target_amount: Number(data.target_amount),
      current_amount: Number(data.current_amount),
    };
  },

  async deleteGoal(goalId: string): Promise<void> {
    const client = requireClient();
    const { error } = await client.from('goals').delete().eq('id', goalId);
    if (error) throw translateError(error, 'Erro ao excluir meta.');
  },

  async contributeToGoal(userId: string, goalId: string, amount: number): Promise<GoalContribution> {
    const client = requireClient();
    const { data, error } = await client
      .from('goal_contributions')
      .insert({
        goal_id: goalId,
        user_id: userId,
        amount,
      })
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao registrar contribuição.');
    return { ...data, amount: Number(data.amount) };
  },

  async getInvestmentSimulations(
    userId: string,
    groupId: string | null
  ): Promise<InvestmentSimulation[]> {
    const client = requireClient();
    let query = client
      .from('investment_simulations')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);

    if (groupId) {
      query = query.eq('group_id', groupId);
    } else {
      query = query.is('group_id', null).eq('user_id', userId);
    }

    const { data, error } = await query;
    if (error) {
      const code = (error as { code?: string }).code;
      if (code === '42P01' || code === 'PGRST205') {
        return [];
      }
      throw translateError(error, 'Erro ao carregar simulações de investimento.');
    }

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    let creatorMap = new Map<string, string>();
    if (groupId && rows.length > 0) {
      const { data: memberProfiles } = await client
        .from('group_member_directory')
        .select('id, full_name');
      creatorMap = new Map(
        (memberProfiles ?? []).map((mp) => [
          String((mp as Record<string, unknown>).id ?? ''),
          String((mp as Record<string, unknown>).full_name ?? ''),
        ])
      );
    }

    return rows.map((r) => {
      const uid = String(r.user_id ?? '');
      return {
        id: String(r.id),
        user_id: uid,
        group_id: r.group_id ? String(r.group_id) : null,
        title: String(r.title ?? ''),
        product_id: String(r.product_id ?? 'cdb') as InvestmentProductId,
        initial_amount: Number(r.initial_amount ?? 0),
        monthly_contribution: Number(r.monthly_contribution ?? 0),
        term_value: Number(r.term_value ?? 12),
        term_unit: String(r.term_unit ?? 'months') as InvestmentTermUnit,
        custom_rate:
          r.custom_rate !== null && r.custom_rate !== undefined
            ? Number(r.custom_rate)
            : null,
        selic_rate: Number(r.selic_rate ?? 13.75),
        cdi_rate: Number(r.cdi_rate ?? 13.65),
        ipca_rate: Number(r.ipca_rate ?? 4.63),
        tr_rate: Number(r.tr_rate ?? 0.1),
        notes: String(r.notes ?? ''),
        creator_name: groupId ? creatorMap.get(uid) || 'Membro do grupo' : undefined,
        created_at: String(r.created_at ?? ''),
        updated_at: String(r.updated_at ?? r.created_at ?? ''),
      };
    });
  },

  async createInvestmentSimulation(
    userId: string,
    input: InvestmentSimulationInput
  ): Promise<InvestmentSimulation> {
    const client = requireClient();
    const { data, error } = await client
      .from('investment_simulations')
      .insert({
        user_id: userId,
        group_id: input.group_id,
        title: input.title.trim(),
        product_id: input.product_id,
        initial_amount: Number(input.initial_amount ?? 0),
        monthly_contribution: Number(input.monthly_contribution ?? 0),
        term_value: Math.max(1, Math.round(Number(input.term_value ?? 1))),
        term_unit: input.term_unit,
        custom_rate:
          input.custom_rate !== null && input.custom_rate !== undefined
            ? Number(input.custom_rate)
            : null,
        selic_rate: Number(input.selic_rate ?? 13.75),
        cdi_rate: Number(input.cdi_rate ?? 13.65),
        ipca_rate: Number(input.ipca_rate ?? 4.63),
        tr_rate: Number(input.tr_rate ?? 0.1),
        notes: (input.notes ?? '').trim(),
      })
      .select('*')
      .single();

    if (error) {
      const code = (error as { code?: string }).code;
      if (code === '42P01' || code === 'PGRST205') {
        throw new Error(
          'Execute a migração 20261205_investment_simulations.sql no Supabase SQL Editor para salvar simulações na nuvem.'
        );
      }
      throw translateError(error, 'Erro ao salvar simulação de investimento.');
    }

    const r = data as Record<string, unknown>;
    return {
      id: String(r.id),
      user_id: String(r.user_id),
      group_id: r.group_id ? String(r.group_id) : null,
      title: String(r.title ?? ''),
      product_id: String(r.product_id ?? 'cdb') as InvestmentProductId,
      initial_amount: Number(r.initial_amount ?? 0),
      monthly_contribution: Number(r.monthly_contribution ?? 0),
      term_value: Number(r.term_value ?? 12),
      term_unit: String(r.term_unit ?? 'months') as InvestmentTermUnit,
      custom_rate:
        r.custom_rate !== null && r.custom_rate !== undefined
          ? Number(r.custom_rate)
          : null,
      selic_rate: Number(r.selic_rate ?? 13.75),
      cdi_rate: Number(r.cdi_rate ?? 13.65),
      ipca_rate: Number(r.ipca_rate ?? 4.63),
      tr_rate: Number(r.tr_rate ?? 0.1),
      notes: String(r.notes ?? ''),
      created_at: String(r.created_at ?? ''),
      updated_at: String(r.updated_at ?? r.created_at ?? ''),
    };
  },

  async deleteInvestmentSimulation(simulationId: string): Promise<void> {
    const client = requireClient();
    const { error } = await client
      .from('investment_simulations')
      .delete()
      .eq('id', simulationId);
    if (error) throw translateError(error, 'Erro ao excluir simulação de investimento.');
  },

  async getGroupSplitData(groupId: string): Promise<{
    splitTransactions: TransactionWithRelations[];
    splits: TransactionSplit[];
    settlements: GroupSettlement[];
  }> {
    const client = requireClient();
    const [txRes, splitsRes, settRes] = await Promise.all([
      client
        .from('transactions')
        .select(`*, author:profiles!transactions_user_id_fkey(${MINIMAL_PROFILE_COLUMNS}), category:categories(*)`)
        .eq('group_id', groupId)
        .eq('type', 'expense')
        .eq('is_settlement', false)
        .neq('split_mode', 'none')
        .order('transaction_date', { ascending: false })
        .limit(500),
      client.from('transaction_splits').select('*').eq('group_id', groupId),
      client
        .from('group_settlements')
        .select('*')
        .eq('group_id', groupId)
        .order('created_at', { ascending: false }),
    ]);

    if (txRes.error) throw translateError(txRes.error, 'Erro ao carregar rateios do grupo.');
    if (splitsRes.error) throw translateError(splitsRes.error, 'Erro ao carregar parcelas do rateio.');
    if (settRes.error) throw translateError(settRes.error, 'Erro ao carregar acertos Pix.');

    const splits: TransactionSplit[] = (splitsRes.data ?? []).map((s) => ({
      id: String(s.id),
      transaction_id: String(s.transaction_id),
      group_id: String(s.group_id),
      user_id: String(s.user_id),
      share_amount: Number(s.share_amount ?? 0),
      share_weight: s.share_weight !== null && s.share_weight !== undefined ? Number(s.share_weight) : null,
      share_percent: s.share_percent !== null && s.share_percent !== undefined ? Number(s.share_percent) : null,
      created_at: String(s.created_at ?? ''),
    }));

    const splitsByTx = new Map<string, TransactionSplit[]>();
    for (const sp of splits) {
      const list = splitsByTx.get(sp.transaction_id) ?? [];
      list.push(sp);
      splitsByTx.set(sp.transaction_id, list);
    }

    const splitTransactions = (txRes.data ?? []).map((r) => {
      const mapped = mapTransactionWithRelations(r as Record<string, unknown>);
      return { ...mapped, splits: splitsByTx.get(mapped.id) ?? [] };
    });

    const settlements: GroupSettlement[] = (settRes.data ?? []).map((st) => ({
      id: String(st.id),
      group_id: String(st.group_id),
      from_user_id: String(st.from_user_id),
      to_user_id: String(st.to_user_id),
      amount: Number(st.amount ?? 0),
      status: (st.status as GroupSettlement['status']) ?? 'paid',
      pix_payload: st.pix_payload ? String(st.pix_payload) : null,
      notes: String(st.notes ?? ''),
      paid_at: st.paid_at ? String(st.paid_at) : null,
      confirmed_by_user_id: st.confirmed_by_user_id ? String(st.confirmed_by_user_id) : null,
      mirrored_tx_id: st.mirrored_tx_id ? String(st.mirrored_tx_id) : null,
      created_at: String(st.created_at ?? ''),
    }));

    return { splitTransactions, splits, settlements };
  },

  async saveTransactionSplits(
    transactionId: string,
    groupId: string,
    splits: TransactionSplitInput[]
  ): Promise<TransactionSplit[]> {
    const client = requireClient();
    const { error: delErr } = await client
      .from('transaction_splits')
      .delete()
      .eq('transaction_id', transactionId);
    if (delErr) throw translateError(delErr, 'Erro ao atualizar divisão do rateio.');

    if (splits.length === 0) return [];

    const rows = splits.map((s) => ({
      transaction_id: transactionId,
      group_id: groupId,
      user_id: s.user_id,
      share_amount: s.share_amount,
      share_weight: s.share_weight ?? null,
      share_percent: s.share_percent ?? null,
    }));

    const { data, error } = await client
      .from('transaction_splits')
      .insert(rows)
      .select('*');
    if (error) throw translateError(error, 'Erro ao salvar divisão do rateio.');

    return (data ?? []).map((s) => ({
      id: String(s.id),
      transaction_id: String(s.transaction_id),
      group_id: String(s.group_id),
      user_id: String(s.user_id),
      share_amount: Number(s.share_amount ?? 0),
      share_weight: s.share_weight !== null && s.share_weight !== undefined ? Number(s.share_weight) : null,
      share_percent: s.share_percent !== null && s.share_percent !== undefined ? Number(s.share_percent) : null,
      created_at: String(s.created_at ?? ''),
    }));
  },

  async recordGroupSettlement(
    userId: string,
    input: GroupSettlementInput
  ): Promise<GroupSettlement> {
    const client = requireClient();
    const nowIso = new Date().toISOString();
    let mirroredTxId: string | null = null;

    if (input.mirror_to_ledger) {
      const today = nowIso.slice(0, 10);
      const { data: txData, error: txErr } = await client
        .from('transactions')
        .insert({
          user_id: userId,
          group_id: input.group_id,
          category_id: null,
          type: 'expense',
          amount: input.amount,
          description: input.notes?.trim() || 'Acerto Pix de rateio no grupo',
          transaction_date: today,
          paid_by_user_id: input.from_user_id,
          split_mode: 'none',
          is_settlement: true,
          source: 'app',
        })
        .select('id')
        .single();
      if (txErr) {
        console.warn('Settlement mirror insert warning:', txErr);
      } else if (txData?.id) {
        mirroredTxId = String(txData.id);
      }
    }

    const { data, error } = await client
      .from('group_settlements')
      .insert({
        group_id: input.group_id,
        from_user_id: input.from_user_id,
        to_user_id: input.to_user_id,
        amount: input.amount,
        status: input.status ?? 'paid',
        pix_payload: input.pix_payload ?? null,
        notes: (input.notes ?? '').trim(),
        paid_at: (input.status ?? 'paid') === 'paid' ? nowIso : null,
        confirmed_by_user_id: userId,
        mirrored_tx_id: mirroredTxId,
      })
      .select('*')
      .single();

    if (error) throw translateError(error, 'Erro ao registrar acerto Pix.');

    return {
      id: String(data.id),
      group_id: String(data.group_id),
      from_user_id: String(data.from_user_id),
      to_user_id: String(data.to_user_id),
      amount: Number(data.amount ?? 0),
      status: (data.status as GroupSettlement['status']) ?? 'paid',
      pix_payload: data.pix_payload ? String(data.pix_payload) : null,
      notes: String(data.notes ?? ''),
      paid_at: data.paid_at ? String(data.paid_at) : null,
      confirmed_by_user_id: data.confirmed_by_user_id ? String(data.confirmed_by_user_id) : null,
      mirrored_tx_id: data.mirrored_tx_id ? String(data.mirrored_tx_id) : null,
      created_at: String(data.created_at ?? ''),
    };
  },

  async exportUserPersonalData(userId: string) {
    const client = requireClient();
    const [
      loadedProfile,
      memberships,
      txRes,
      accRes,
      stmtRes,
      schedRes,
      goalsRes,
      auditRes,
    ] = await Promise.all([
      this.getProfile(userId),
      this.getUserGroups(userId),
      client
        .from('transactions')
        .select('*')
        .eq('user_id', userId)
        .order('transaction_date', { ascending: false })
        .limit(5000),
      client
        .from('bank_accounts')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      client
        .from('bank_statements')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      client
        .from('scheduled_items')
        .select('*')
        .eq('user_id', userId)
        .order('next_due_date', { ascending: true }),
      client
        .from('goals')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      client
        .from('audit_logs')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(500),
    ]);

    return buildLgpdExportPayload({
      profile: loadedProfile,
      memberships,
      transactions: (txRes.data ?? []).map((r) => mapTransactionRecord(r as Record<string, unknown>)),
      bankAccounts: (accRes.data ?? []).map((r) => mapBankAccountRow(r as Record<string, unknown>)),
      bankStatements: (stmtRes.data ?? []).map((r) =>
        mapBankStatementRow(r as Record<string, unknown>)
      ),
      scheduledItems: (schedRes.data ?? []).map((r) =>
        mapScheduledItemRow(r as Record<string, unknown>)
      ),
      goals: (goalsRes.data ?? []).map((r) => ({
        ...(r as Goal),
        target_amount: Number((r as Record<string, unknown>).target_amount ?? 0),
        current_amount: Number((r as Record<string, unknown>).current_amount ?? 0),
      })),
      auditLogs: (auditRes.data ?? []) as AuditLog[],
    });
  },

  async getCategoryBudgets(userId: string, groupId: string | null): Promise<CategoryBudget[]> {
    const client = requireClient();
    let query = client.from('category_budgets').select('*');
    if (groupId) {
      query = query.eq('group_id', groupId);
    } else {
      query = query.is('group_id', null).eq('user_id', userId);
    }
    const { data, error } = await query;
    if (error) {
      const msg = (error.message ?? '').toLowerCase();
      if (msg.includes('category_budgets') || error.code === '42P01') return [];
      throw translateError(error, 'Erro ao carregar orçamentos por categoria.');
    }
    return (data ?? []).map((r) => {
      const row = r as Record<string, unknown>;
      return {
        id: String(row.id),
        user_id: String(row.user_id),
        group_id: row.group_id ? String(row.group_id) : null,
        category_id: String(row.category_id),
        monthly_limit: Number(row.monthly_limit ?? 0),
        bucket: (row.bucket as BudgetBucket) ?? 'essential',
        created_at: String(row.created_at ?? ''),
        updated_at: String(row.updated_at ?? ''),
      };
    });
  },

  async upsertCategoryBudget(userId: string, input: CategoryBudgetInput): Promise<CategoryBudget> {
    const client = requireClient();
    let existingQuery = client
      .from('category_budgets')
      .select('id')
      .eq('category_id', input.category_id);
    if (input.group_id) {
      existingQuery = existingQuery.eq('group_id', input.group_id);
    } else {
      existingQuery = existingQuery.is('group_id', null).eq('user_id', userId);
    }
    const { data: existingRow } = await existingQuery.maybeSingle();

    const nowIso = new Date().toISOString();
    let savedRow: Record<string, unknown> | null = null;
    let saveError: unknown = null;

    if (existingRow?.id) {
      const { data, error } = await client
        .from('category_budgets')
        .update({
          monthly_limit: Math.max(0, Number(input.monthly_limit) || 0),
          bucket: input.bucket,
          updated_at: nowIso,
        })
        .eq('id', String(existingRow.id))
        .select('*')
        .single();
      savedRow = data as Record<string, unknown> | null;
      saveError = error;
    } else {
      const { data, error } = await client
        .from('category_budgets')
        .insert({
          user_id: userId,
          group_id: input.group_id,
          category_id: input.category_id,
          monthly_limit: Math.max(0, Number(input.monthly_limit) || 0),
          bucket: input.bucket,
          updated_at: nowIso,
        })
        .select('*')
        .single();
      savedRow = data as Record<string, unknown> | null;
      saveError = error;
    }

    if (saveError || !savedRow) {
      throw translateError(saveError, 'Erro ao salvar limite da categoria.');
    }

    return {
      id: String(savedRow.id),
      user_id: String(savedRow.user_id),
      group_id: savedRow.group_id ? String(savedRow.group_id) : null,
      category_id: String(savedRow.category_id),
      monthly_limit: Number(savedRow.monthly_limit ?? 0),
      bucket: (savedRow.bucket as BudgetBucket) ?? 'essential',
      created_at: String(savedRow.created_at ?? nowIso),
      updated_at: String(savedRow.updated_at ?? nowIso),
    };
  },

  async deleteCategoryBudget(budgetId: string): Promise<void> {
    const client = requireClient();
    const { error } = await client.from('category_budgets').delete().eq('id', budgetId);
    if (error) throw translateError(error, 'Erro ao remover limite da categoria.');
  },
};
