import { filterTransactionsByMonth } from '../lib/finance';
import { getCurrentMonthPeriod } from '../lib/format';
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

const STORAGE_KEY = 'famicash_demo_store_v1';

export const DEMO_USERS = {
  lucas: 'demo-user-lucas',
  maria: 'demo-user-maria',
  pedro: 'demo-user-pedro',
} as const;

interface DemoStore {
  currentUserId: string | null;
  profiles: Profile[];
  groups: FamilyGroup[];
  members: FamilyMember[];
  categories: Category[];
  transactions: Transaction[];
  goals: Goal[];
  contributions: GoalContribution[];
  auditLogs: AuditLog[];
}

let memoryStore: DemoStore | null = null;
const listeners = new Set<(user: AuthUser | null) => void>();

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `demo-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function monthDate(day: number, monthOffset = 0): string {
  const base = getCurrentMonthPeriod();
  const date = new Date(base.year, base.month - 1 + monthOffset, day);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function generateCode(existing: Set<string>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = 'FAM-';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (existing.has(code));
  return code;
}

function createInitialSeed(): DemoStore {
  const now = new Date().toISOString();
  const groupId = 'demo-group-silva';

  const profiles: Profile[] = [
    {
      id: DEMO_USERS.lucas,
      full_name: 'Lucas Silva',
      email: 'lucas@familia.demo',
      avatar_url: null,
      monthly_budget_limit: 3200,
      created_at: now,
    },
    {
      id: DEMO_USERS.maria,
      full_name: 'Maria Silva',
      email: 'maria@familia.demo',
      avatar_url: null,
      monthly_budget_limit: 2500,
      created_at: now,
    },
    {
      id: DEMO_USERS.pedro,
      full_name: 'Pedro Silva',
      email: 'pedro@familia.demo',
      avatar_url: null,
      monthly_budget_limit: 800,
      created_at: now,
    },
  ];

  const groups: FamilyGroup[] = [
    {
      id: groupId,
      name: 'Família Silva',
      invite_code: 'FAM-8492',
      owner_id: DEMO_USERS.lucas,
      monthly_budget_limit: 6500,
      created_at: now,
    },
  ];

  const members: FamilyMember[] = [
    {
      id: 'demo-member-lucas',
      group_id: groupId,
      user_id: DEMO_USERS.lucas,
      role: 'admin',
      can_view_group_balance: true,
      joined_at: now,
    },
    {
      id: 'demo-member-maria',
      group_id: groupId,
      user_id: DEMO_USERS.maria,
      role: 'member',
      can_view_group_balance: true,
      joined_at: now,
    },
    {
      id: 'demo-member-pedro',
      group_id: groupId,
      user_id: DEMO_USERS.pedro,
      role: 'member',
      can_view_group_balance: false,
      joined_at: now,
    },
  ];

  const categories: Category[] = [
    { id: 'cat-exp-food', group_id: null, user_id: null, name: 'Alimentação', type: 'expense', icon: 'utensils' },
    { id: 'cat-exp-market', group_id: null, user_id: null, name: 'Supermercado', type: 'expense', icon: 'shopping-cart' },
    { id: 'cat-exp-home', group_id: null, user_id: null, name: 'Moradia', type: 'expense', icon: 'home' },
    { id: 'cat-exp-transport', group_id: null, user_id: null, name: 'Transporte', type: 'expense', icon: 'car' },
    { id: 'cat-exp-health', group_id: null, user_id: null, name: 'Saúde', type: 'expense', icon: 'heart-pulse' },
    { id: 'cat-exp-edu', group_id: null, user_id: null, name: 'Educação', type: 'expense', icon: 'graduation-cap' },
    { id: 'cat-exp-fun', group_id: null, user_id: null, name: 'Lazer', type: 'expense', icon: 'gamepad-2' },
    { id: 'cat-exp-bills', group_id: null, user_id: null, name: 'Contas Fixas', type: 'expense', icon: 'zap' },
    { id: 'cat-exp-clothes', group_id: null, user_id: null, name: 'Vestuário', type: 'expense', icon: 'shirt' },
    { id: 'cat-exp-other', group_id: null, user_id: null, name: 'Outros', type: 'expense', icon: 'tag' },
    { id: 'cat-inc-salary', group_id: null, user_id: null, name: 'Salário', type: 'income', icon: 'briefcase' },
    { id: 'cat-inc-freelance', group_id: null, user_id: null, name: 'Freelance', type: 'income', icon: 'laptop' },
    { id: 'cat-inc-invest', group_id: null, user_id: null, name: 'Investimentos', type: 'income', icon: 'trending-up' },
    { id: 'cat-inc-gift', group_id: null, user_id: null, name: 'Presente / Bônus', type: 'income', icon: 'gift' },
    { id: 'cat-inc-other', group_id: null, user_id: null, name: 'Outras Receitas', type: 'income', icon: 'plus-circle' },
  ];

  const transactions: Transaction[] = [
    // Lucas Personal (100% private)
    {
      id: 'tx-p-1',
      user_id: DEMO_USERS.lucas,
      group_id: null,
      category_id: 'cat-inc-freelance',
      type: 'income',
      amount: 2450,
      description: 'Consultoria de design UI',
      transaction_date: monthDate(3),
      created_at: now,
    },
    {
      id: 'tx-p-2',
      user_id: DEMO_USERS.lucas,
      group_id: null,
      category_id: 'cat-exp-food',
      type: 'expense',
      amount: 148.5,
      description: 'Almoço com cliente',
      transaction_date: monthDate(6),
      created_at: now,
    },
    {
      id: 'tx-p-3',
      user_id: DEMO_USERS.lucas,
      group_id: null,
      category_id: 'cat-exp-fun',
      type: 'expense',
      amount: 299.9,
      description: 'Assinaturas e streaming pessoal',
      transaction_date: monthDate(10),
      created_at: now,
    },
    // Maria Personal (private to Maria)
    {
      id: 'tx-p-maria-1',
      user_id: DEMO_USERS.maria,
      group_id: null,
      category_id: 'cat-inc-freelance',
      type: 'income',
      amount: 1800,
      description: 'Projeto de arquitetura',
      transaction_date: monthDate(4),
      created_at: now,
    },
    // Family Group "Família Silva"
    {
      id: 'tx-g-1',
      user_id: DEMO_USERS.lucas,
      group_id: groupId,
      category_id: 'cat-inc-salary',
      type: 'income',
      amount: 5800,
      description: 'Salário mensal (Lucas)',
      transaction_date: monthDate(1),
      created_at: now,
    },
    {
      id: 'tx-g-2',
      user_id: DEMO_USERS.maria,
      group_id: groupId,
      category_id: 'cat-inc-salary',
      type: 'income',
      amount: 4200,
      description: 'Salário mensal (Maria)',
      transaction_date: monthDate(2),
      created_at: now,
    },
    {
      id: 'tx-g-3',
      user_id: DEMO_USERS.lucas,
      group_id: groupId,
      category_id: 'cat-exp-home',
      type: 'expense',
      amount: 2450,
      description: 'Aluguel e condomínio',
      transaction_date: monthDate(5),
      created_at: now,
    },
    {
      id: 'tx-g-4',
      user_id: DEMO_USERS.maria,
      group_id: groupId,
      category_id: 'cat-exp-market',
      type: 'expense',
      amount: 842.6,
      description: 'Supermercado do mês',
      transaction_date: monthDate(8),
      created_at: now,
    },
    {
      id: 'tx-g-5',
      user_id: DEMO_USERS.maria,
      group_id: groupId,
      category_id: 'cat-exp-bills',
      type: 'expense',
      amount: 465.2,
      description: 'Energia elétrica e internet fibra',
      transaction_date: monthDate(11),
      created_at: now,
    },
    {
      id: 'tx-g-6',
      user_id: DEMO_USERS.pedro,
      group_id: groupId,
      category_id: 'cat-exp-transport',
      type: 'expense',
      amount: 190,
      description: 'Recarga bilhete de transporte',
      transaction_date: monthDate(12),
      created_at: now,
    },
    {
      id: 'tx-g-7',
      user_id: DEMO_USERS.lucas,
      group_id: groupId,
      category_id: 'cat-exp-health',
      type: 'expense',
      amount: 1120,
      description: 'Plano de saúde familiar',
      transaction_date: monthDate(14),
      created_at: now,
    },
  ];

  const goals: Goal[] = [
    {
      id: 'goal-p-1',
      user_id: DEMO_USERS.lucas,
      group_id: null,
      title: 'Notebook Novo de Trabalho',
      target_amount: 6500,
      current_amount: 2800,
      deadline: monthDate(20, 4),
      status: 'active',
      created_at: now,
    },
    {
      id: 'goal-g-1',
      user_id: DEMO_USERS.lucas,
      group_id: groupId,
      title: 'Viagem de Férias em Família',
      target_amount: 8000,
      current_amount: 4750,
      deadline: monthDate(15, 6),
      status: 'active',
      created_at: now,
    },
    {
      id: 'goal-g-2',
      user_id: DEMO_USERS.lucas,
      group_id: groupId,
      title: 'Reserva de Emergência (6 meses)',
      target_amount: 25000,
      current_amount: 15200,
      deadline: monthDate(1, 10),
      status: 'active',
      created_at: now,
    },
  ];

  const contributions: GoalContribution[] = [
    {
      id: 'contrib-1',
      goal_id: 'goal-p-1',
      user_id: DEMO_USERS.lucas,
      amount: 2800,
      created_at: now,
    },
    {
      id: 'contrib-2',
      goal_id: 'goal-g-1',
      user_id: DEMO_USERS.lucas,
      amount: 2500,
      created_at: now,
    },
    {
      id: 'contrib-3',
      goal_id: 'goal-g-1',
      user_id: DEMO_USERS.maria,
      amount: 2000,
      created_at: now,
    },
    {
      id: 'contrib-4',
      goal_id: 'goal-g-1',
      user_id: DEMO_USERS.pedro,
      amount: 250,
      created_at: now,
    },
    {
      id: 'contrib-5',
      goal_id: 'goal-g-2',
      user_id: DEMO_USERS.lucas,
      amount: 9200,
      created_at: now,
    },
    {
      id: 'contrib-6',
      goal_id: 'goal-g-2',
      user_id: DEMO_USERS.maria,
      amount: 6000,
      created_at: now,
    },
  ];

  return {
    currentUserId: null,
    profiles,
    groups,
    members,
    categories,
    transactions,
    goals,
    contributions,
    auditLogs: [
      {
        id: 'audit-seed-1',
        user_id: DEMO_USERS.lucas,
        actor_email: 'lucas@familia.demo',
        actor_name: 'Lucas Silva',
        group_id: groupId,
        action: 'group_created',
        entity_type: 'family_groups',
        entity_id: groupId,
        summary: 'Criou o grupo familiar "Família Silva"',
        metadata: {},
        created_at: now,
      },
    ],
  };
}

function appendDemoAudit(
  store: DemoStore,
  params: {
    userId: string | null;
    groupId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    summary: string;
    metadata?: Record<string, unknown>;
  }
): void {
  if (!Array.isArray(store.auditLogs)) store.auditLogs = [];
  const profile = params.userId ? store.profiles.find((p) => p.id === params.userId) : undefined;
  store.auditLogs.unshift({
    id: uuid(),
    user_id: params.userId,
    actor_email: profile?.email ?? '',
    actor_name: profile?.full_name ?? '',
    group_id: params.groupId ?? null,
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId ?? null,
    summary: params.summary,
    metadata: params.metadata ?? {},
    created_at: new Date().toISOString(),
  });
}

function loadStore(): DemoStore {
  if (memoryStore) return memoryStore;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DemoStore;
        if (parsed && Array.isArray(parsed.profiles)) {
          if (!Array.isArray(parsed.auditLogs)) parsed.auditLogs = [];
          memoryStore = parsed;
          return memoryStore;
        }
      }
    } catch {
      // Ignore corrupt storage and re-seed
    }
  }
  memoryStore = createInitialSeed();
  saveStore(memoryStore);
  return memoryStore;
}

function saveStore(store: DemoStore): void {
  memoryStore = store;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Ignore storage quota errors
    }
  }
}

function notifyAuth(store: DemoStore): void {
  const profile = store.profiles.find((p) => p.id === store.currentUserId) ?? null;
  const authUser: AuthUser | null = profile ? { id: profile.id, email: profile.email } : null;
  listeners.forEach((cb) => cb(authUser));
}

function getMembership(store: DemoStore, userId: string, groupId: string): FamilyMember | undefined {
  return store.members.find((m) => m.group_id === groupId && m.user_id === userId);
}

export function getDemoUsers(): Profile[] {
  return loadStore().profiles;
}

export function switchDemoUser(userId: string): void {
  const store = loadStore();
  const exists = store.profiles.some((p) => p.id === userId);
  if (!exists) throw new Error('Usuário demo não encontrado.');
  store.currentUserId = userId;
  saveStore(store);
  notifyAuth(store);
}

export function resetDemoData(): void {
  const fresh = createInitialSeed();
  saveStore(fresh);
  notifyAuth(fresh);
}

export const demoService: DataService = {
  async getCurrentUser(): Promise<AuthUser | null> {
    const store = loadStore();
    if (!store.currentUserId) return null;
    const profile = store.profiles.find((p) => p.id === store.currentUserId);
    return profile ? { id: profile.id, email: profile.email } : null;
  },

  async signInWithPassword(email: string): Promise<AuthUser> {
    const store = loadStore();
    const cleanEmail = email.trim().toLowerCase();
    let profile = store.profiles.find((p) => p.email.toLowerCase() === cleanEmail);
    if (!profile) {
      profile = store.profiles[0];
    }
    store.currentUserId = profile.id;
    saveStore(store);
    const user = { id: profile.id, email: profile.email };
    notifyAuth(store);
    return user;
  },

  async signUp(email: string, _password: string, fullName: string) {
    const store = loadStore();
    const cleanEmail = email.trim().toLowerCase();
    const existing = store.profiles.find((p) => p.email.toLowerCase() === cleanEmail);
    if (existing) {
      throw new Error('Este e-mail já está cadastrado no modo demonstração.');
    }
    const newProfile: Profile = {
      id: uuid(),
      full_name: fullName.trim() || cleanEmail.split('@')[0],
      email: cleanEmail,
      avatar_url: null,
      monthly_budget_limit: 0,
      created_at: new Date().toISOString(),
    };
    store.profiles.push(newProfile);
    store.currentUserId = newProfile.id;
    saveStore(store);
    const user = { id: newProfile.id, email: newProfile.email };
    notifyAuth(store);
    return { user, needsEmailConfirmation: false };
  },

  async requestTemporaryPassword(email: string): Promise<{ message: string; demoTempPassword?: string }> {
    const store = loadStore();
    const cleanEmail = email.trim().toLowerCase();
    const idx = store.profiles.findIndex((p) => p.email.toLowerCase() === cleanEmail);
    if (idx === -1) {
      return {
        message:
          'Se este e-mail estiver cadastrado, enviamos uma senha temporária para você entrar.',
      };
    }
    const temp = 'FC-DEMO-9421';
    store.profiles[idx] = { ...store.profiles[idx], must_change_password: true };
    appendDemoAudit(store, {
      userId: store.profiles[idx].id,
      action: 'password_recovery_requested',
      entityType: 'auth',
      entityId: store.profiles[idx].id,
      summary: 'Solicitou recuperação de senha (senha temporária emitida)',
    });
    saveStore(store);
    return {
      message: `Modo Demo: use a senha temporária "${temp}" para entrar e definir sua nova senha.`,
      demoTempPassword: temp,
    };
  },

  async completePasswordChange(userId: string): Promise<Profile> {
    const store = loadStore();
    const idx = store.profiles.findIndex((p) => p.id === userId);
    if (idx === -1) throw new Error('Perfil não encontrado.');
    store.profiles[idx] = { ...store.profiles[idx], must_change_password: false };
    appendDemoAudit(store, {
      userId,
      action: 'password_changed',
      entityType: 'auth',
      entityId: userId,
      summary: 'Definiu nova senha de acesso',
    });
    saveStore(store);
    return { ...store.profiles[idx] };
  },

  async signOut(): Promise<void> {
    const store = loadStore();
    store.currentUserId = null;
    saveStore(store);
    notifyAuth(store);
  },

  onAuthStateChange(callback: (user: AuthUser | null) => void): () => void {
    listeners.add(callback);
    return () => {
      listeners.delete(callback);
    };
  },

  async getProfile(userId: string): Promise<Profile> {
    const store = loadStore();
    const profile = store.profiles.find((p) => p.id === userId);
    if (!profile) throw new Error('Perfil não encontrado.');
    return { ...profile };
  },

  async updateProfile(userId, updates): Promise<Profile> {
    const store = loadStore();
    const idx = store.profiles.findIndex((p) => p.id === userId);
    if (idx === -1) throw new Error('Perfil não encontrado.');
    store.profiles[idx] = { ...store.profiles[idx], ...updates };
    appendDemoAudit(store, {
      userId,
      action: 'profile_updated',
      entityType: 'profiles',
      entityId: userId,
      summary: `Atualizou dados do perfil (${store.profiles[idx].full_name})`,
    });
    saveStore(store);
    return { ...store.profiles[idx] };
  },

  async getAllGroupsForSuperAdmin(userId: string): Promise<UserGroupMembership[]> {
    const store = loadStore();
    return store.groups.map((group) => {
      const existing = store.members.find((m) => m.group_id === group.id && m.user_id === userId);
      return {
        group: { ...group },
        membership: existing ?? {
          id: `super-admin-${group.id}`,
          group_id: group.id,
          user_id: userId,
          role: 'admin',
          can_view_group_balance: true,
          joined_at: group.created_at,
        },
      };
    });
  },

  async getAllProfilesForSuperAdmin(): Promise<Profile[]> {
    return loadStore().profiles.map((p) => ({ ...p }));
  },

  async recordAuditLog(input): Promise<void> {
    const store = loadStore();
    appendDemoAudit(store, {
      userId: input.userId,
      groupId: input.groupId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      summary: input.summary,
      metadata: input.metadata,
    });
    saveStore(store);
  },

  async getAuditLogs(limit = 100): Promise<AuditLog[]> {
    const store = loadStore();
    const currentId = store.currentUserId;
    const currentProfile = store.profiles.find((p) => p.id === currentId);
    const isSuper = Boolean(currentProfile?.is_super_admin);
    const adminGroupIds = new Set(
      store.members.filter((m) => m.user_id === currentId && m.role === 'admin').map((m) => m.group_id)
    );
    return (store.auditLogs ?? [])
      .filter((log) => isSuper || log.user_id === currentId || (log.group_id && adminGroupIds.has(log.group_id)))
      .slice(0, limit);
  },

  async getUserGroups(userId: string): Promise<UserGroupMembership[]> {
    const store = loadStore();
    return store.members
      .filter((m) => m.user_id === userId)
      .map((membership) => {
        const group = store.groups.find((g) => g.id === membership.group_id);
        return group ? { group: { ...group }, membership: { ...membership } } : null;
      })
      .filter((item): item is UserGroupMembership => item !== null);
  },

  async createGroup(userId: string, name: string, monthlyBudgetLimit: number): Promise<UserGroupMembership> {
    const store = loadStore();
    const existingCodes = new Set(store.groups.map((g) => g.invite_code));
    const group: FamilyGroup = {
      id: uuid(),
      name: name.trim(),
      invite_code: generateCode(existingCodes),
      owner_id: userId,
      monthly_budget_limit: monthlyBudgetLimit,
      created_at: new Date().toISOString(),
    };
    const membership: FamilyMember = {
      id: uuid(),
      group_id: group.id,
      user_id: userId,
      role: 'admin',
      can_view_group_balance: true,
      joined_at: new Date().toISOString(),
    };
    store.groups.push(group);
    store.members.push(membership);
    appendDemoAudit(store, {
      userId,
      groupId: group.id,
      action: 'group_created',
      entityType: 'family_groups',
      entityId: group.id,
      summary: `Criou o grupo familiar "${group.name}"`,
    });
    saveStore(store);
    return { group: { ...group }, membership: { ...membership } };
  },

  async joinGroupByCode(userId: string, inviteCode: string): Promise<string> {
    const store = loadStore();
    const clean = inviteCode.trim().toUpperCase();
    const group = store.groups.find((g) => g.invite_code.toUpperCase() === clean);
    if (!group) {
      throw new Error('Código de convite inválido ou grupo não encontrado.');
    }
    const existing = getMembership(store, userId, group.id);
    if (!existing) {
      store.members.push({
        id: uuid(),
        group_id: group.id,
        user_id: userId,
        role: 'member',
        can_view_group_balance: true,
        joined_at: new Date().toISOString(),
      });
      appendDemoAudit(store, {
        userId,
        groupId: group.id,
        action: 'member_joined',
        entityType: 'family_members',
        entityId: group.id,
        summary: `Ingressou no grupo "${group.name}" via convite`,
      });
      saveStore(store);
    }
    return group.id;
  },

  async updateGroup(groupId: string, updates): Promise<FamilyGroup> {
    const store = loadStore();
    const idx = store.groups.findIndex((g) => g.id === groupId);
    if (idx === -1) throw new Error('Grupo não encontrado.');
    store.groups[idx] = { ...store.groups[idx], ...updates };
    saveStore(store);
    return { ...store.groups[idx] };
  },

  async regenerateInviteCode(groupId: string): Promise<string> {
    const store = loadStore();
    const idx = store.groups.findIndex((g) => g.id === groupId);
    if (idx === -1) throw new Error('Grupo não encontrado.');
    const existingCodes = new Set(store.groups.map((g) => g.invite_code));
    const newCode = generateCode(existingCodes);
    store.groups[idx].invite_code = newCode;
    saveStore(store);
    return newCode;
  },

  async getGroupMembers(groupId: string): Promise<FamilyMemberWithProfile[]> {
    const store = loadStore();
    return store.members
      .filter((m) => m.group_id === groupId)
      .map((m) => {
        const profile = store.profiles.find((p) => p.id === m.user_id) ?? {
          id: m.user_id,
          full_name: 'Membro',
          email: '',
          avatar_url: null,
          monthly_budget_limit: 0,
          created_at: m.joined_at,
        };
        return { ...m, profile: { ...profile } };
      });
  },

  async updateMemberPermission(memberId: string, canViewGroupBalance: boolean): Promise<void> {
    const store = loadStore();
    const idx = store.members.findIndex((m) => m.id === memberId);
    if (idx === -1) throw new Error('Membro não encontrado.');
    store.members[idx].can_view_group_balance = canViewGroupBalance;
    saveStore(store);
  },

  async removeMember(memberId: string): Promise<void> {
    const store = loadStore();
    store.members = store.members.filter((m) => m.id !== memberId);
    saveStore(store);
  },

  async getCategories(userId: string, groupId: string | null): Promise<Category[]> {
    const store = loadStore();
    return store.categories
      .filter((cat) => {
        if (cat.group_id === null && cat.user_id === null) return true;
        if (groupId) return cat.group_id === groupId;
        return cat.group_id === null && cat.user_id === userId;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  },

  async createCategory(
    userId: string,
    groupId: string | null,
    name: string,
    type: TransactionType,
    icon: string
  ): Promise<Category> {
    const store = loadStore();
    const cat: Category = {
      id: uuid(),
      group_id: groupId,
      user_id: groupId ? null : userId,
      name: name.trim(),
      type,
      icon,
    };
    store.categories.push(cat);
    saveStore(store);
    return { ...cat };
  },

  async getTransactions(
    userId: string,
    groupId: string | null,
    period: MonthPeriod
  ): Promise<TransactionWithRelations[]> {
    const store = loadStore();
    const membership = groupId ? getMembership(store, userId, groupId) : undefined;
    if (groupId && !membership) {
      throw new Error('Você não tem permissão para acessar este grupo.');
    }

    const canViewAllGroupTx =
      !groupId || membership?.role === 'admin' || membership?.can_view_group_balance === true;

    const filtered = store.transactions.filter((tx) => {
      if (!groupId) {
        return tx.group_id === null && tx.user_id === userId;
      }
      if (tx.group_id !== groupId) return false;
      return canViewAllGroupTx || tx.user_id === userId;
    });

    return filterTransactionsByMonth(filtered, period.year, period.month)
      .sort((a, b) => {
        const dateCmp = b.transaction_date.localeCompare(a.transaction_date);
        return dateCmp !== 0 ? dateCmp : b.created_at.localeCompare(a.created_at);
      })
      .map((tx) => ({
        ...tx,
        author: store.profiles.find((p) => p.id === tx.user_id) ?? null,
        category: store.categories.find((c) => c.id === tx.category_id) ?? null,
      }));
  },

  async createTransaction(userId: string, input: TransactionInput): Promise<Transaction> {
    const store = loadStore();
    if (input.group_id && !getMembership(store, userId, input.group_id)) {
      throw new Error('Você não participa deste grupo.');
    }
    const tx: Transaction = {
      id: uuid(),
      user_id: userId,
      group_id: input.group_id,
      category_id: input.category_id,
      type: input.type,
      amount: Number(input.amount),
      description: input.description.trim(),
      transaction_date: input.transaction_date,
      receipt_path: input.receipt_path ?? null,
      created_at: new Date().toISOString(),
    };
    store.transactions.push(tx);
    appendDemoAudit(store, {
      userId,
      groupId: tx.group_id,
      action: 'transaction_created',
      entityType: 'transactions',
      entityId: tx.id,
      summary: `Lançou ${tx.type === 'income' ? 'receita' : 'despesa'} "${tx.description}" (R$ ${tx.amount.toFixed(2)})`,
    });
    saveStore(store);
    return { ...tx };
  },

  async updateTransaction(transactionId: string, updates: Partial<TransactionInput>): Promise<Transaction> {
    const store = loadStore();
    const idx = store.transactions.findIndex((t) => t.id === transactionId);
    if (idx === -1) throw new Error('Lançamento não encontrado.');
    store.transactions[idx] = {
      ...store.transactions[idx],
      ...updates,
      ...(updates.description !== undefined ? { description: updates.description.trim() } : {}),
    };
    saveStore(store);
    return { ...store.transactions[idx] };
  },

  async deleteTransaction(transactionId: string): Promise<void> {
    const store = loadStore();
    store.transactions = store.transactions.filter((t) => t.id !== transactionId);
    saveStore(store);
  },

  async uploadTransactionReceipt(_userId: string, _groupId: string | null, imageDataUrl: string): Promise<string> {
    return imageDataUrl;
  },

  async getTransactionReceiptUrl(receiptPath: string): Promise<string | null> {
    return receiptPath || null;
  },

  async deleteTransactionReceipt(): Promise<void> {
    // no-op in demo store
  },

  clearReceiptUrlCache(): void {
    // no-op in demo store
  },

  async getGoals(userId: string, groupId: string | null): Promise<GoalWithContributions[]> {
    const store = loadStore();
    if (groupId && !getMembership(store, userId, groupId)) {
      throw new Error('Você não participa deste grupo.');
    }

    return store.goals
      .filter((g) => (groupId ? g.group_id === groupId : g.group_id === null && g.user_id === userId))
      .sort((a, b) => (a.status === b.status ? b.created_at.localeCompare(a.created_at) : a.status === 'active' ? -1 : 1))
      .map((goal) => {
        const contributions: GoalContributionWithProfile[] = store.contributions
          .filter((c) => c.goal_id === goal.id)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map((c) => ({
            ...c,
            contributor: store.profiles.find((p) => p.id === c.user_id) ?? null,
          }));
        return { ...goal, contributions };
      });
  },

  async createGoal(userId: string, input: GoalInput): Promise<Goal> {
    const store = loadStore();
    if (input.group_id) {
      const m = getMembership(store, userId, input.group_id);
      if (!m || m.role !== 'admin') {
        throw new Error('Apenas o administrador pode criar metas do grupo.');
      }
    }
    const goal: Goal = {
      id: uuid(),
      user_id: userId,
      group_id: input.group_id,
      title: input.title.trim(),
      target_amount: Number(input.target_amount),
      current_amount: 0,
      deadline: input.deadline,
      status: 'active',
      created_at: new Date().toISOString(),
    };
    store.goals.push(goal);
    saveStore(store);
    return { ...goal };
  },

  async updateGoal(goalId: string, updates): Promise<Goal> {
    const store = loadStore();
    const idx = store.goals.findIndex((g) => g.id === goalId);
    if (idx === -1) throw new Error('Meta não encontrada.');
    store.goals[idx] = {
      ...store.goals[idx],
      ...updates,
      ...(updates.title !== undefined ? { title: updates.title.trim() } : {}),
    };
    if (store.goals[idx].current_amount >= store.goals[idx].target_amount) {
      store.goals[idx].status = 'completed';
    }
    saveStore(store);
    return { ...store.goals[idx] };
  },

  async deleteGoal(goalId: string): Promise<void> {
    const store = loadStore();
    store.goals = store.goals.filter((g) => g.id !== goalId);
    store.contributions = store.contributions.filter((c) => c.goal_id !== goalId);
    saveStore(store);
  },

  async contributeToGoal(userId: string, goalId: string, amount: number): Promise<GoalContribution> {
    const store = loadStore();
    const goalIdx = store.goals.findIndex((g) => g.id === goalId);
    if (goalIdx === -1) throw new Error('Meta não encontrada.');
    const goal = store.goals[goalIdx];

    if (goal.group_id) {
      if (!getMembership(store, userId, goal.group_id)) {
        throw new Error('Você não pertence ao grupo desta meta.');
      }
    } else if (goal.user_id !== userId) {
      throw new Error('Você não tem permissão para contribuir nesta meta.');
    }

    const contrib: GoalContribution = {
      id: uuid(),
      goal_id: goalId,
      user_id: userId,
      amount: Number(amount),
      created_at: new Date().toISOString(),
    };
    store.contributions.push(contrib);
    const updatedCurrent = Math.round((goal.current_amount + Number(amount)) * 100) / 100;
    store.goals[goalIdx] = {
      ...goal,
      current_amount: updatedCurrent,
      status: updatedCurrent >= goal.target_amount ? 'completed' : 'active',
    };
    appendDemoAudit(store, {
      userId,
      groupId: goal.group_id,
      action: 'goal_contribution',
      entityType: 'goal_contributions',
      entityId: contrib.id,
      summary: `Contribuiu com R$ ${Number(amount).toFixed(2)} na meta "${goal.title}"`,
    });
    saveStore(store);
    return { ...contrib };
  },
};
