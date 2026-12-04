import { dataUrlToBlob } from '../lib/imageCompress';
import { supabase } from '../lib/supabase';

const receiptUrlCache = new Map<string, { url: string; expiresAt: number }>();
const RECEIPT_CACHE_TTL_MS = 50 * 60 * 1000;
import type {
  AuditLog,
  Category,
  FamilyGroup,
  FamilyMember,
  FamilyMemberWithProfile,
  Goal,
  GoalContribution,
  GoalContributionWithProfile,
  GoalInput,
  GoalWithContributions,
  MonthPeriod,
  Profile,
  Transaction,
  TransactionInput,
  TransactionType,
  TransactionWithRelations,
  UserGroupMembership,
} from '../types/database';
import type { AuthUser, DataService } from './dataService';

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase não está configurado neste ambiente.');
  }
  return supabase;
}

function translateError(error: unknown, fallback = 'Ocorreu um erro inesperado.'): Error {
  if (error instanceof Error) {
    const msg = error.message || '';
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

export const supabaseService: DataService = {
  async getCurrentUser(): Promise<AuthUser | null> {
    const client = requireClient();
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) return null;
    return { id: data.user.id, email: data.user.email ?? '' };
  },

  async signInWithPassword(email: string, password: string): Promise<AuthUser> {
    const client = requireClient();
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw translateError(error, 'Não foi possível entrar.');
    if (!data.user) throw new Error('Usuário não encontrado.');
    return { id: data.user.id, email: data.user.email ?? email };
  },

  async signUp(email: string, password: string, fullName: string) {
    const client = requireClient();
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName.trim() },
      },
    });
    if (error) throw translateError(error, 'Não foi possível criar sua conta.');
    const user = data.user ? { id: data.user.id, email: data.user.email ?? email } : null;
    const needsEmailConfirmation = Boolean(data.user && !data.session);
    return { user, needsEmailConfirmation };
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

    return {
      ...data,
      monthly_budget_limit: Number(data.monthly_budget_limit ?? 0),
    };
  },

  async signOut(): Promise<void> {
    const client = requireClient();
    const { error } = await client.auth.signOut();
    if (error) throw translateError(error);
  },

  onAuthStateChange(callback: (user: AuthUser | null) => void): () => void {
    const client = requireClient();
    const { data } = client.auth.onAuthStateChange((_event, session) => {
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
    return {
      ...data,
      monthly_budget_limit: Number(data.monthly_budget_limit ?? 0),
    };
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
    return {
      ...data,
      monthly_budget_limit: Number(data.monthly_budget_limit ?? 0),
    };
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

    return (groupsRes.data ?? []).map((rawGroup) => {
      const group: FamilyGroup = {
        ...(rawGroup as FamilyGroup),
        monthly_budget_limit: Number(rawGroup.monthly_budget_limit ?? 0),
      };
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
    return (data ?? []).map((p) => ({
      ...(p as Profile),
      monthly_budget_limit: Number(p.monthly_budget_limit ?? 0),
    }));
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
      .filter((row: Record<string, unknown>) => Boolean(row.family_groups))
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
        const group: FamilyGroup = {
          ...rawGroup,
          monthly_budget_limit: Number(rawGroup.monthly_budget_limit ?? 0),
        };
        return { group, membership };
      });
  },

  async createGroup(userId: string, name: string, monthlyBudgetLimit: number): Promise<UserGroupMembership> {
    const client = requireClient();
    const { data: group, error } = await client
      .from('family_groups')
      .insert({
        name: name.trim(),
        owner_id: userId,
        monthly_budget_limit: monthlyBudgetLimit,
      })
      .select('*')
      .single();

    if (error) throw translateError(error, 'Não foi possível criar o grupo.');

    // Trigger on_family_group_created already inserts the admin membership
    const { data: membership, error: memberError } = await client
      .from('family_members')
      .select('*')
      .eq('group_id', group.id)
      .eq('user_id', userId)
      .single();

    if (memberError) throw translateError(memberError, 'Grupo criado, mas erro ao carregar permissão.');

    return {
      group: { ...group, monthly_budget_limit: Number(group.monthly_budget_limit ?? 0) },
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
    return {
      ...data,
      monthly_budget_limit: Number(data.monthly_budget_limit ?? 0),
    };
  },

  async regenerateInviteCode(groupId: string): Promise<string> {
    const client = requireClient();
    const { data, error } = await client.rpc('regenerate_invite_code', {
      p_group_id: groupId,
    });
    if (error) throw translateError(error, 'Não foi possível gerar novo código.');
    return String(data);
  },

  async getGroupMembers(groupId: string): Promise<FamilyMemberWithProfile[]> {
    const client = requireClient();
    const { data, error } = await client
      .from('family_members')
      .select('*, profiles(*)')
      .eq('group_id', groupId)
      .order('joined_at', { ascending: true });

    if (error) throw translateError(error, 'Erro ao carregar membros do grupo.');

    return (data ?? []).map((row: Record<string, unknown>) => {
      const profile = row.profiles as Profile;
      return {
        id: String(row.id),
        group_id: String(row.group_id),
        user_id: String(row.user_id),
        role: row.role as FamilyMember['role'],
        can_view_group_balance: Boolean(row.can_view_group_balance),
        joined_at: String(row.joined_at),
        profile: {
          ...profile,
          monthly_budget_limit: Number(profile?.monthly_budget_limit ?? 0),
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

  async getTransactions(
    userId: string,
    groupId: string | null,
    period: MonthPeriod
  ): Promise<TransactionWithRelations[]> {
    const client = requireClient();
    const { start, end } = getMonthDateBounds(period);

    let query = client
      .from('transactions')
      .select('*, author:profiles!transactions_user_id_fkey(*), category:categories(*)')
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

    return (data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      user_id: String(row.user_id),
      group_id: row.group_id ? String(row.group_id) : null,
      category_id: row.category_id ? String(row.category_id) : null,
      type: row.type as TransactionType,
      amount: Number(row.amount),
      description: String(row.description),
      transaction_date: String(row.transaction_date),
      receipt_path: row.receipt_path ? String(row.receipt_path) : null,
      created_at: String(row.created_at),
      author: (row.author as Profile | null) ?? null,
      category: (row.category as Category | null) ?? null,
    }));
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
      })
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao salvar lançamento.');
    return {
      ...data,
      amount: Number(data.amount),
      receipt_path: data.receipt_path ? String(data.receipt_path) : null,
    };
  },

  async updateTransaction(transactionId: string, updates: Partial<TransactionInput>): Promise<Transaction> {
    const client = requireClient();
    const payload = {
      ...updates,
      ...(updates.description !== undefined ? { description: updates.description.trim() } : {}),
    };
    const { data, error } = await client
      .from('transactions')
      .update(payload)
      .eq('id', transactionId)
      .select('*')
      .single();
    if (error) throw translateError(error, 'Erro ao atualizar lançamento.');
    return {
      ...data,
      amount: Number(data.amount),
      receipt_path: data.receipt_path ? String(data.receipt_path) : null,
    };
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

  async getGoals(userId: string, groupId: string | null): Promise<GoalWithContributions[]> {
    const client = requireClient();
    let query = client
      .from('goals')
      .select('*, goal_contributions(*, contributor:profiles!goal_contributions_user_id_fkey(*))')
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
          contributor: (c.contributor as Profile | null) ?? null,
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
};
