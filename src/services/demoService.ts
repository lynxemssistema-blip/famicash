import { buildTransactionFingerprint } from '../lib/bankStatement';
import { filterTransactionsByMonth } from '../lib/finance';
import { getCurrentMonthPeriod } from '../lib/format';
import { buildLgpdExportPayload, LEGAL_TERMS_VERSION } from '../lib/lgpd';
import { normalizeBrPhoneE164 } from '../lib/phone';
import { FREE_GROUP_MAX_MEMBERS, getEffectiveGroupMaxMembers } from '../lib/plans';
import type {
  AuditLog,
  BankAccount,
  BankAccountInput,
  BankStatement,
  BankStatementInput,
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
  GroupSettlement,
  GroupSettlementInput,
  InvestmentSimulation,
  InvestmentSimulationInput,
  MonthPeriod,
  PlanTier,
  Profile,
  ScheduledItem,
  ScheduledItemInput,
  SpaceKind,
  Transaction,
  TransactionInput,
  TransactionSplit,
  TransactionSplitInput,
  TransactionType,
  TransactionWithRelations,
  UserGroupMembership,
} from '../types/database';
import type { AuthUser, DataService, GroupAccessUpdate, UserAccessUpdate } from './dataService';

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
  bankAccounts: BankAccount[];
  bankStatements: BankStatement[];
  scheduledItems: ScheduledItem[];
  investmentSimulations?: InvestmentSimulation[];
  transactionSplits?: TransactionSplit[];
  groupSettlements?: GroupSettlement[];
  categoryBudgets?: CategoryBudget[];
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
      phone: '5531995574906',
      pix_key_type: 'phone',
      pix_key: '+5531995574906',
      pix_city: 'Belo Horizonte',
      avatar_url: null,
      monthly_budget_limit: 3200,
      created_at: now,
    },
    {
      id: DEMO_USERS.maria,
      full_name: 'Maria Silva',
      email: 'maria@familia.demo',
      phone: '5531988881122',
      pix_key_type: 'email',
      pix_key: 'maria@familia.demo',
      pix_city: 'Belo Horizonte',
      avatar_url: null,
      monthly_budget_limit: 2500,
      created_at: now,
    },
    {
      id: DEMO_USERS.pedro,
      full_name: 'Pedro Silva',
      email: 'pedro@familia.demo',
      phone: '5531977773344',
      pix_key_type: null,
      pix_key: null,
      pix_city: null,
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
      space_kind: 'group',
      group_mode: 'continuous',
      plan_tier: 'group_5',
      plan_status: 'active',
      max_members: 5,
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
      paid_by_user_id: DEMO_USERS.maria,
      split_mode: 'equal',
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
      paid_by_user_id: DEMO_USERS.maria,
      split_mode: 'none',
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
      paid_by_user_id: DEMO_USERS.lucas,
      split_mode: 'equal',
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

  const bankAccounts: BankAccount[] = [
    {
      id: 'demo-acc-nu-personal',
      user_id: DEMO_USERS.lucas,
      group_id: null,
      bank_name: 'Nubank',
      account_type: 'checking',
      account_number: '11223-4',
      branch: '0001',
      nickname: 'Conta Pessoal Lucas',
      current_balance: 2001.6,
      credit_limit: 0,
      closing_day: null,
      due_day: null,
      created_at: now,
    },
    {
      id: 'demo-acc-nu-group',
      user_id: DEMO_USERS.lucas,
      group_id: groupId,
      bank_name: 'Nubank',
      account_type: 'checking',
      account_number: '94812-3',
      branch: '0001',
      nickname: 'Conta Conjunta Casa',
      current_balance: 4932.2,
      credit_limit: 0,
      closing_day: null,
      due_day: null,
      created_at: now,
    },
    {
      id: 'demo-acc-c6-card',
      user_id: DEMO_USERS.maria,
      group_id: groupId,
      bank_name: 'C6 Bank',
      account_type: 'credit_card',
      account_number: '4829',
      branch: '',
      nickname: 'Cartão Família C6',
      current_balance: 532.3,
      credit_limit: 8000,
      closing_day: 5,
      due_day: 12,
      created_at: now,
    },
  ];

  const scheduledItems: ScheduledItem[] = [
    {
      id: 'demo-sched-1',
      user_id: DEMO_USERS.lucas,
      group_id: groupId,
      bank_account_id: 'demo-acc-nu-group',
      category_id: 'cat-exp-transport',
      kind: 'financing',
      type: 'expense',
      title: 'Financiamento do Carro',
      amount: 1380.0,
      total_installments: 48,
      paid_installments: 18,
      due_day: 10,
      next_due_date: monthDate(10),
      last_paid_date: monthDate(10, -1),
      status: 'active',
      notes: 'Parcelas fixas em débito automático',
      created_at: now,
    },
    {
      id: 'demo-sched-2',
      user_id: DEMO_USERS.maria,
      group_id: groupId,
      bank_account_id: 'demo-acc-c6-card',
      category_id: 'cat-exp-home',
      kind: 'debt_installment',
      type: 'expense',
      title: 'Sofá Sala (Parcelado Cartão)',
      amount: 320.0,
      total_installments: 10,
      paid_installments: 3,
      due_day: 12,
      next_due_date: monthDate(12),
      last_paid_date: monthDate(12, -1),
      status: 'active',
      notes: 'Fatura C6 final 4829',
      created_at: now,
    },
    {
      id: 'demo-sched-3',
      user_id: DEMO_USERS.lucas,
      group_id: groupId,
      bank_account_id: 'demo-acc-nu-group',
      category_id: 'cat-exp-bills',
      kind: 'recurring',
      type: 'expense',
      title: 'Energia + Internet Fibra',
      amount: 465.2,
      total_installments: null,
      paid_installments: 0,
      due_day: 15,
      next_due_date: monthDate(15),
      last_paid_date: monthDate(15, -1),
      status: 'active',
      notes: 'Despesa recorrente mensal da casa',
      created_at: now,
    },
    {
      id: 'demo-sched-4',
      user_id: DEMO_USERS.lucas,
      group_id: groupId,
      bank_account_id: 'demo-acc-nu-group',
      category_id: 'cat-inc-salary',
      kind: 'scheduled',
      type: 'income',
      title: 'Salário Lucas (Programado)',
      amount: 5800.0,
      total_installments: null,
      paid_installments: 0,
      due_day: 5,
      next_due_date: monthDate(5, 1),
      last_paid_date: monthDate(1),
      status: 'active',
      notes: 'Recebimento mensal previsto',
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
    bankAccounts,
    bankStatements: [],
    scheduledItems,
    transactionSplits: [
      { id: 'sp-demo-1', transaction_id: 'tx-g-4', group_id: groupId, user_id: DEMO_USERS.lucas, share_amount: 421.3, share_percent: 50, share_weight: 1, created_at: now },
      { id: 'sp-demo-2', transaction_id: 'tx-g-4', group_id: groupId, user_id: DEMO_USERS.maria, share_amount: 421.3, share_percent: 50, share_weight: 1, created_at: now },
      { id: 'sp-demo-3', transaction_id: 'tx-g-7', group_id: groupId, user_id: DEMO_USERS.lucas, share_amount: 373.34, share_percent: 33.34, share_weight: 1, created_at: now },
      { id: 'sp-demo-4', transaction_id: 'tx-g-7', group_id: groupId, user_id: DEMO_USERS.maria, share_amount: 373.33, share_percent: 33.33, share_weight: 1, created_at: now },
      { id: 'sp-demo-5', transaction_id: 'tx-g-7', group_id: groupId, user_id: DEMO_USERS.pedro, share_amount: 373.33, share_percent: 33.33, share_weight: 1, created_at: now },
    ],
    groupSettlements: [],
    investmentSimulations: [
      {
        id: 'demo-sim-group-1',
        user_id: DEMO_USERS.lucas,
        group_id: groupId,
        title: 'Reserva de Emergência da Família',
        product_id: 'tesouro_selic',
        initial_amount: 5000,
        monthly_contribution: 400,
        term_value: 2,
        term_unit: 'years',
        custom_rate: 0.05,
        selic_rate: 13.75,
        cdi_rate: 13.65,
        ipca_rate: 4.63,
        tr_rate: 0.1,
        notes: 'Fundo de segurança compartilhado do grupo.',
        created_at: now,
        updated_at: now,
      },
    ],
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
          if (!Array.isArray(parsed.bankAccounts)) parsed.bankAccounts = [];
          if (!Array.isArray(parsed.bankStatements)) parsed.bankStatements = [];
          if (!Array.isArray(parsed.scheduledItems)) parsed.scheduledItems = [];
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

  async signUp(email: string, _password: string, fullName: string, phone: string) {
    const store = loadStore();
    const cleanEmail = email.trim().toLowerCase();
    const normalizedPhone = normalizeBrPhoneE164(phone);
    if (!normalizedPhone) {
      throw new Error('Informe um número de telefone/WhatsApp válido com DDD.');
    }
    const existing = store.profiles.find((p) => p.email.toLowerCase() === cleanEmail);
    if (existing) {
      return { user: null, needsEmailConfirmation: false, alreadyRegistered: true };
    }
    const now = new Date().toISOString();
    const newProfile: Profile = {
      id: uuid(),
      full_name: fullName.trim() || cleanEmail.split('@')[0],
      email: cleanEmail,
      phone: normalizedPhone,
      avatar_url: null,
      monthly_budget_limit: 0,
      privacy_accepted_at: now,
      terms_version: LEGAL_TERMS_VERSION,
      created_at: now,
    };
    store.profiles.push(newProfile);
    store.currentUserId = newProfile.id;
    saveStore(store);
    const user = { id: newProfile.id, email: newProfile.email };
    notifyAuth(store);
    return { user, needsEmailConfirmation: false, alreadyRegistered: false };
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

  async setUserPlanTier(targetUserId: string, planTier: PlanTier): Promise<Profile> {
    return this.updateUserAccessBySuperAdmin(targetUserId, {
      plan_tier: planTier,
      plan_status: 'active',
      plan_expires_at: null,
    });
  },

  async updateUserAccessBySuperAdmin(targetUserId: string, access: UserAccessUpdate): Promise<Profile> {
    const store = loadStore();
    const idx = store.profiles.findIndex((p) => p.id === targetUserId);
    if (idx === -1) throw new Error('Perfil não encontrado.');
    store.profiles[idx] = {
      ...store.profiles[idx],
      plan_tier: access.plan_tier,
      plan_status: access.plan_status,
      plan_expires_at: access.plan_expires_at,
    };
    saveStore(store);
    return { ...store.profiles[idx] };
  },

  async updateGroupAccessBySuperAdmin(groupId: string, access: GroupAccessUpdate): Promise<FamilyGroup> {
    const store = loadStore();
    const idx = store.groups.findIndex((g) => g.id === groupId);
    if (idx === -1) throw new Error('Grupo não encontrado.');
    store.groups[idx] = {
      ...store.groups[idx],
      plan_tier: access.plan_tier,
      plan_status: access.plan_status,
      max_members: Math.max(1, Math.round(access.max_members)),
      plan_expires_at: access.plan_expires_at,
    };
    saveStore(store);
    return { ...store.groups[idx] };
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

  async createGroup(
    userId: string,
    name: string,
    monthlyBudgetLimit: number,
    spaceKind: SpaceKind = 'group',
    groupMode: GroupMode = 'continuous',
    eventDate: string | null = null
  ): Promise<UserGroupMembership> {
    const store = loadStore();
    const existingCodes = new Set(store.groups.map((g) => g.invite_code));
    const group: FamilyGroup = {
      id: uuid(),
      name: name.trim(),
      invite_code: generateCode(existingCodes),
      owner_id: userId,
      monthly_budget_limit: monthlyBudgetLimit,
      space_kind: spaceKind,
      group_mode: spaceKind === 'group' ? groupMode : 'continuous',
      event_date: spaceKind === 'group' && groupMode === 'event' ? eventDate || null : null,
      plan_tier: 'free',
      plan_status: 'active',
      max_members: spaceKind === 'personal' ? 1 : FREE_GROUP_MAX_MEMBERS,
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
      action: spaceKind === 'personal' ? 'personal_account_created' : 'group_created',
      entityType: 'family_groups',
      entityId: group.id,
      summary:
        spaceKind === 'personal'
          ? `Criou a conta individual "${group.name}"`
          : `Criou o grupo familiar "${group.name}"`,
    });
    saveStore(store);
    return { group: { ...group }, membership: { ...membership } };
  },

  async joinGroupByCode(userId: string, inviteCode: string): Promise<string> {
    const store = loadStore();
    const clean = inviteCode.trim().toUpperCase();
    const group = store.groups.find(
      (g) => (g.space_kind ?? 'group') === 'group' && g.invite_code.toUpperCase() === clean
    );
    if (!group) {
      throw new Error('Código de convite inválido ou grupo não encontrado.');
    }
    const existing = getMembership(store, userId, group.id);
    if (!existing) {
      const currentProfile = store.profiles.find((p) => p.id === userId);
      const isSuper = Boolean(currentProfile?.is_super_admin);
      const memberCount = store.members.filter((m) => m.group_id === group.id).length;
      const limit = getEffectiveGroupMaxMembers(group, 'supabase');
      if (memberCount >= limit && !isSuper) {
        throw new Error(
          `Este grupo atingiu o limite de ${limit} pessoas do pacote atual. O administrador pode assinar um pacote maior (2, 5, 15 ou 50 pessoas).`
        );
      }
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

  async rotatePublicSplitToken(groupId: string): Promise<string> {
    const store = loadStore();
    const idx = store.groups.findIndex((g) => g.id === groupId);
    if (idx === -1) throw new Error('Grupo não encontrado.');
    const token = uuid().replace(/-/g, '').slice(0, 24);
    store.groups[idx].public_split_token = token;
    saveStore(store);
    return token;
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

  async deleteCategory(categoryId: string): Promise<void> {
    const store = loadStore();
    store.categories = store.categories.filter((c) => c.id !== categoryId);
    store.transactions = store.transactions.map((t) =>
      t.category_id === categoryId ? { ...t, category_id: null } : t
    );
    store.scheduledItems = store.scheduledItems.map((s) =>
      s.category_id === categoryId ? { ...s, category_id: null } : s
    );
    saveStore(store);
  },

  async updateHiddenCategories(
    userId: string,
    groupId: string | null,
    hiddenIds: string[]
  ): Promise<string[]> {
    const clean = Array.from(new Set(hiddenIds.map((id) => id.trim()).filter(Boolean)));
    const store = loadStore();
    if (groupId) {
      store.groups = store.groups.map((g) =>
        g.id === groupId ? { ...g, hidden_category_ids: clean } : g
      );
    } else {
      store.profiles = store.profiles.map((p) =>
        p.id === userId ? { ...p, hidden_category_ids: clean } : p
      );
    }
    saveStore(store);
    return clean;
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
        splits: (store.transactionSplits ?? []).filter((s) => s.transaction_id === tx.id),
      }));
  },

  async getTransactionsByDateRange(
    userId: string,
    groupId: string | null,
    startDate: string,
    endDate: string
  ): Promise<TransactionWithRelations[]> {
    const store = loadStore();
    const membership = groupId ? getMembership(store, userId, groupId) : undefined;
    if (groupId && !membership) {
      throw new Error('Você não tem permissão para acessar este grupo.');
    }
    const canViewAllGroupTx =
      !groupId || membership?.role === 'admin' || membership?.can_view_group_balance === true;

    return store.transactions
      .filter((tx) => {
        if (!groupId) {
          if (tx.group_id !== null || tx.user_id !== userId) return false;
        } else {
          if (tx.group_id !== groupId) return false;
          if (!canViewAllGroupTx && tx.user_id !== userId) return false;
        }
        return tx.transaction_date >= startDate && tx.transaction_date <= endDate;
      })
      .sort((a, b) => b.transaction_date.localeCompare(a.transaction_date))
      .map((tx) => ({
        ...tx,
        author: store.profiles.find((p) => p.id === tx.user_id) ?? null,
        category: store.categories.find((c) => c.id === tx.category_id) ?? null,
        splits: (store.transactionSplits ?? []).filter((s) => s.transaction_id === tx.id),
      }));
  },

  async getBalanceBeforeDate(
    userId: string,
    groupId: string | null,
    beforeDateIso: string
  ): Promise<number> {
    const store = loadStore();
    const membership = groupId ? getMembership(store, userId, groupId) : undefined;
    if (groupId && !membership) {
      throw new Error('Você não tem permissão para acessar este grupo.');
    }
    const canViewAllGroupTx =
      !groupId || membership?.role === 'admin' || membership?.can_view_group_balance === true;

    let total = 0;
    for (const tx of store.transactions) {
      if (!groupId) {
        if (tx.group_id !== null || tx.user_id !== userId) continue;
      } else {
        if (tx.group_id !== groupId) continue;
        if (!canViewAllGroupTx && tx.user_id !== userId) continue;
      }
      if (tx.transaction_date >= beforeDateIso || tx.is_settlement) continue;
      total += tx.type === 'income' ? Number(tx.amount) || 0 : -(Number(tx.amount) || 0);
    }

    return Math.round(total * 100) / 100;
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
      created_at: new Date().toISOString(),
    };
    store.transactions.push(tx);
    if (input.group_id && input.split_mode && input.split_mode !== 'none' && input.splits && input.splits.length > 0) {
      await this.saveTransactionSplits(tx.id, input.group_id, input.splits);
    }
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

  async createTransactionsBatch(userId: string, inputs: TransactionInput[]): Promise<Transaction[]> {
    if (inputs.length === 0) return [];
    const store = loadStore();
    const batchGroupId = inputs[0]?.group_id ?? null;
    const existingWorkspaceTxs = store.transactions.filter((t) =>
      batchGroupId ? t.group_id === batchGroupId : t.group_id === null && t.user_id === userId
    );
    const existingExternalIds = new Set<string>();
    const existingFingerprintCounts = new Map<string, number>();
    for (const tx of existingWorkspaceTxs) {
      if (tx.external_id) existingExternalIds.add(tx.external_id);
      const fp = buildTransactionFingerprint(
        tx.transaction_date,
        tx.type,
        tx.amount,
        tx.description
      );
      existingFingerprintCounts.set(fp, (existingFingerprintCounts.get(fp) ?? 0) + 1);
    }

    const created: Transaction[] = [];
    for (const input of inputs) {
      if (input.external_id && existingExternalIds.has(input.external_id)) {
        continue;
      }
      const fp = buildTransactionFingerprint(
        input.transaction_date,
        input.type,
        input.amount,
        input.description.trim()
      );
      const existingCount = existingFingerprintCounts.get(fp) ?? 0;
      if (existingCount > 0 && (input.bank_statement_id || input.external_id)) {
        existingFingerprintCounts.set(fp, existingCount - 1);
        continue;
      }
      if (input.external_id) {
        existingExternalIds.add(input.external_id);
      }
      created.push(await this.createTransaction(userId, input));
    }
    return created;
  },

  async updateTransaction(transactionId: string, updates: Partial<TransactionInput>): Promise<Transaction> {
    const store = loadStore();
    const idx = store.transactions.findIndex((t) => t.id === transactionId);
    if (idx === -1) throw new Error('Lançamento não encontrado.');
    const { splits, ...rest } = updates;
    store.transactions[idx] = {
      ...store.transactions[idx],
      ...rest,
      ...(rest.description !== undefined ? { description: rest.description.trim() } : {}),
    };
    saveStore(store);
    const updated = store.transactions[idx];
    if (updated.group_id && (updates.split_mode === 'none' || splits !== undefined)) {
      await this.saveTransactionSplits(
        updated.id,
        updated.group_id,
        updates.split_mode === 'none' ? [] : splits ?? []
      );
    }
    return { ...updated };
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
    const store = loadStore();
    const nowIso = new Date().toISOString();
    for (const u of updates) {
      const idx = store.transactions.findIndex((t) => t.id === u.id);
      if (idx !== -1) {
        store.transactions[idx] = {
          ...store.transactions[idx],
          reconciled: true,
          reconciled_at: nowIso,
          bank_statement_id: u.bankStatementId,
          ...(u.bankAccountId !== undefined ? { bank_account_id: u.bankAccountId } : {}),
          bank_name: u.bankName,
          ...(u.externalId ? { external_id: u.externalId } : {}),
          ...(u.counterpartyName ? { counterparty_name: u.counterpartyName } : {}),
          ...(u.counterpartyDocument ? { counterparty_document: u.counterpartyDocument } : {}),
          ...(u.counterpartyBank ? { counterparty_bank: u.counterpartyBank } : {}),
          ...(u.paymentMethod ? { payment_method: u.paymentMethod } : {}),
          ...(u.statementDetails ? { statement_details: u.statementDetails } : {}),
        };
      }
    }
    saveStore(store);
  },

  async deleteTransaction(transactionId: string): Promise<void> {
    const store = loadStore();
    store.transactions = store.transactions.filter((t) => t.id !== transactionId);
    store.transactionSplits = (store.transactionSplits ?? []).filter((s) => s.transaction_id !== transactionId);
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

  async getBankAccounts(userId: string, groupId: string | null): Promise<BankAccount[]> {
    const store = loadStore();
    return (store.bankAccounts ?? [])
      .filter((a) => (groupId ? a.group_id === groupId : a.group_id === null && a.user_id === userId))
      .map((a) => ({ ...a }));
  },

  async createBankAccount(userId: string, input: BankAccountInput): Promise<BankAccount> {
    const store = loadStore();
    const acc: BankAccount = {
      id: uuid(),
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
      created_at: new Date().toISOString(),
    };
    if (!Array.isArray(store.bankAccounts)) store.bankAccounts = [];
    store.bankAccounts.push(acc);
    saveStore(store);
    return { ...acc };
  },

  async updateBankAccount(accountId: string, updates: Partial<BankAccountInput>): Promise<BankAccount> {
    const store = loadStore();
    const idx = (store.bankAccounts ?? []).findIndex((a) => a.id === accountId);
    if (idx === -1) throw new Error('Conta bancária não encontrada.');
    const cleaned = {
      ...updates,
      ...(updates.bank_name !== undefined ? { bank_name: updates.bank_name.trim() } : {}),
      ...(updates.nickname !== undefined ? { nickname: updates.nickname.trim() } : {}),
    };
    store.bankAccounts[idx] = { ...store.bankAccounts[idx], ...cleaned };
    if (cleaned.bank_name) {
      store.bankStatements = (store.bankStatements ?? []).map((st) =>
        st.bank_account_id === accountId ? { ...st, bank_name: cleaned.bank_name! } : st
      );
      store.transactions = store.transactions.map((tx) =>
        tx.bank_account_id === accountId ? { ...tx, bank_name: cleaned.bank_name! } : tx
      );
    }
    saveStore(store);
    return { ...store.bankAccounts[idx] };
  },

  async deleteBankAccount(accountId: string): Promise<void> {
    const store = loadStore();
    store.bankAccounts = (store.bankAccounts ?? []).filter((a) => a.id !== accountId);
    saveStore(store);
  },

  async getBankStatements(userId: string, groupId: string | null): Promise<BankStatement[]> {
    const store = loadStore();
    return (store.bankStatements ?? [])
      .filter((s) => (groupId ? s.group_id === groupId : s.group_id === null && s.user_id === userId))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  async createBankStatement(userId: string, input: BankStatementInput): Promise<BankStatement> {
    const store = loadStore();
    const stmt: BankStatement = {
      id: uuid(),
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
      created_at: new Date().toISOString(),
    };
    if (!Array.isArray(store.bankStatements)) store.bankStatements = [];
    store.bankStatements.unshift(stmt);
    saveStore(store);
    return { ...stmt };
  },

  async getScheduledItems(userId: string, groupId: string | null): Promise<ScheduledItem[]> {
    const store = loadStore();
    return (store.scheduledItems ?? [])
      .filter((s) => (groupId ? s.group_id === groupId : s.group_id === null && s.user_id === userId))
      .sort((a, b) => a.next_due_date.localeCompare(b.next_due_date));
  },

  async createScheduledItem(userId: string, input: ScheduledItemInput): Promise<ScheduledItem> {
    const store = loadStore();
    const item: ScheduledItem = {
      id: uuid(),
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
      created_at: new Date().toISOString(),
    };
    if (!Array.isArray(store.scheduledItems)) store.scheduledItems = [];
    store.scheduledItems.push(item);
    saveStore(store);
    return { ...item };
  },

  async updateScheduledItem(itemId: string, updates: Partial<ScheduledItemInput>): Promise<ScheduledItem> {
    const store = loadStore();
    const idx = (store.scheduledItems ?? []).findIndex((s) => s.id === itemId);
    if (idx === -1) throw new Error('Programação não encontrada.');
    store.scheduledItems[idx] = { ...store.scheduledItems[idx], ...updates };
    saveStore(store);
    return { ...store.scheduledItems[idx] };
  },

  async deleteScheduledItem(itemId: string): Promise<void> {
    const store = loadStore();
    store.scheduledItems = (store.scheduledItems ?? []).filter((s) => s.id !== itemId);
    saveStore(store);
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

  async getInvestmentSimulations(
    userId: string,
    groupId: string | null
  ): Promise<InvestmentSimulation[]> {
    const store = loadStore();
    const list = store.investmentSimulations ?? [];
    return list
      .filter((s) => (groupId ? s.group_id === groupId : s.group_id === null && s.user_id === userId))
      .map((s) => {
        const creator = store.profiles.find((p) => p.id === s.user_id);
        return {
          ...s,
          creator_name: groupId ? creator?.full_name || 'Membro' : undefined,
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  async createInvestmentSimulation(
    userId: string,
    input: InvestmentSimulationInput
  ): Promise<InvestmentSimulation> {
    const store = loadStore();
    if (input.group_id && !getMembership(store, userId, input.group_id)) {
      throw new Error('Você não pertence a este grupo.');
    }
    const now = new Date().toISOString();
    const sim: InvestmentSimulation = {
      id: uuid(),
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
      created_at: now,
      updated_at: now,
    };
    if (!store.investmentSimulations) {
      store.investmentSimulations = [];
    }
    store.investmentSimulations.unshift(sim);
    saveStore(store);
    const creator = store.profiles.find((p) => p.id === userId);
    return {
      ...sim,
      creator_name: input.group_id ? creator?.full_name || 'Membro' : undefined,
    };
  },

  async deleteInvestmentSimulation(simulationId: string): Promise<void> {
    const store = loadStore();
    store.investmentSimulations = (store.investmentSimulations ?? []).filter(
      (s) => s.id !== simulationId
    );
    saveStore(store);
  },

  async getGroupSplitData(groupId: string): Promise<{
    splitTransactions: TransactionWithRelations[];
    splits: TransactionSplit[];
    settlements: GroupSettlement[];
  }> {
    const store = loadStore();
    const splits = (store.transactionSplits ?? []).filter((s) => s.group_id === groupId).map((s) => ({ ...s }));
    const settlements = (store.groupSettlements ?? [])
      .filter((st) => st.group_id === groupId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((st) => ({ ...st }));

    const splitsByTx = new Map<string, TransactionSplit[]>();
    for (const sp of splits) {
      const list = splitsByTx.get(sp.transaction_id) ?? [];
      list.push(sp);
      splitsByTx.set(sp.transaction_id, list);
    }

    const splitTransactions = store.transactions
      .filter((tx) => tx.group_id === groupId && tx.type === 'expense' && !tx.is_settlement && tx.split_mode && tx.split_mode !== 'none')
      .map((tx) => ({
        ...tx,
        author: store.profiles.find((p) => p.id === tx.user_id) ?? null,
        category: store.categories.find((c) => c.id === tx.category_id) ?? null,
        splits: splitsByTx.get(tx.id) ?? [],
      }));

    return { splitTransactions, splits, settlements };
  },

  async saveTransactionSplits(
    transactionId: string,
    groupId: string,
    splits: TransactionSplitInput[]
  ): Promise<TransactionSplit[]> {
    const store = loadStore();
    const now = new Date().toISOString();
    store.transactionSplits = (store.transactionSplits ?? []).filter((s) => s.transaction_id !== transactionId);
    const created: TransactionSplit[] = splits.map((s) => ({
      id: uuid(),
      transaction_id: transactionId,
      group_id: groupId,
      user_id: s.user_id,
      share_amount: Number(s.share_amount),
      share_weight: s.share_weight ?? null,
      share_percent: s.share_percent ?? null,
      created_at: now,
    }));
    store.transactionSplits.push(...created);
    saveStore(store);
    return created.map((s) => ({ ...s }));
  },

  async recordGroupSettlement(userId: string, input: GroupSettlementInput): Promise<GroupSettlement> {
    const store = loadStore();
    const now = new Date().toISOString();
    let mirroredTxId: string | null = null;
    if (input.mirror_to_ledger) {
      const tx: Transaction = {
        id: uuid(),
        user_id: input.from_user_id,
        group_id: input.group_id,
        category_id: null,
        type: 'expense',
        amount: input.amount,
        description: input.notes?.trim() || 'Acerto Pix de rateio no grupo',
        transaction_date: now.slice(0, 10),
        paid_by_user_id: input.from_user_id,
        split_mode: 'none',
        is_settlement: true,
        source: 'app',
        created_at: now,
      };
      store.transactions.push(tx);
      mirroredTxId = tx.id;
    }
    const settlement: GroupSettlement = {
      id: uuid(),
      group_id: input.group_id,
      from_user_id: input.from_user_id,
      to_user_id: input.to_user_id,
      amount: Number(input.amount),
      status: input.status ?? 'paid',
      pix_payload: input.pix_payload ?? null,
      notes: (input.notes ?? '').trim(),
      paid_at: (input.status ?? 'paid') === 'paid' ? now : null,
      confirmed_by_user_id: userId,
      mirrored_tx_id: mirroredTxId,
      created_at: now,
    };
    if (!store.groupSettlements) store.groupSettlements = [];
    store.groupSettlements.unshift(settlement);
    saveStore(store);
    return { ...settlement };
  },

  async exportUserPersonalData(userId: string) {
    const store = loadStore();
    const profile = store.profiles.find((p) => p.id === userId);
    if (!profile) throw new Error('Perfil não encontrado.');
    const memberships = await this.getUserGroups(userId);
    return buildLgpdExportPayload({
      profile: { ...profile },
      memberships,
      transactions: store.transactions.filter((t) => t.user_id === userId).map((t) => ({ ...t })),
      bankAccounts: store.bankAccounts.filter((a) => a.user_id === userId).map((a) => ({ ...a })),
      bankStatements: store.bankStatements.filter((s) => s.user_id === userId).map((s) => ({ ...s })),
      scheduledItems: store.scheduledItems.filter((s) => s.user_id === userId).map((s) => ({ ...s })),
      goals: store.goals.filter((g) => g.user_id === userId).map((g) => ({ ...g })),
      auditLogs: (store.auditLogs ?? []).filter((l) => l.user_id === userId).map((l) => ({ ...l })),
    });
  },

  async getCategoryBudgets(userId: string, groupId: string | null): Promise<CategoryBudget[]> {
    const store = loadStore();
    const list = store.categoryBudgets ?? [];
    return list
      .filter((b) => (groupId ? b.group_id === groupId : b.group_id === null && b.user_id === userId))
      .map((b) => ({ ...b }));
  },

  async upsertCategoryBudget(userId: string, input: CategoryBudgetInput): Promise<CategoryBudget> {
    const store = loadStore();
    if (!store.categoryBudgets) store.categoryBudgets = [];
    const nowIso = new Date().toISOString();
    const idx = store.categoryBudgets.findIndex((b) =>
      input.group_id
        ? b.group_id === input.group_id && b.category_id === input.category_id
        : b.group_id === null && b.user_id === userId && b.category_id === input.category_id
    );
    if (idx !== -1) {
      store.categoryBudgets[idx] = {
        ...store.categoryBudgets[idx],
        monthly_limit: Math.max(0, Number(input.monthly_limit) || 0),
        bucket: input.bucket,
        updated_at: nowIso,
      };
      saveStore(store);
      return { ...store.categoryBudgets[idx] };
    }
    const created: CategoryBudget = {
      id: uuid(),
      user_id: userId,
      group_id: input.group_id,
      category_id: input.category_id,
      monthly_limit: Math.max(0, Number(input.monthly_limit) || 0),
      bucket: input.bucket,
      created_at: nowIso,
      updated_at: nowIso,
    };
    store.categoryBudgets.push(created);
    saveStore(store);
    return { ...created };
  },

  async deleteCategoryBudget(budgetId: string): Promise<void> {
    const store = loadStore();
    store.categoryBudgets = (store.categoryBudgets ?? []).filter((b) => b.id !== budgetId);
    saveStore(store);
  },
};
