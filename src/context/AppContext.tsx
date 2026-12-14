import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { addMonthsToISO, formatMonthYear, getCurrentMonthPeriod, getTodayISO, shiftMonthPeriod } from '../lib/format';
import { downloadLgpdJsonExport } from '../lib/lgpd';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  FREE_GROUP_MAX_MEMBERS,
  getEffectiveGroupMaxMembers,
  getGroupPlanTierLabel,
  hasProAccessInWorkspace,
  isGroupPlanActive,
  isProPlanActive,
} from '../lib/plans';
import { syncCustomerToAsaas } from '../services/asaasService';
import type { AuthUser, DataService, GroupAccessUpdate, UserAccessUpdate } from '../services/dataService';
import { demoService, resetDemoData, switchDemoUser } from '../services/demoService';
import { trackCampaignSignupRef } from '../services/evolutionService';
import { requestAccountDeletion } from '../services/lgpdService';
import { supabaseService } from '../services/supabaseService';
import {
  computeCategoryBudgetSummary,
  type CategoryBudgetSummary,
} from '../lib/categoryBudgets';
import {
  computeCashflowForecast,
  type CashflowForecastResult,
} from '../lib/cashflowForecast';
import { addDaysIso } from '../lib/creditCard';
import { isOpeningBalanceTransaction } from '../lib/finance';
import {
  computeOnboardingGuide,
  readGuideModePreference,
  writeGuideModePreference,
  type GuideStep,
  type OnboardingGuideState,
} from '../lib/onboardingGuide';
import {
  calculateGroupSplitSummary,
  computeExpenseSplits,
  type GroupSplitSummary,
} from '../lib/splits';
import {
  notifyGroupSplitViaWhatsApp,
  getWhatsAppAssistantStatus,
} from '../services/whatsappAssistantService';
import type {
  AuditLog,
  BankAccount,
  BankAccountInput,
  BankAccountType,
  BankStatement,
  Category,
  CategoryBudget,
  CategoryBudgetInput,
  FamilyMemberWithProfile,
  Goal,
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
  StatementFileFormat,
  Transaction,
  TransactionInput,
  TransactionSplit,
  TransactionType,
  TransactionWithRelations,
  UserGroupMembership,
  Workspace,
} from '../types/database';
import { deterministicExternalId, type ParsedStatementEntry } from '../lib/bankStatement';

export type AppMode = 'supabase' | 'demo';
export type NavTab = 'home' | 'ledger' | 'goals' | 'investments' | 'family' | 'admin';

export type ReceiptEditAction =
  | { action: 'replace'; dataUrl: string; groupId: string | null; oldReceiptPath?: string | null }
  | { action: 'remove'; oldReceiptPath?: string | null };

export interface ReconciliationApplyParams {
  groupId: string | null;
  bankName: string;
  accountType: BankAccountType;
  accountNumber: string;
  branch: string;
  autoCreateAccount: boolean;
  bankAccountId: string | null;
  fileName: string;
  fileFormat: StatementFileFormat;
  periodStart: string | null;
  periodEnd: string | null;
  openingBalance: number | null;
  closingBalance: number | null;
  totalIncome: number;
  totalExpense: number;
  includeOpeningBalance: boolean;
  newEntries: ParsedStatementEntry[];
  matchedUpdates: Array<{
    id: string;
    externalId?: string | null;
    counterpartyName?: string | null;
    counterpartyDocument?: string | null;
    counterpartyBank?: string | null;
    paymentMethod?: string | null;
    statementDetails?: string | null;
  }>;
}

interface ToastMessage {
  id: number;
  type: 'success' | 'error' | 'info';
  text: string;
}

const MODE_STORAGE_KEY = 'famicash_app_mode';
const WORKSPACE_STORAGE_KEY = 'famicash_active_workspace';
const PENDING_INVITE_KEY = 'famicash_pending_invite';
const PENDING_REF_KEY = 'famicash_campaign_ref';
const SPACE_CHOSEN_KEY = 'famicash_space_chosen_user';
const HIDE_VALUES_STORAGE_PREFIX = 'famicash_hide_values_v1';

function readHideValuesPreference(userId?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (userId) {
      const userVal = window.localStorage.getItem(`${HIDE_VALUES_STORAGE_PREFIX}:${userId}`);
      if (userVal === '1') return true;
      if (userVal === '0') return false;
    }
    return window.localStorage.getItem(`${HIDE_VALUES_STORAGE_PREFIX}:last`) === '1';
  } catch {
    return false;
  }
}

function writeHideValuesPreference(hidden: boolean, userId?: string | null): void {
  if (typeof window === 'undefined') return;
  const serialized = hidden ? '1' : '0';
  try {
    window.localStorage.setItem(`${HIDE_VALUES_STORAGE_PREFIX}:last`, serialized);
    if (userId) {
      window.localStorage.setItem(`${HIDE_VALUES_STORAGE_PREFIX}:${userId}`, serialized);
    }
  } catch {
    // ignore storage errors
  }
}

interface AppContextValue {
  mode: AppMode;
  isInitializing: boolean;
  isLoadingData: boolean;
  user: AuthUser | null;
  profile: Profile | null;
  groups: UserGroupMembership[];
  personalAccounts: UserGroupMembership[];
  sharedGroups: UserGroupMembership[];
  workspace: Workspace;
  isSharedGroup: boolean;
  isPrivateAccount: boolean;
  activeSpaceName: string;
  needsWorkspaceSelection: boolean;
  activeTab: NavTab;
  period: MonthPeriod;
  members: FamilyMemberWithProfile[];
  categories: Category[];
  allWorkspaceCategories: Category[];
  hiddenCategoryIds: string[];
  transactions: TransactionWithRelations[];
  rollingTransactions: TransactionWithRelations[];
  previousBalance: number;
  categoryBudgets: CategoryBudget[];
  categoryBudgetSummary: CategoryBudgetSummary;
  cashflowForecast: CashflowForecastResult;
  goals: GoalWithContributions[];
  bankAccounts: BankAccount[];
  bankStatements: BankStatement[];
  scheduledItems: ScheduledItem[];
  investmentSimulations: InvestmentSimulation[];
  splitTransactions: TransactionWithRelations[];
  groupSplits: TransactionSplit[];
  groupSettlements: GroupSettlement[];
  groupSplitSummary: GroupSplitSummary;
  whatsappLinked: boolean;
  guideEnabled: boolean;
  onboardingGuide: OnboardingGuideState;
  activeGuideStep: GuideStep | null;
  pendingInviteCode: string | null;
  toast: ToastMessage | null;
  isGroupAdmin: boolean;
  isSuperAdmin: boolean;
  isPersonalPro: boolean;
  isGroupPro: boolean;
  isPro: boolean;
  activeGroupMaxMembers: number;
  mustChangePassword: boolean;
  canViewGroupBalance: boolean;
  hideValues: boolean;
  allProfiles: Profile[];
  auditLogs: AuditLog[];

  setActiveTab: (tab: NavTab) => void;
  setWorkspaceToPersonal: () => void;
  setWorkspaceToGroup: (groupId: string) => void;
  confirmWorkspaceSelection: (target: { type: 'personal' } | { type: 'group'; groupId: string }) => void;
  openWorkspaceSelection: () => void;
  changeMonth: (delta: number) => void;
  clearToast: () => void;
  showToast: (text: string, type?: ToastMessage['type']) => void;
  toggleHideValues: () => void;
  setGuideEnabled: (enabled: boolean) => void;
  toggleGuideMode: () => void;
  clearPendingInvite: () => void;

  // Auth & Demo controls
  enterDemoMode: () => Promise<void>;
  exitToAuth: () => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
    phone: string
  ) => Promise<{ needsEmailConfirmation: boolean; alreadyRegistered?: boolean }>;
  requestTemporaryPassword: (email: string) => Promise<{ message: string; demoTempPassword?: string }>;
  completePasswordChange: (newPassword: string) => Promise<void>;
  signOut: () => Promise<void>;
  switchDemoProfile: (userId: string) => Promise<void>;
  resetDemo: () => Promise<void>;
  refreshAuditLogs: () => Promise<void>;
  refreshSuperAdminData: () => Promise<void>;

  // Data operations
  refreshWorkspaceData: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshGroups: () => Promise<void>;
  setUserPlanBySuperAdmin: (targetUserId: string, planTier: PlanTier) => Promise<void>;
  updateUserAccessBySuperAdmin: (targetUserId: string, access: UserAccessUpdate) => Promise<void>;
  updateGroupAccessBySuperAdmin: (groupId: string, access: GroupAccessUpdate) => Promise<void>;
  exportMyLgpdData: () => Promise<void>;
  deleteMyAccount: (password: string, confirmation: string) => Promise<void>;
  updateProfile: (
    updates: Partial<
      Pick<
        Profile,
        'full_name' | 'monthly_budget_limit' | 'avatar_url' | 'phone' | 'pix_key_type' | 'pix_key' | 'pix_city'
      >
    >
  ) => Promise<void>;
  createPersonalAccount: (name: string, monthlyBudgetLimit: number) => Promise<void>;
  createGroup: (
    name: string,
    monthlyBudgetLimit: number,
    groupMode?: GroupMode,
    eventDate?: string | null
  ) => Promise<void>;
  joinGroup: (inviteCode: string) => Promise<void>;
  updateGroupBudget: (groupId: string, monthlyBudgetLimit: number) => Promise<void>;
  updateGroupName: (groupId: string, name: string) => Promise<void>;
  updateGroupMode: (groupId: string, groupMode: GroupMode, eventDate?: string | null) => Promise<void>;
  regenerateInviteCode: (groupId: string) => Promise<string>;
  rotatePublicSplitToken: (groupId: string) => Promise<string>;
  recordGroupSettlement: (input: GroupSettlementInput) => Promise<GroupSettlement>;
  getSpaceBankAccounts: (groupId: string | null) => Promise<BankAccount[]>;
  getSpaceCategories: (groupId: string | null) => Promise<Category[]>;
  getSpaceMembers: (groupId: string) => Promise<FamilyMemberWithProfile[]>;
  createCategoryForSpace: (
    groupId: string | null,
    name: string,
    type: TransactionType,
    icon: string
  ) => Promise<Category>;
  refreshWhatsAppLinkBadge: () => Promise<void>;
  toggleMemberBalanceVisibility: (memberId: string, canView: boolean) => Promise<void>;
  removeGroupMember: (memberId: string, isSelf?: boolean) => Promise<void>;
  addCategory: (name: string, type: TransactionType, icon: string) => Promise<Category>;
  removeCategory: (category: Category) => Promise<void>;
  restoreDefaultCategory: (categoryId: string) => Promise<void>;
  addTransaction: (
    input: TransactionInput,
    alsoShareGroupIds?: string | string[] | null,
    receiptDataUrl?: string | null
  ) => Promise<Transaction>;
  addInstallmentTransactions: (inputs: TransactionInput[]) => Promise<Transaction[]>;
  saveCategoryBudget: (input: CategoryBudgetInput) => Promise<CategoryBudget>;
  deleteCategoryBudget: (budgetId: string) => Promise<void>;
  editTransaction: (
    transactionId: string,
    updates: Partial<TransactionInput>,
    receiptChange?: ReceiptEditAction
  ) => Promise<void>;
  removeTransaction: (transactionId: string) => Promise<void>;
  getReceiptUrl: (receiptPath: string) => Promise<string | null>;
  getTransactionsByDateRange: (
    groupId: string | null,
    startDate: string,
    endDate: string
  ) => Promise<TransactionWithRelations[]>;
  getBalanceBeforeDate: (groupId: string | null, beforeDateIso: string) => Promise<number>;
  applyBankReconciliation: (
    params: ReconciliationApplyParams
  ) => Promise<{ importedCount: number; reconciledCount: number }>;
  addBankAccount: (input: BankAccountInput) => Promise<BankAccount>;
  editBankAccount: (accountId: string, updates: Partial<BankAccountInput>) => Promise<void>;
  removeBankAccount: (accountId: string) => Promise<void>;
  addScheduledItem: (input: ScheduledItemInput) => Promise<ScheduledItem>;
  editScheduledItem: (itemId: string, updates: Partial<ScheduledItemInput>) => Promise<void>;
  removeScheduledItem: (itemId: string) => Promise<void>;
  payScheduledItem: (item: ScheduledItem, paymentDate?: string) => Promise<void>;
  addGoal: (input: GoalInput) => Promise<Goal>;
  editGoal: (goalId: string, updates: Partial<Pick<Goal, 'title' | 'target_amount' | 'deadline' | 'status'>>) => Promise<void>;
  removeGoal: (goalId: string) => Promise<void>;
  contributeToGoal: (goalId: string, amount: number) => Promise<void>;
  addInvestmentSimulation: (input: InvestmentSimulationInput) => Promise<InvestmentSimulation>;
  deleteInvestmentSimulation: (simulationId: string) => Promise<void>;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

function getInitialMode(): AppMode {
  if (!isSupabaseConfigured) return 'demo';
  const saved = window.localStorage.getItem(MODE_STORAGE_KEY);
  return saved === 'demo' ? 'demo' : 'supabase';
}

function readStoredPendingInvite(): string | null {
  if (typeof window === 'undefined') return null;
  const fromLocal = window.localStorage.getItem(PENDING_INVITE_KEY)?.trim().toUpperCase();
  if (fromLocal) return fromLocal;
  const fromSession = window.sessionStorage.getItem(PENDING_INVITE_KEY)?.trim().toUpperCase();
  if (fromSession) {
    window.localStorage.setItem(PENDING_INVITE_KEY, fromSession);
    window.sessionStorage.removeItem(PENDING_INVITE_KEY);
    return fromSession;
  }
  return null;
}

function captureCampaignRefFromUrl(): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  const ref = params.get('ref')?.trim();
  if (ref) {
    window.localStorage.setItem(PENDING_REF_KEY, ref);
    params.delete('ref');
    const newSearch = params.toString();
    const newUrl = `${window.location.pathname}${newSearch ? `?${newSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', newUrl);
  }
}

function readInviteFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  captureCampaignRefFromUrl();
  const params = new URLSearchParams(window.location.search);
  const invite = params.get('invite')?.trim().toUpperCase();
  if (invite) {
    window.localStorage.setItem(PENDING_INVITE_KEY, invite);
    window.sessionStorage.removeItem(PENDING_INVITE_KEY);
    params.delete('invite');
    const newSearch = params.toString();
    const newUrl = `${window.location.pathname}${newSearch ? `?${newSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', newUrl);
    return invite;
  }
  return readStoredPendingInvite();
}

async function uploadReceiptWithRetry(uploadFn: () => Promise<string>): Promise<string> {
  try {
    return await uploadFn();
  } catch {
    await new Promise((resolve) => window.setTimeout(resolve, 600));
    return uploadFn();
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<AppMode>(getInitialMode);
  const [isInitializing, setIsInitializing] = useState(true);
  const [isLoadingData, setIsLoadingData] = useState(false);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [groups, setGroups] = useState<UserGroupMembership[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
  });

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [period, setPeriod] = useState<MonthPeriod>(getCurrentMonthPeriod);

  const [members, setMembers] = useState<FamilyMemberWithProfile[]>([]);
  const [rawCategories, setRawCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<TransactionWithRelations[]>([]);
  const [rollingTransactions, setRollingTransactions] = useState<TransactionWithRelations[]>([]);
  const [previousBalance, setPreviousBalance] = useState(0);
  const [categoryBudgets, setCategoryBudgets] = useState<CategoryBudget[]>([]);
  const [goals, setGoals] = useState<GoalWithContributions[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [bankStatements, setBankStatements] = useState<BankStatement[]>([]);
  const [scheduledItems, setScheduledItems] = useState<ScheduledItem[]>([]);
  const [investmentSimulations, setInvestmentSimulations] = useState<InvestmentSimulation[]>([]);
  const [splitTransactions, setSplitTransactions] = useState<TransactionWithRelations[]>([]);
  const [groupSplits, setGroupSplits] = useState<TransactionSplit[]>([]);
  const [groupSettlements, setGroupSettlements] = useState<GroupSettlement[]>([]);
  const [whatsappLinked, setWhatsappLinked] = useState(false);
  const [allProfiles, setAllProfiles] = useState<Profile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(readInviteFromUrl);
  const [needsWorkspaceSelection, setNeedsWorkspaceSelection] = useState(false);
  const [hideValues, setHideValues] = useState<boolean>(() => readHideValuesPreference(null));
  const [guidePreference, setGuidePreference] = useState<boolean | null>(() =>
    readGuideModePreference(null)
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const lastLoadedUserIdRef = useRef<string | null>(null);
  const workspaceFetchSeqRef = useRef(0);
  const joiningInviteRef = useRef<string | null>(null);

  const service: DataService = useMemo(
    () => (mode === 'supabase' && isSupabaseConfigured ? supabaseService : demoService),
    [mode]
  );

  const showToast = useCallback((text: string, type: ToastMessage['type'] = 'success') => {
    setToast({ id: Date.now(), type, text });
  }, []);

  const clearToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    setHideValues(readHideValuesPreference(user?.id ?? null));
    setGuidePreference(readGuideModePreference(user?.id ?? null));
  }, [user?.id]);

  const toggleHideValues = useCallback(() => {
    setHideValues((prev) => {
      const next = !prev;
      writeHideValuesPreference(next, user?.id ?? null);
      return next;
    });
  }, [user?.id]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const workspace: Workspace = useMemo(() => {
    if (!selectedGroupId) return { type: 'personal' };
    const found = groups.find((g) => g.group.id === selectedGroupId);
    if (!found) return { type: 'personal' };
    return { type: 'group', group: found.group, membership: found.membership };
  }, [selectedGroupId, groups]);

  const personalAccounts = useMemo(
    () => groups.filter((g) => g.group.space_kind === 'personal'),
    [groups]
  );

  const sharedGroups = useMemo(
    () => groups.filter((g) => (g.group.space_kind ?? 'group') === 'group'),
    [groups]
  );

  const isSharedGroup =
    workspace.type === 'group' && (workspace.group.space_kind ?? 'group') === 'group';
  const isPrivateAccount = !isSharedGroup;
  const activeSpaceName =
    workspace.type === 'personal' ? 'Minha Conta (Principal)' : workspace.group.name;

  const hiddenCategoryIds = useMemo(
    () =>
      workspace.type === 'group'
        ? workspace.group.hidden_category_ids ?? []
        : profile?.hidden_category_ids ?? [],
    [workspace, profile]
  );

  const categories = useMemo(() => {
    if (hiddenCategoryIds.length === 0) return rawCategories;
    const hiddenSet = new Set(hiddenCategoryIds);
    return rawCategories.filter((cat) => !hiddenSet.has(cat.id));
  }, [rawCategories, hiddenCategoryIds]);

  const isSuperAdmin = Boolean(profile?.is_super_admin);
  const activeSharedGroupObj =
    isSharedGroup && workspace.type === 'group' ? workspace.group : null;
  const isPersonalPro = isProPlanActive(profile, mode);
  const isGroupPro = isGroupPlanActive(activeSharedGroupObj, mode);
  const isPro = hasProAccessInWorkspace(profile, activeSharedGroupObj, mode);
  const activeGroupMaxMembers = activeSharedGroupObj
    ? getEffectiveGroupMaxMembers(activeSharedGroupObj, mode)
    : FREE_GROUP_MAX_MEMBERS;
  const mustChangePassword = Boolean(profile?.must_change_password);
  const isGroupAdmin =
    isSuperAdmin || (workspace.type === 'group' && workspace.membership.role === 'admin');
  const canViewGroupBalance =
    isSuperAdmin ||
    isPrivateAccount ||
    (workspace.type === 'group' &&
      (workspace.membership.role === 'admin' || workspace.membership.can_view_group_balance));

  const clearWorkspaceScopedData = useCallback(() => {
    setMembers([]);
    setRawCategories([]);
    setTransactions([]);
    setRollingTransactions([]);
    setPreviousBalance(0);
    setCategoryBudgets([]);
    setGoals([]);
    setBankAccounts([]);
    setBankStatements([]);
    setScheduledItems([]);
    setInvestmentSimulations([]);
    setSplitTransactions([]);
    setGroupSplits([]);
    setGroupSettlements([]);
  }, []);

  const selectedGroupIdRef = useRef<string | null>(selectedGroupId);
  selectedGroupIdRef.current = selectedGroupId;

  const setWorkspaceToPersonal = useCallback(() => {
    window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    if (selectedGroupIdRef.current === null) return;
    selectedGroupIdRef.current = null;
    workspaceFetchSeqRef.current += 1;
    clearWorkspaceScopedData();
    setSelectedGroupId(null);
  }, [clearWorkspaceScopedData]);

  const setWorkspaceToGroup = useCallback(
    (groupId: string) => {
      window.localStorage.setItem(WORKSPACE_STORAGE_KEY, groupId);
      if (selectedGroupIdRef.current === groupId) return;
      selectedGroupIdRef.current = groupId;
      workspaceFetchSeqRef.current += 1;
      clearWorkspaceScopedData();
      setSelectedGroupId(groupId);
    },
    [clearWorkspaceScopedData]
  );

  const confirmWorkspaceSelection = useCallback(
    (target: { type: 'personal' } | { type: 'group'; groupId: string }) => {
      if (target.type === 'personal') {
        setWorkspaceToPersonal();
      } else {
        setWorkspaceToGroup(target.groupId);
      }
      if (user) {
        window.sessionStorage.setItem(SPACE_CHOSEN_KEY, user.id);
      }
      setNeedsWorkspaceSelection(false);
    },
    [user, setWorkspaceToPersonal, setWorkspaceToGroup]
  );

  const openWorkspaceSelection = useCallback(() => {
    window.sessionStorage.removeItem(SPACE_CHOSEN_KEY);
    setNeedsWorkspaceSelection(true);
  }, []);

  const clearPendingInvite = useCallback(() => {
    setPendingInviteCode(null);
    window.localStorage.removeItem(PENDING_INVITE_KEY);
    window.sessionStorage.removeItem(PENDING_INVITE_KEY);
  }, []);

  const loadUserBase = useCallback(
    async (authUser: AuthUser | null) => {
      lastLoadedUserIdRef.current = authUser?.id ?? null;
      if (!authUser) {
        workspaceFetchSeqRef.current += 1;
        setProfile(null);
        setGroups([]);
        clearWorkspaceScopedData();
        setAllProfiles([]);
        setAuditLogs([]);
        setNeedsWorkspaceSelection(false);
        service.clearReceiptUrlCache?.();
        return;
      }

      const loadedProfile = await service.getProfile(authUser.id);
      const isSuper = Boolean(loadedProfile.is_super_admin);

      if (mode === 'supabase') {
        const pendingRef = window.localStorage.getItem(PENDING_REF_KEY)?.trim();
        if (pendingRef) {
          window.localStorage.removeItem(PENDING_REF_KEY);
          trackCampaignSignupRef(pendingRef).catch(() => undefined);
        }
      }

      let joinedGroupId: string | null = null;
      const pendingCode = readStoredPendingInvite();
      if (pendingCode && joiningInviteRef.current !== pendingCode) {
        joiningInviteRef.current = pendingCode;
        clearPendingInvite();
        try {
          joinedGroupId = await service.joinGroupByCode(authUser.id, pendingCode);
          await service
            .recordAuditLog({
              userId: authUser.id,
              actorEmail: loadedProfile.email,
              actorName: loadedProfile.full_name,
              groupId: joinedGroupId,
              action: 'group_joined_via_invite',
              entityType: 'family_members',
              entityId: joinedGroupId,
              summary: `Entrou no grupo via link de convite (${pendingCode})`,
            })
            .catch(() => undefined);
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : 'Não foi possível entrar no grupo convidado.';
          showToast(msg, 'error');
        } finally {
          joiningInviteRef.current = null;
        }
      }

      const [loadedGroups, loadedAllProfiles] = await Promise.all([
        isSuper ? service.getAllGroupsForSuperAdmin(authUser.id) : service.getUserGroups(authUser.id),
        isSuper ? service.getAllProfilesForSuperAdmin() : Promise.resolve([]),
      ]);

      setProfile(loadedProfile);
      setGroups(loadedGroups);
      setAllProfiles(loadedAllProfiles);

      if (joinedGroupId) {
        setWorkspaceToGroup(joinedGroupId);
        window.sessionStorage.setItem(SPACE_CHOSEN_KEY, authUser.id);
        setNeedsWorkspaceSelection(false);
        const joinedName = loadedGroups.find((g) => g.group.id === joinedGroupId)?.group.name;
        showToast(
          joinedName
            ? `Acesso liberado! Você entrou no grupo "${joinedName}".`
            : `Acesso liberado! Você entrou no grupo (${pendingCode}).`,
          'success'
        );
      } else {
        const chosenForUser = window.sessionStorage.getItem(SPACE_CHOSEN_KEY);
        if (chosenForUser !== authUser.id) {
          setNeedsWorkspaceSelection(true);
        }
      }
    },
    [service, clearWorkspaceScopedData, clearPendingInvite, setWorkspaceToGroup, showToast]
  );

  const refreshAuditLogs = useCallback(async () => {
    if (!user) return;
    try {
      const logs = await service.getAuditLogs(120);
      setAuditLogs(logs);
    } catch {
      // ignore non-critical audit fetch errors
    }
  }, [user, service]);

  const refreshWorkspaceData = useCallback(async () => {
    if (!user) return;
    const seq = ++workspaceFetchSeqRef.current;
    setIsLoadingData(true);
    try {
      const groupId = workspace.type === 'group' ? workspace.group.id : null;
      const todayIso = getTodayISO();
      const rangeStart = addDaysIso(todayIso, -120);
      const rangeEnd = addDaysIso(todayIso, 365);
      const monthStart = `${period.year}-${String(period.month).padStart(2, '0')}-01`;
      const [
        loadedCategories,
        loadedTransactions,
        loadedRollingTransactions,
        loadedPreviousBalance,
        loadedCategoryBudgets,
        loadedGoals,
        loadedMembers,
        loadedAccounts,
        loadedStatements,
        loadedScheduled,
        loadedSimulations,
        loadedSplitData,
      ] = await Promise.all([
        service.getCategories(user.id, groupId),
        service.getTransactions(user.id, groupId, period),
        service.getTransactionsByDateRange(user.id, groupId, rangeStart, rangeEnd),
        service.getBalanceBeforeDate(user.id, groupId, monthStart),
        service.getCategoryBudgets(user.id, groupId),
        service.getGoals(user.id, groupId),
        isSharedGroup && groupId ? service.getGroupMembers(groupId) : Promise.resolve([]),
        service.getBankAccounts(user.id, groupId),
        service.getBankStatements(user.id, groupId),
        service.getScheduledItems(user.id, groupId),
        service.getInvestmentSimulations(user.id, groupId),
        isSharedGroup && groupId
          ? service.getGroupSplitData(groupId)
          : Promise.resolve({ splitTransactions: [], splits: [], settlements: [] }),
      ]);
      if (seq !== workspaceFetchSeqRef.current) return;
      setRawCategories(loadedCategories);
      setTransactions(loadedTransactions);
      setRollingTransactions(loadedRollingTransactions);
      setPreviousBalance(loadedPreviousBalance);
      setCategoryBudgets(loadedCategoryBudgets);
      setGoals(loadedGoals);
      setMembers(loadedMembers);
      setBankAccounts(loadedAccounts);
      setBankStatements(loadedStatements);
      setScheduledItems(loadedScheduled);
      setInvestmentSimulations(loadedSimulations);
      setSplitTransactions(loadedSplitData.splitTransactions);
      setGroupSplits(loadedSplitData.splits);
      setGroupSettlements(loadedSplitData.settlements);
    } catch (err) {
      if (seq !== workspaceFetchSeqRef.current) return;
      const msg = err instanceof Error ? err.message : 'Erro ao carregar dados financeiros.';
      showToast(msg, 'error');
    } finally {
      if (seq === workspaceFetchSeqRef.current) {
        setIsLoadingData(false);
      }
    }
  }, [user, workspace, isSharedGroup, period, service, showToast]);

  // Initialize auth listener
  useEffect(() => {
    let active = true;
    setIsInitializing(true);

    service
      .getCurrentUser()
      .then(async (current) => {
        if (!active) return;
        setUser(current);
        if (current) {
          await loadUserBase(current);
        }
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setIsInitializing(false);
      });

    const unsubscribe = service.onAuthStateChange((nextUser) => {
      if (!active) return;
      if (nextUser?.id && nextUser.id === lastLoadedUserIdRef.current) {
        return;
      }
      setUser(nextUser);
      loadUserBase(nextUser).catch((err) => {
        const msg = err instanceof Error ? err.message : 'Erro ao carregar perfil.';
        showToast(msg, 'error');
      });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [service, loadUserBase, showToast]);

  // Refresh workspace data whenever user, workspace, or month changes
  useEffect(() => {
    if (!user) return;
    refreshWorkspaceData();
  }, [user, workspace, period, refreshWorkspaceData]);

  // Lazy-load audit history only when user opens the Perfil / Grupo or Super Admin tab
  useEffect(() => {
    if (!user || (activeTab !== 'family' && activeTab !== 'admin')) return;
    refreshAuditLogs();
  }, [user, activeTab, workspace, refreshAuditLogs]);

  // Process pending invite automatically once user logs in (or already logged in)
  useEffect(() => {
    if (!user || !profile || !pendingInviteCode) return;
    if (joiningInviteRef.current === pendingInviteCode) return;
    const code = pendingInviteCode;
    joiningInviteRef.current = code;
    clearPendingInvite();
    const isSuper = Boolean(profile.is_super_admin);
    service
      .joinGroupByCode(user.id, code)
      .then(async (groupId) => {
        const updatedGroups = isSuper
          ? await service.getAllGroupsForSuperAdmin(user.id)
          : await service.getUserGroups(user.id);
        setGroups(updatedGroups);
        confirmWorkspaceSelection({ type: 'group', groupId });
        const joinedName = updatedGroups.find((g) => g.group.id === groupId)?.group.name;
        showToast(
          joinedName
            ? `Acesso liberado! Você entrou no grupo "${joinedName}".`
            : `Acesso liberado! Você entrou no grupo com o código ${code}.`,
          'success'
        );
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : 'Não foi possível entrar no grupo convidado.';
        showToast(msg, 'error');
      })
      .finally(() => {
        joiningInviteRef.current = null;
      });
  }, [user, profile, pendingInviteCode, clearPendingInvite, service, confirmWorkspaceSelection, showToast]);

  const changeMonth = useCallback((delta: number) => {
    setPeriod((prev) => shiftMonthPeriod(prev, delta));
  }, []);

  const enterDemoMode = useCallback(async () => {
    window.localStorage.setItem(MODE_STORAGE_KEY, 'demo');
    window.sessionStorage.removeItem(SPACE_CHOSEN_KEY);
    setMode('demo');
    const demoUser = await demoService.signInWithPassword('lucas@familia.demo', '');
    setUser(demoUser);
    const [loadedProfile, loadedGroups] = await Promise.all([
      demoService.getProfile(demoUser.id),
      demoService.getUserGroups(demoUser.id),
    ]);
    setProfile(loadedProfile);
    setGroups(loadedGroups);
    setNeedsWorkspaceSelection(true);
    showToast('Modo Demonstração ativado! Escolha qual conta ou grupo deseja abrir.', 'info');
  }, [showToast]);

  const exitToAuth = useCallback(async () => {
    if (user) {
      await service
        .recordAuditLog({
          userId: user.id,
          actorEmail: profile?.email ?? user.email,
          actorName: profile?.full_name ?? '',
          action: 'logout',
          entityType: 'auth',
          entityId: user.id,
          summary: 'Encerrou a sessão no aplicativo',
        })
        .catch(() => undefined);
    }
    await service.signOut();
    window.localStorage.removeItem(MODE_STORAGE_KEY);
    window.sessionStorage.removeItem(SPACE_CHOSEN_KEY);
    if (isSupabaseConfigured) {
      setMode('supabase');
    }
    lastLoadedUserIdRef.current = null;
    setNeedsWorkspaceSelection(false);
    setUser(null);
    setProfile(null);
    setGroups([]);
    clearWorkspaceScopedData();
    setAllProfiles([]);
    setAuditLogs([]);
    service.clearReceiptUrlCache?.();
    setWorkspaceToPersonal();
    setActiveTab('home');
  }, [user, profile, service, setWorkspaceToPersonal, clearWorkspaceScopedData]);

  const signInWithPassword = useCallback(
    async (email: string, password: string) => {
      if (isSupabaseConfigured) {
        window.localStorage.setItem(MODE_STORAGE_KEY, 'supabase');
        setMode('supabase');
      }
      window.sessionStorage.removeItem(SPACE_CHOSEN_KEY);
      const activeSvc = isSupabaseConfigured ? supabaseService : demoService;
      const logged = await activeSvc.signInWithPassword(email, password);
      await activeSvc
        .recordAuditLog({
          userId: logged.id,
          actorEmail: logged.email,
          action: 'login',
          entityType: 'auth',
          entityId: logged.id,
          summary: 'Entrou na conta com e-mail e senha',
        })
        .catch(() => undefined);
      if (!readStoredPendingInvite()) {
        setNeedsWorkspaceSelection(true);
      }
      setUser(logged);
    },
    []
  );

  const signUp = useCallback(
    async (email: string, password: string, fullName: string, phone: string) => {
      if (isSupabaseConfigured) {
        window.localStorage.setItem(MODE_STORAGE_KEY, 'supabase');
        setMode('supabase');
      }
      window.sessionStorage.removeItem(SPACE_CHOSEN_KEY);
      const activeSvc = isSupabaseConfigured ? supabaseService : demoService;
      const res = await activeSvc.signUp(email, password, fullName, phone);
      if (res.alreadyRegistered) {
        return { needsEmailConfirmation: false, alreadyRegistered: true };
      }
      if (res.user && !res.needsEmailConfirmation) {
        await activeSvc
          .recordAuditLog({
            userId: res.user.id,
            actorEmail: res.user.email,
            actorName: fullName,
            action: 'signup',
            entityType: 'auth',
            entityId: res.user.id,
            summary: 'Cadastrou nova conta no FamiCash',
          })
          .catch(() => undefined);
        if (!readStoredPendingInvite()) {
          setNeedsWorkspaceSelection(true);
        }
        setUser(res.user);
        if (isSupabaseConfigured) {
          syncCustomerToAsaas({ fullName, phone }).catch(() => undefined);
        }
        showToast('Conta criada! Versão Grátis ativada.');
      }
      return {
        needsEmailConfirmation: res.needsEmailConfirmation,
        alreadyRegistered: Boolean(res.alreadyRegistered),
      };
    },
    [showToast]
  );

  const requestTemporaryPassword = useCallback(async (email: string) => {
    const activeSvc = isSupabaseConfigured ? supabaseService : demoService;
    return activeSvc.requestTemporaryPassword(email);
  }, []);

  const completePasswordChange = useCallback(
    async (newPassword: string) => {
      if (!user) throw new Error('Usuário não autenticado.');
      const updated = await service.completePasswordChange(user.id, newPassword);
      setProfile(updated);
      await refreshAuditLogs();
      showToast('Nova senha definida com sucesso!');
    },
    [user, service, refreshAuditLogs, showToast]
  );

  const signOut = useCallback(async () => {
    await exitToAuth();
    showToast('Você saiu da sua conta.', 'info');
  }, [exitToAuth, showToast]);

  const switchDemoProfile = useCallback(
    async (userId: string) => {
      switchDemoUser(userId);
      const next = await demoService.getCurrentUser();
      setUser(next);
      if (next) {
        await loadUserBase(next);
      }
      showToast('Usuário de demonstração alterado!', 'info');
    },
    [loadUserBase, showToast]
  );

  const resetDemo = useCallback(async () => {
    resetDemoData();
    const next = await demoService.signInWithPassword('lucas@familia.demo', '');
    setUser(next);
    setWorkspaceToPersonal();
    await loadUserBase(next);
    showToast('Dados de demonstração restaurados.', 'info');
  }, [loadUserBase, setWorkspaceToPersonal, showToast]);

  const refreshProfile = useCallback(async () => {
    if (!user) return;
    const loadedProfile = await service.getProfile(user.id);
    setProfile(loadedProfile);
    setMembers((prev) =>
      prev.map((m) => (m.user_id === user.id ? { ...m, profile: loadedProfile } : m))
    );
  }, [user, service]);

  const refreshGroups = useCallback(async () => {
    if (!user) return;
    const updatedGroups = isSuperAdmin
      ? await service.getAllGroupsForSuperAdmin(user.id)
      : await service.getUserGroups(user.id);
    setGroups(updatedGroups);
  }, [user, isSuperAdmin, service]);

  const refreshSuperAdminData = useCallback(async () => {
    if (!user || !isSuperAdmin) return;
    const [loadedProfiles, loadedGroups] = await Promise.all([
      service.getAllProfilesForSuperAdmin(),
      service.getAllGroupsForSuperAdmin(user.id),
    ]);
    setAllProfiles(loadedProfiles);
    setGroups(loadedGroups);
    await refreshAuditLogs();
  }, [user, isSuperAdmin, service, refreshAuditLogs]);

  const updateUserAccessBySuperAdmin = useCallback(
    async (targetUserId: string, access: UserAccessUpdate) => {
      if (!isSuperAdmin || !user) {
        throw new Error('Apenas o Super Admin pode gerenciar o acesso de outros usuários.');
      }
      const updated = await service.updateUserAccessBySuperAdmin(targetUserId, access);
      setAllProfiles((prev) => prev.map((p) => (p.id === targetUserId ? updated : p)));
      if (user.id === targetUserId) {
        setProfile(updated);
      }
      await service
        .recordAuditLog({
          userId: user.id,
          actorEmail: profile?.email ?? user.email,
          actorName: profile?.full_name ?? '',
          action: 'super_admin_user_access_updated',
          entityType: 'profiles',
          entityId: targetUserId,
          summary: `Definiu acesso de ${updated.full_name || updated.email}: ${
            access.plan_tier === 'pro' ? 'Pro' : 'Grátis'
          } (${access.plan_status})`,
          metadata: { ...access },
        })
        .catch(() => undefined);
      await refreshAuditLogs();
      showToast(
        `Acesso de ${updated.full_name || updated.email} atualizado (${
          access.plan_tier === 'pro' ? 'Pro' : 'Grátis'
        }).`
      );
    },
    [isSuperAdmin, user, profile?.email, profile?.full_name, service, refreshAuditLogs, showToast]
  );

  const setUserPlanBySuperAdmin = useCallback(
    async (targetUserId: string, planTier: PlanTier) => {
      await updateUserAccessBySuperAdmin(targetUserId, {
        plan_tier: planTier,
        plan_status: 'active',
        plan_expires_at: null,
      });
    },
    [updateUserAccessBySuperAdmin]
  );

  const updateGroupAccessBySuperAdmin = useCallback(
    async (groupId: string, access: GroupAccessUpdate) => {
      if (!isSuperAdmin || !user) {
        throw new Error('Apenas o Super Admin pode alterar pacotes e prazos de grupos.');
      }
      const updated = await service.updateGroupAccessBySuperAdmin(groupId, access);
      setGroups((prev) =>
        prev.map((item) =>
          item.group.id === groupId ? { ...item, group: { ...item.group, ...updated } } : item
        )
      );
      await service
        .recordAuditLog({
          userId: user.id,
          actorEmail: profile?.email ?? user.email,
          actorName: profile?.full_name ?? '',
          groupId,
          action: 'super_admin_group_access_updated',
          entityType: 'family_groups',
          entityId: groupId,
          summary: `Definiu pacote do grupo "${updated.name}": ${getGroupPlanTierLabel(
            updated.plan_tier
          )} (até ${updated.max_members ?? 2} pessoas, ${updated.plan_status})`,
          metadata: { ...access },
        })
        .catch(() => undefined);
      await refreshAuditLogs();
      showToast(
        `Acesso do grupo "${updated.name}" atualizado: ${getGroupPlanTierLabel(
          updated.plan_tier
        )} (até ${updated.max_members ?? 2} pessoas).`
      );
    },
    [isSuperAdmin, user, profile?.email, profile?.full_name, service, refreshAuditLogs, showToast]
  );

  const exportMyLgpdData = useCallback(async () => {
    if (!user) throw new Error('Usuário não autenticado.');
    const payload = await service.exportUserPersonalData(user.id);
    downloadLgpdJsonExport(payload);
    await service
      .recordAuditLog({
        userId: user.id,
        actorEmail: profile?.email ?? user.email,
        actorName: profile?.full_name ?? '',
        action: 'lgpd_data_exported',
        entityType: 'profiles',
        entityId: user.id,
        summary: 'Exportou cópia completa dos seus dados pessoais (Art. 18 LGPD)',
      })
      .catch(() => undefined);
    await refreshAuditLogs();
    showToast('Arquivo JSON com todos os seus dados pessoais baixado!');
  }, [user, profile?.email, profile?.full_name, service, refreshAuditLogs, showToast]);

  const deleteMyAccount = useCallback(
    async (password: string, confirmation: string) => {
      if (!user) throw new Error('Usuário não autenticado.');
      if (mode === 'demo') {
        showToast(
          'No Modo Demonstração os dados fictícios ficam apenas neste navegador; use "Sair da Conta" ou "Restaurar".',
          'info'
        );
        return;
      }
      await requestAccountDeletion({ password, confirmation });
      await service.signOut().catch(() => undefined);
      window.localStorage.removeItem(MODE_STORAGE_KEY);
      window.sessionStorage.removeItem(SPACE_CHOSEN_KEY);
      lastLoadedUserIdRef.current = null;
      setNeedsWorkspaceSelection(false);
      setUser(null);
      setProfile(null);
      setGroups([]);
      clearWorkspaceScopedData();
      setAllProfiles([]);
      setAuditLogs([]);
      service.clearReceiptUrlCache?.();
      setWorkspaceToPersonal();
      setActiveTab('home');
      showToast('Sua conta e seus dados pessoais foram excluídos definitivamente.', 'info');
    },
    [user, mode, service, clearWorkspaceScopedData, setWorkspaceToPersonal, showToast]
  );

  const updateProfile = useCallback(
    async (
      updates: Partial<
        Pick<
          Profile,
          'full_name' | 'monthly_budget_limit' | 'avatar_url' | 'phone' | 'pix_key_type' | 'pix_key' | 'pix_city'
        >
      >
    ) => {
      if (!user) return;
      const updated = await service.updateProfile(user.id, updates);
      setProfile(updated);
      setMembers((prev) =>
        prev.map((m) => (m.user_id === user.id ? { ...m, profile: updated } : m))
      );
      setTransactions((prev) =>
        prev.map((t) => (t.user_id === user.id ? { ...t, author: updated } : t))
      );
      if (updates.avatar_url === null && Object.keys(updates).length === 1) {
        showToast('Foto de perfil removida.');
      } else if (updates.avatar_url && Object.keys(updates).length === 1) {
        showToast('Foto de perfil atualizada!');
      } else {
        showToast('Perfil atualizado com sucesso!');
      }
    },
    [user, service, showToast]
  );

  const createPersonalAccount = useCallback(
    async (name: string, monthlyBudgetLimit: number) => {
      if (!user) return;
      const created = await service.createGroup(user.id, name, monthlyBudgetLimit, 'personal');
      const updatedGroups = isSuperAdmin
        ? await service.getAllGroupsForSuperAdmin(user.id)
        : await service.getUserGroups(user.id);
      setGroups(updatedGroups);
      confirmWorkspaceSelection({ type: 'group', groupId: created.group.id });
      showToast(`Conta individual "${created.group.name}" criada com dados 100% separados!`);
    },
    [user, service, isSuperAdmin, confirmWorkspaceSelection, showToast]
  );

  const createGroup = useCallback(
    async (
      name: string,
      monthlyBudgetLimit: number,
      groupMode: GroupMode = 'continuous',
      eventDate: string | null = null
    ) => {
      if (!user) return;
      const created = await service.createGroup(
        user.id,
        name,
        monthlyBudgetLimit,
        'group',
        groupMode,
        eventDate
      );
      const updatedGroups = isSuperAdmin
        ? await service.getAllGroupsForSuperAdmin(user.id)
        : await service.getUserGroups(user.id);
      setGroups(updatedGroups);
      confirmWorkspaceSelection({ type: 'group', groupId: created.group.id });
      showToast(`Grupo "${created.group.name}" criado! Código: ${created.group.invite_code}`);
    },
    [user, service, isSuperAdmin, confirmWorkspaceSelection, showToast]
  );

  const joinGroup = useCallback(
    async (inviteCode: string) => {
      if (!user) return;
      const groupId = await service.joinGroupByCode(user.id, inviteCode);
      const updatedGroups = isSuperAdmin
        ? await service.getAllGroupsForSuperAdmin(user.id)
        : await service.getUserGroups(user.id);
      setGroups(updatedGroups);
      confirmWorkspaceSelection({ type: 'group', groupId });
      showToast('Você entrou no grupo familiar!');
    },
    [user, service, isSuperAdmin, confirmWorkspaceSelection, showToast]
  );

  const updateGroupBudget = useCallback(
    async (groupId: string, monthlyBudgetLimit: number) => {
      const updated = await service.updateGroup(groupId, { monthly_budget_limit: monthlyBudgetLimit });
      setGroups((prev) =>
        prev.map((item) => (item.group.id === groupId ? { ...item, group: updated } : item))
      );
      showToast('Orçamento mensal do grupo atualizado!');
    },
    [service, showToast]
  );

  const updateGroupName = useCallback(
    async (groupId: string, name: string) => {
      const updated = await service.updateGroup(groupId, { name });
      setGroups((prev) =>
        prev.map((item) => (item.group.id === groupId ? { ...item, group: updated } : item))
      );
      showToast('Nome do grupo atualizado!');
    },
    [service, showToast]
  );

  const updateGroupMode = useCallback(
    async (groupId: string, groupMode: GroupMode, eventDate: string | null = null) => {
      const updated = await service.updateGroup(groupId, {
        group_mode: groupMode,
        event_date: groupMode === 'event' ? eventDate || null : null,
      });
      setGroups((prev) =>
        prev.map((item) => (item.group.id === groupId ? { ...item, group: updated } : item))
      );
      showToast(
        groupMode === 'event'
          ? 'Grupo configurado no modo Evento & Rateio!'
          : 'Grupo configurado no modo Contínuo!'
      );
    },
    [service, showToast]
  );

  const regenerateInviteCode = useCallback(
    async (groupId: string) => {
      const newCode = await service.regenerateInviteCode(groupId);
      setGroups((prev) =>
        prev.map((item) =>
          item.group.id === groupId ? { ...item, group: { ...item.group, invite_code: newCode } } : item
        )
      );
      showToast(`Novo código gerado: ${newCode}`);
      return newCode;
    },
    [service, showToast]
  );

  const rotatePublicSplitToken = useCallback(
    async (groupId: string) => {
      const token = await service.rotatePublicSplitToken(groupId);
      setGroups((prev) =>
        prev.map((item) =>
          item.group.id === groupId
            ? { ...item, group: { ...item.group, public_split_token: token } }
            : item
        )
      );
      showToast('Link público do rateio atualizado!');
      return token;
    },
    [service, showToast]
  );

  const recordGroupSettlement = useCallback(
    async (input: GroupSettlementInput) => {
      if (!user) throw new Error('Usuário não autenticado.');
      const saved = await service.recordGroupSettlement(user.id, input);
      await refreshWorkspaceData();
      showToast('Acerto Pix registrado no rateio!');
      return saved;
    },
    [user, service, refreshWorkspaceData, showToast]
  );

  const getSpaceBankAccounts = useCallback(
    async (groupId: string | null): Promise<BankAccount[]> => {
      if (!user) return [];
      return service.getBankAccounts(user.id, groupId);
    },
    [user, service]
  );

  const getSpaceCategories = useCallback(
    async (groupId: string | null): Promise<Category[]> => {
      if (!user) return [];
      return service.getCategories(user.id, groupId);
    },
    [user, service]
  );

  const getSpaceMembers = useCallback(
    async (groupId: string): Promise<FamilyMemberWithProfile[]> => {
      return service.getGroupMembers(groupId);
    },
    [service]
  );

  const createCategoryForSpace = useCallback(
    async (
      targetGroupId: string | null,
      name: string,
      type: TransactionType,
      icon: string
    ): Promise<Category> => {
      if (!user) throw new Error('Usuário não autenticado.');
      const cleanName = name.trim();
      if (!cleanName) throw new Error('Informe o nome da categoria.');
      const created = await service.createCategory(user.id, targetGroupId, cleanName, type, icon || 'tag');
      const activeGid = workspace.type === 'group' ? workspace.group.id : null;
      if (targetGroupId === activeGid) {
        setRawCategories((prev) =>
          [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
        );
      }
      showToast(`Categoria "${created.name}" adicionada!`);
      return created;
    },
    [user, service, workspace, showToast]
  );

  const refreshWhatsAppLinkBadge = useCallback(async () => {
    if (!user || mode !== 'supabase') {
      setWhatsappLinked(Boolean(profile?.phone));
      return;
    }
    try {
      const st = await getWhatsAppAssistantStatus();
      setWhatsappLinked(Boolean(st.verified && st.enabled));
    } catch {
      setWhatsappLinked(false);
    }
  }, [user, mode, profile?.phone]);

  useEffect(() => {
    if (!user || !profile) {
      setWhatsappLinked(false);
      return;
    }
    void refreshWhatsAppLinkBadge();
  }, [user, profile, mode, refreshWhatsAppLinkBadge]);

  const categoryBudgetSummary = useMemo(() => {
    const monthlyIncomeReference = transactions
      .filter((t) => t.type === 'income' && !t.is_settlement && !isOpeningBalanceTransaction(t))
      .reduce((acc, t) => acc + t.amount, 0);
    return computeCategoryBudgetSummary({
      transactions,
      categories,
      budgets: categoryBudgets,
      monthlyIncomeReference,
    });
  }, [transactions, categories, categoryBudgets]);

  const cashflowForecast = useMemo(() => {
    const nonCardAccounts = bankAccounts.filter((a) => a.account_type !== 'credit_card');
    const hasBankAccounts = nonCardAccounts.length > 0;
    const liquidAccountSum = nonCardAccounts.reduce((acc, a) => acc + a.current_balance, 0);
    const monthNet = transactions
      .filter((t) => !t.is_settlement)
      .reduce((acc, t) => acc + (t.type === 'income' ? t.amount : -t.amount), 0);

    const startingBalance = hasBankAccounts
      ? liquidAccountSum
      : Math.round((previousBalance + monthNet) * 100) / 100;
    const balanceSourceLabel = hasBankAccounts
      ? `Saldo em ${nonCardAccounts.length} conta(s) bancária(s)`
      : 'Saldo acumulado (com saldo anterior)';

    return computeCashflowForecast({
      startingBalance,
      balanceSourceLabel,
      scheduledItems,
      futureTransactions: rollingTransactions,
      bankAccounts,
      todayIso: getTodayISO(),
    });
  }, [bankAccounts, transactions, previousBalance, scheduledItems, rollingTransactions]);

  const groupSplitSummary = useMemo(
    () =>
      calculateGroupSplitSummary({
        members: members.map((m) => ({
          userId: m.user_id,
          fullName: m.profile.full_name,
          avatarUrl: m.profile.avatar_url,
          phone: m.profile.phone ?? null,
          pixKeyType: m.profile.pix_key_type ?? null,
          pixKey: m.profile.pix_key ?? null,
          pixCity: m.profile.pix_city ?? null,
        })),
        transactions: splitTransactions,
        splits: groupSplits,
        settlements: groupSettlements,
      }),
    [members, splitTransactions, groupSplits, groupSettlements]
  );

  const onboardingGuide = useMemo(
    () =>
      computeOnboardingGuide({
        isSharedGroup,
        monthlyBudgetLimit:
          workspace.type === 'group'
            ? workspace.group.monthly_budget_limit
            : profile?.monthly_budget_limit ?? 0,
        categoryBudgetsCount: categoryBudgets.length,
        bankAccountsCount: bankAccounts.length,
        transactionsCount: Math.max(transactions.length, rollingTransactions.length),
        scheduledItemsCount: scheduledItems.length,
        goalsCount: goals.length,
        hasPixKey: Boolean(profile?.pix_key?.trim()),
        membersCount: members.length,
        hasSplitActivity:
          groupSplitSummary.splitTransactionCount > 0 ||
          Boolean(workspace.type === 'group' && workspace.group.public_split_token),
      }),
    [
      isSharedGroup,
      workspace,
      profile?.monthly_budget_limit,
      profile?.pix_key,
      categoryBudgets.length,
      bankAccounts.length,
      transactions.length,
      rollingTransactions.length,
      scheduledItems.length,
      goals.length,
      members.length,
      groupSplitSummary.splitTransactionCount,
    ]
  );

  const guideEnabled =
    guidePreference !== null ? guidePreference : !onboardingGuide.allCompleted;
  const activeGuideStep = guideEnabled ? onboardingGuide.activeStep : null;

  const setGuideEnabled = useCallback(
    (enabled: boolean) => {
      setGuidePreference(enabled);
      writeGuideModePreference(user?.id ?? null, enabled);
    },
    [user?.id]
  );

  const toggleGuideMode = useCallback(() => {
    setGuideEnabled(!guideEnabled);
  }, [guideEnabled, setGuideEnabled]);

  const toggleMemberBalanceVisibility = useCallback(
    async (memberId: string, canView: boolean) => {
      await service.updateMemberPermission(memberId, canView);
      setMembers((prev) =>
        prev.map((m) => (m.id === memberId ? { ...m, can_view_group_balance: canView } : m))
      );
      showToast(canView ? 'Saldo do grupo liberado para o membro.' : 'Saldo consolidado ocultado para o membro.');
    },
    [service, showToast]
  );

  const removeGroupMember = useCallback(
    async (memberId: string, isSelf = false) => {
      await service.removeMember(memberId);
      if (isSelf && user) {
        const updatedGroups = await service.getUserGroups(user.id);
        setGroups(updatedGroups);
        setWorkspaceToPersonal();
        showToast('Você saiu do grupo familiar.', 'info');
      } else {
        setMembers((prev) => prev.filter((m) => m.id !== memberId));
        showToast('Membro removido do grupo.');
      }
    },
    [service, user, setWorkspaceToPersonal, showToast]
  );

  const addCategory = useCallback(
    async (name: string, type: TransactionType, icon: string): Promise<Category> => {
      if (!user) throw new Error('Usuário não autenticado.');
      const cleanName = name.trim();
      if (!cleanName) throw new Error('Informe o nome da categoria.');
      const duplicate = categories.some(
        (c) => c.type === type && c.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (duplicate) {
        throw new Error('Já existe uma categoria com esse nome neste espaço.');
      }
      const groupId = workspace.type === 'group' ? workspace.group.id : null;
      const created = await service.createCategory(user.id, groupId, cleanName, type, icon || 'tag');
      setRawCategories((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      );
      showToast(`Categoria "${created.name}" adicionada!`);
      return created;
    },
    [user, workspace, categories, service, showToast]
  );

  const removeCategory = useCallback(
    async (category: Category): Promise<void> => {
      if (!user) throw new Error('Usuário não autenticado.');
      const groupId = workspace.type === 'group' ? workspace.group.id : null;
      const isGlobalDefault = category.group_id === null && category.user_id === null;

      if (isGlobalDefault) {
        const nextHidden = Array.from(new Set([...hiddenCategoryIds, category.id]));
        const saved = await service.updateHiddenCategories(user.id, groupId, nextHidden);
        if (groupId) {
          setGroups((prev) =>
            prev.map((item) =>
              item.group.id === groupId
                ? { ...item, group: { ...item.group, hidden_category_ids: saved } }
                : item
            )
          );
        } else {
          setProfile((prev) => (prev ? { ...prev, hidden_category_ids: saved } : prev));
        }
        showToast(`Categoria "${category.name}" removida deste espaço.`);
        return;
      }

      await service.deleteCategory(category.id);
      setRawCategories((prev) => prev.filter((c) => c.id !== category.id));
      await refreshWorkspaceData();
      showToast(`Categoria "${category.name}" excluída.`);
    },
    [user, workspace, hiddenCategoryIds, service, refreshWorkspaceData, showToast]
  );

  const restoreDefaultCategory = useCallback(
    async (categoryId: string): Promise<void> => {
      if (!user) throw new Error('Usuário não autenticado.');
      const groupId = workspace.type === 'group' ? workspace.group.id : null;
      const nextHidden = hiddenCategoryIds.filter((id) => id !== categoryId);
      const saved = await service.updateHiddenCategories(user.id, groupId, nextHidden);
      if (groupId) {
        setGroups((prev) =>
          prev.map((item) =>
            item.group.id === groupId
              ? { ...item, group: { ...item.group, hidden_category_ids: saved } }
              : item
          )
        );
      } else {
        setProfile((prev) => (prev ? { ...prev, hidden_category_ids: saved } : prev));
      }
      showToast('Categoria padrão restaurada!');
    },
    [user, workspace, hiddenCategoryIds, service, showToast]
  );

  const addTransaction = useCallback(
    async (
      input: TransactionInput,
      alsoShareGroupIds?: string | string[] | null,
      receiptDataUrl?: string | null
    ) => {
      if (!user) throw new Error('Usuário não autenticado.');

      const shareIds = Array.from(
        new Set(
          (Array.isArray(alsoShareGroupIds)
            ? alsoShareGroupIds
            : alsoShareGroupIds
            ? [alsoShareGroupIds]
            : []
          ).filter((id) => Boolean(id) && id !== input.group_id)
        )
      );

      let primaryReceiptPath: string | null = input.receipt_path ?? null;
      let receiptUploadFailed = false;
      if (receiptDataUrl) {
        try {
          primaryReceiptPath = await uploadReceiptWithRetry(() =>
            service.uploadTransactionReceipt(user.id, input.group_id, receiptDataUrl)
          );
        } catch {
          primaryReceiptPath = null;
          receiptUploadFailed = true;
        }
      }

      const created = await service.createTransaction(user.id, {
        ...input,
        split_mode: input.group_id ? input.split_mode : 'none',
        splits: input.group_id ? input.splits : undefined,
        receipt_path: primaryReceiptPath,
      });

      if (shareIds.length > 0 && input.group_id === null) {
        for (const targetMirrorGroupId of shareIds) {
          let mirrorReceiptPath: string | null = null;
          if (receiptDataUrl) {
            try {
              mirrorReceiptPath = await uploadReceiptWithRetry(() =>
                service.uploadTransactionReceipt(user.id, targetMirrorGroupId, receiptDataUrl)
              );
            } catch {
              mirrorReceiptPath = null;
              receiptUploadFailed = true;
            }
          }
          // Se for despesa refletida em grupo que possui modo 'event', aplica rateio igual automaticamente para os integrantes do grupo
          const targetGroupObj = groups.find((g) => g.group.id === targetMirrorGroupId)?.group;
          let mirrorSplitMode = input.split_mode ?? 'none';
          let mirrorSplits = undefined;
          if (
            input.type === 'expense' &&
            (targetGroupObj?.group_mode === 'event' || mirrorSplitMode !== 'none')
          ) {
            try {
              const gm = await service.getGroupMembers(targetMirrorGroupId);
              if (gm.length > 1) {
                mirrorSplitMode = 'equal';
                mirrorSplits = computeExpenseSplits({
                  totalAmount: input.amount,
                  mode: 'equal',
                  participants: gm.map((m) => ({ userId: m.user_id })),
                }).map((s) => ({
                  user_id: s.userId,
                  share_amount: s.shareAmount,
                  share_percent: s.sharePercent ?? null,
                  share_weight: s.shareWeight ?? null,
                }));
              }
            } catch {
              // fallback sem rateio automático
            }
          }
          await service.createTransaction(user.id, {
            ...input,
            group_id: targetMirrorGroupId,
            bank_account_id: null,
            paid_by_user_id: user.id,
            split_mode: mirrorSplitMode,
            splits: mirrorSplits,
            receipt_path: mirrorReceiptPath,
          });
        }
      }

      if (
        mode === 'supabase' &&
        input.group_id &&
        input.type === 'expense' &&
        input.split_mode &&
        input.split_mode !== 'none'
      ) {
        notifyGroupSplitViaWhatsApp({
          groupId: input.group_id,
          description: input.description,
          amount: input.amount,
        }).catch(() => undefined);
      }

      const [yearStr, monthStr] = input.transaction_date.slice(0, 10).split('-');
      const txYear = Number(yearStr);
      const txMonth = Number(monthStr);
      const movedMonth =
        Number.isFinite(txYear) &&
        Number.isFinite(txMonth) &&
        (txYear !== period.year || txMonth !== period.month);

      const currentGroupId = workspace.type === 'group' ? workspace.group.id : null;
      const movedWorkspace = input.group_id !== currentGroupId;

      if (movedMonth) {
        setPeriod({ year: txYear, month: txMonth });
      }
      if (movedWorkspace) {
        if (input.group_id) {
          setWorkspaceToGroup(input.group_id);
        } else {
          setWorkspaceToPersonal();
        }
      }
      if (!movedMonth && !movedWorkspace) {
        await refreshWorkspaceData();
      }

      const groupsLabel =
        shareIds.length === 1 ? 'e 1 grupo' : `e ${shareIds.length} grupos`;

      if (receiptUploadFailed) {
        showToast(
          movedMonth
            ? `Lançamento salvo em ${formatMonthYear(txYear, txMonth)}, mas a foto falhou no envio. Edite o item para anexar.`
            : 'Lançamento salvo no banco, mas a foto falhou no envio. Toque no item para anexar novamente.',
          'info'
        );
      } else if (movedMonth) {
        const monthLabel = formatMonthYear(txYear, txMonth);
        showToast(
          shareIds.length > 0
            ? `Lançamento salvo em ${monthLabel} (Individual ${groupsLabel})!`
            : `Lançamento salvo em ${monthLabel}!`
        );
      } else {
        showToast(
          shareIds.length > 0
            ? `Lançamento salvo no Individual e compartilhado em ${
                shareIds.length === 1 ? '1 grupo' : `${shareIds.length} grupos`
              }!`
            : 'Lançamento registrado com sucesso!'
        );
      }
      return created;
    },
    [
      user,
      mode,
      groups,
      service,
      period,
      workspace,
      setWorkspaceToGroup,
      setWorkspaceToPersonal,
      refreshWorkspaceData,
      showToast,
    ]
  );

  const editTransaction = useCallback(
    async (
      transactionId: string,
      updates: Partial<TransactionInput>,
      receiptChange?: ReceiptEditAction
    ) => {
      if (!user) throw new Error('Usuário não autenticado.');
      const finalUpdates: Partial<TransactionInput> = { ...updates };

      if (receiptChange?.action === 'replace') {
        const newPath = await service.uploadTransactionReceipt(
          user.id,
          receiptChange.groupId,
          receiptChange.dataUrl
        );
        finalUpdates.receipt_path = newPath;
      } else if (receiptChange?.action === 'remove') {
        finalUpdates.receipt_path = null;
      }

      await service.updateTransaction(transactionId, finalUpdates);

      if (receiptChange?.oldReceiptPath) {
        await service.deleteTransactionReceipt(receiptChange.oldReceiptPath).catch(() => undefined);
      }

      if (updates.transaction_date) {
        const [yearStr, monthStr] = updates.transaction_date.slice(0, 10).split('-');
        const txYear = Number(yearStr);
        const txMonth = Number(monthStr);
        const movedMonth =
          Number.isFinite(txYear) &&
          Number.isFinite(txMonth) &&
          (txYear !== period.year || txMonth !== period.month);
        if (movedMonth) {
          setPeriod({ year: txYear, month: txMonth });
          showToast(`Lançamento atualizado e movido para ${formatMonthYear(txYear, txMonth)}!`);
          return;
        }
      }
      await refreshWorkspaceData();
      showToast('Lançamento atualizado!');
    },
    [user, service, period, refreshWorkspaceData, showToast]
  );

  const removeTransaction = useCallback(
    async (transactionId: string) => {
      await service.deleteTransaction(transactionId);
      await refreshWorkspaceData();
      showToast('Lançamento excluído.');
    },
    [service, refreshWorkspaceData, showToast]
  );

  const getReceiptUrl = useCallback(
    async (receiptPath: string) => service.getTransactionReceiptUrl(receiptPath),
    [service]
  );

  const getTransactionsByDateRange = useCallback(
    async (groupId: string | null, startDate: string, endDate: string) => {
      if (!user) return [];
      return service.getTransactionsByDateRange(user.id, groupId, startDate, endDate);
    },
    [user, service]
  );

  const getBalanceBeforeDate = useCallback(
    async (groupId: string | null, beforeDateIso: string) => {
      if (!user) return 0;
      return service.getBalanceBeforeDate(user.id, groupId, beforeDateIso);
    },
    [user, service]
  );

  const addInstallmentTransactions = useCallback(
    async (inputs: TransactionInput[]) => {
      if (!user) throw new Error('Usuário não autenticado.');
      if (inputs.length === 0) return [];
      const created = await service.createTransactionsBatch(user.id, inputs);
      await refreshWorkspaceData();
      showToast(
        `Compra parcelada em ${inputs.length}x registrada nas faturas do cartão!`
      );
      return created;
    },
    [user, service, refreshWorkspaceData, showToast]
  );

  const saveCategoryBudget = useCallback(
    async (input: CategoryBudgetInput) => {
      if (!user) throw new Error('Usuário não autenticado.');
      const saved = await service.upsertCategoryBudget(user.id, input);
      setCategoryBudgets((prev) => {
        const filtered = prev.filter((b) => b.category_id !== saved.category_id);
        return [...filtered, saved];
      });
      showToast('Limite da categoria salvo!');
      return saved;
    },
    [user, service, showToast]
  );

  const deleteCategoryBudget = useCallback(
    async (budgetId: string) => {
      await service.deleteCategoryBudget(budgetId);
      setCategoryBudgets((prev) => prev.filter((b) => b.id !== budgetId));
      showToast('Limite da categoria removido.', 'info');
    },
    [service, showToast]
  );

  const addBankAccount = useCallback(
    async (input: BankAccountInput) => {
      if (!user) throw new Error('Usuário não autenticado.');
      const created = await service.createBankAccount(user.id, input);
      await refreshWorkspaceData();
      showToast(`Conta/cartão "${created.nickname || created.bank_name}" cadastrado!`);
      return created;
    },
    [user, service, refreshWorkspaceData, showToast]
  );

  const editBankAccount = useCallback(
    async (accountId: string, updates: Partial<BankAccountInput>) => {
      await service.updateBankAccount(accountId, updates);
      await refreshWorkspaceData();
      showToast('Conta/cartão atualizado!');
    },
    [service, refreshWorkspaceData, showToast]
  );

  const removeBankAccount = useCallback(
    async (accountId: string) => {
      await service.deleteBankAccount(accountId);
      await refreshWorkspaceData();
      showToast('Conta/cartão removido.');
    },
    [service, refreshWorkspaceData, showToast]
  );

  const addScheduledItem = useCallback(
    async (input: ScheduledItemInput) => {
      if (!user) throw new Error('Usuário não autenticado.');
      const created = await service.createScheduledItem(user.id, input);
      await refreshWorkspaceData();
      showToast('Programação cadastrada com sucesso!');
      return created;
    },
    [user, service, refreshWorkspaceData, showToast]
  );

  const editScheduledItem = useCallback(
    async (itemId: string, updates: Partial<ScheduledItemInput>) => {
      await service.updateScheduledItem(itemId, updates);
      await refreshWorkspaceData();
      showToast('Programação atualizada!');
    },
    [service, refreshWorkspaceData, showToast]
  );

  const removeScheduledItem = useCallback(
    async (itemId: string) => {
      await service.deleteScheduledItem(itemId);
      await refreshWorkspaceData();
      showToast('Programação removida.');
    },
    [service, refreshWorkspaceData, showToast]
  );

  const payScheduledItem = useCallback(
    async (item: ScheduledItem, paymentDate = getTodayISO()) => {
      if (!user) throw new Error('Usuário não autenticado.');
      const isInstallmentBased = item.total_installments !== null && item.total_installments > 0;
      const nextPaid = item.paid_installments + 1;
      const installmentSuffix = isInstallmentBased
        ? ` (${Math.min(nextPaid, item.total_installments!)}/${item.total_installments})`
        : '';

      await service.createTransaction(user.id, {
        group_id: item.group_id,
        category_id: item.category_id,
        bank_account_id: item.bank_account_id,
        scheduled_item_id: item.id,
        type: item.type,
        amount: item.amount,
        description: `${item.title}${installmentSuffix}`.slice(0, 80),
        transaction_date: paymentDate,
      });

      const isCompleted =
        (isInstallmentBased && nextPaid >= item.total_installments!) ||
        (item.kind === 'scheduled' && !isInstallmentBased);

      const nextDueDate = addMonthsToISO(item.next_due_date, 1, item.due_day);

      await service
        .updateScheduledItem(item.id, {
          paid_installments: isInstallmentBased ? nextPaid : item.paid_installments,
          last_paid_date: paymentDate,
          next_due_date: nextDueDate,
          status: isCompleted ? 'completed' : 'active',
        })
        .catch(() => undefined);

      const [yearStr, monthStr] = paymentDate.slice(0, 10).split('-');
      const txYear = Number(yearStr);
      const txMonth = Number(monthStr);
      const movedMonth =
        Number.isFinite(txYear) &&
        Number.isFinite(txMonth) &&
        (txYear !== period.year || txMonth !== period.month);

      if (movedMonth) {
        setPeriod({ year: txYear, month: txMonth });
      } else {
        await refreshWorkspaceData();
      }
      showToast(
        isCompleted
          ? `"${item.title}" quitado/concluído e lançado no extrato!`
          : `${item.type === 'income' ? 'Recebimento' : 'Pagamento'} de "${item.title}" lançado!`
      );
    },
    [user, service, period.year, period.month, refreshWorkspaceData, showToast]
  );

  const applyBankReconciliation = useCallback(
    async (params: ReconciliationApplyParams) => {
      if (!user) throw new Error('Usuário não autenticado.');

      let resolvedAccountId = params.bankAccountId;
      if (!resolvedAccountId && params.autoCreateAccount) {
        const typeLabel =
          params.accountType === 'credit_card'
            ? `Cartão ${params.bankName}${params.accountNumber ? ` final ${params.accountNumber}` : ''}`
            : `${params.bankName}${params.accountNumber ? ` ${params.accountNumber}` : ''}`;
        const createdAcc = await service.createBankAccount(user.id, {
          group_id: params.groupId,
          bank_name: params.bankName,
          account_type: params.accountType,
          account_number: params.accountNumber,
          branch: params.branch,
          nickname: typeLabel,
          current_balance: params.closingBalance ?? 0,
        });
        resolvedAccountId = createdAcc.id;
      } else if (resolvedAccountId && params.closingBalance !== null) {
        await service
          .updateBankAccount(resolvedAccountId, { current_balance: params.closingBalance })
          .catch(() => undefined);
      }

      const nowIso = new Date().toISOString();
      const hasOpeningEntry =
        params.includeOpeningBalance &&
        params.openingBalance !== null &&
        params.openingBalance !== 0;
      const totalToImport = params.newEntries.length + (hasOpeningEntry ? 1 : 0);

      const statement = await service.createBankStatement(user.id, {
        group_id: params.groupId,
        bank_account_id: resolvedAccountId,
        bank_name: params.bankName,
        account_type: params.accountType,
        account_number: params.accountNumber,
        file_name: params.fileName,
        file_format: params.fileFormat,
        period_start: params.periodStart,
        period_end: params.periodEnd,
        opening_balance: params.openingBalance,
        closing_balance: params.closingBalance,
        total_income: params.totalIncome,
        total_expense: params.totalExpense,
        imported_count: totalToImport,
        reconciled_count: params.matchedUpdates.length,
      });

      const batchInputs: TransactionInput[] = params.newEntries.map((e) => ({
        group_id: params.groupId,
        category_id: e.category_id || null,
        type: e.type,
        amount: e.amount,
        description: e.description,
        transaction_date: e.transaction_date,
        reconciled: true,
        reconciled_at: nowIso,
        bank_statement_id: statement.id,
        bank_account_id: resolvedAccountId,
        bank_name: params.bankName,
        external_id: e.external_id,
        counterparty_name: e.counterparty_name ?? null,
        counterparty_document: e.counterparty_document ?? null,
        counterparty_bank: e.counterparty_bank ?? null,
        payment_method: e.payment_method ?? null,
        statement_details: e.statement_details ?? null,
        source: 'statement',
      }));

      if (hasOpeningEntry && params.openingBalance !== null) {
        const openingDate =
          params.periodStart ?? params.newEntries[0]?.transaction_date ?? getTodayISO();
        const openingType: TransactionType = params.openingBalance > 0 ? 'income' : 'expense';
        const openingAmt = Math.round(Math.abs(params.openingBalance) * 100) / 100;
        const openingExtId = `opening_${deterministicExternalId(
          params.bankName,
          openingDate,
          openingType,
          openingAmt,
          `saldo_inicial_${params.accountNumber || 'default'}`,
          0
        )}`;
        batchInputs.unshift({
          group_id: params.groupId,
          category_id: null,
          type: openingType,
          amount: openingAmt,
          description: `Saldo Inicial (${params.bankName})`,
          transaction_date: openingDate,
          reconciled: true,
          reconciled_at: nowIso,
          bank_statement_id: statement.id,
          bank_account_id: resolvedAccountId,
          bank_name: params.bankName,
          external_id: openingExtId,
          statement_details: 'Ajuste de saldo inicial do extrato (compõe o saldo anterior)',
          source: 'statement',
        });
      }

      const inserted =
        batchInputs.length > 0 ? await service.createTransactionsBatch(user.id, batchInputs) : [];
      const skippedDuplicates = batchInputs.length - inserted.length;

      if (params.matchedUpdates.length > 0) {
        await service.markTransactionsReconciled(
          params.matchedUpdates.map((m) => ({
            id: m.id,
            bankStatementId: statement.id,
            bankAccountId: resolvedAccountId,
            bankName: params.bankName,
            externalId: m.externalId,
            counterpartyName: m.counterpartyName,
            counterpartyDocument: m.counterpartyDocument,
            counterpartyBank: m.counterpartyBank,
            paymentMethod: m.paymentMethod,
            statementDetails: m.statementDetails,
          }))
        );
      }

      const targetDate =
        params.periodEnd ?? params.newEntries[0]?.transaction_date ?? params.periodStart;
      let movedMonth = false;
      let targetYear = period.year;
      let targetMonth = period.month;
      if (targetDate) {
        const [yStr, mStr] = targetDate.slice(0, 10).split('-');
        targetYear = Number(yStr);
        targetMonth = Number(mStr);
        movedMonth =
          Number.isFinite(targetYear) &&
          Number.isFinite(targetMonth) &&
          (targetYear !== period.year || targetMonth !== period.month);
      }

      const currentGroupId = workspace.type === 'group' ? workspace.group.id : null;
      const movedWorkspace = params.groupId !== currentGroupId;

      if (movedMonth) setPeriod({ year: targetYear, month: targetMonth });
      if (movedWorkspace) {
        if (params.groupId) setWorkspaceToGroup(params.groupId);
        else setWorkspaceToPersonal();
      }
      if (!movedMonth && !movedWorkspace) {
        await refreshWorkspaceData();
      }

      const monthText = movedMonth ? ` em ${formatMonthYear(targetYear, targetMonth)}` : '';
      if (inserted.length === 0 && params.matchedUpdates.length === 0) {
        showToast(
          `Este extrato já foi importado — ${skippedDuplicates} lançamentos repetidos foram desconsiderados.`,
          'info'
        );
      } else if (skippedDuplicates > 0) {
        showToast(
          `Conciliação concluída${monthText}: ${inserted.length} importados, ${params.matchedUpdates.length} conciliados e ${skippedDuplicates} repetidos desconsiderados!`
        );
      } else {
        showToast(
          `Conciliação concluída${monthText}: ${inserted.length} importados e ${params.matchedUpdates.length} conciliados!`
        );
      }

      return {
        importedCount: inserted.length,
        reconciledCount: params.matchedUpdates.length,
      };
    },
    [
      user,
      service,
      period.year,
      period.month,
      workspace,
      setWorkspaceToGroup,
      setWorkspaceToPersonal,
      refreshWorkspaceData,
      showToast,
    ]
  );

  const addGoal = useCallback(
    async (input: GoalInput) => {
      if (!user) throw new Error('Usuário não autenticado.');
      const created = await service.createGoal(user.id, input);
      await refreshWorkspaceData();
      showToast('Meta criada com sucesso!');
      return created;
    },
    [user, service, refreshWorkspaceData, showToast]
  );

  const editGoal = useCallback(
    async (
      goalId: string,
      updates: Partial<Pick<Goal, 'title' | 'target_amount' | 'deadline' | 'status'>>
    ) => {
      await service.updateGoal(goalId, updates);
      await refreshWorkspaceData();
      showToast('Meta atualizada!');
    },
    [service, refreshWorkspaceData, showToast]
  );

  const removeGoal = useCallback(
    async (goalId: string) => {
      await service.deleteGoal(goalId);
      await refreshWorkspaceData();
      showToast('Meta removida.');
    },
    [service, refreshWorkspaceData, showToast]
  );

  const contributeToGoal = useCallback(
    async (goalId: string, amount: number) => {
      if (!user) return;
      await service.contributeToGoal(user.id, goalId, amount);
      await refreshWorkspaceData();
      showToast('Contribuição registrada na meta!');
    },
    [user, service, refreshWorkspaceData, showToast]
  );

  const addInvestmentSimulation = useCallback(
    async (input: InvestmentSimulationInput) => {
      if (!user) throw new Error('Usuário não autenticado.');
      const created = await service.createInvestmentSimulation(user.id, input);
      const creatorLabel =
        isSharedGroup && !created.creator_name
          ? profile?.full_name || 'Você'
          : created.creator_name;
      const hydrated = { ...created, creator_name: creatorLabel };
      setInvestmentSimulations((prev) => [hydrated, ...prev]);
      showToast(
        isSharedGroup
          ? 'Simulação salva para todo o grupo!'
          : 'Simulação salva na sua conta privada!'
      );
      return hydrated;
    },
    [user, service, isSharedGroup, profile?.full_name, showToast]
  );

  const deleteInvestmentSimulation = useCallback(
    async (simulationId: string) => {
      await service.deleteInvestmentSimulation(simulationId);
      setInvestmentSimulations((prev) => prev.filter((s) => s.id !== simulationId));
      showToast('Simulação removida.', 'info');
    },
    [service, showToast]
  );

  const value: AppContextValue = {
    mode,
    isInitializing,
    isLoadingData,
    user,
    profile,
    groups,
    personalAccounts,
    sharedGroups,
    workspace,
    isSharedGroup,
    isPrivateAccount,
    activeSpaceName,
    needsWorkspaceSelection,
    activeTab,
    period,
    members,
    categories,
    allWorkspaceCategories: rawCategories,
    hiddenCategoryIds,
    transactions,
    rollingTransactions,
    previousBalance,
    categoryBudgets,
    categoryBudgetSummary,
    cashflowForecast,
    goals,
    bankAccounts,
    bankStatements,
    scheduledItems,
    investmentSimulations,
    splitTransactions,
    groupSplits,
    groupSettlements,
    groupSplitSummary,
    whatsappLinked,
    guideEnabled,
    onboardingGuide,
    activeGuideStep,
    pendingInviteCode,
    toast,
    isGroupAdmin,
    isSuperAdmin,
    isPersonalPro,
    isGroupPro,
    isPro,
    activeGroupMaxMembers,
    mustChangePassword,
    canViewGroupBalance,
    hideValues,
    allProfiles,
    auditLogs,
    setActiveTab,
    setWorkspaceToPersonal,
    setWorkspaceToGroup,
    confirmWorkspaceSelection,
    openWorkspaceSelection,
    changeMonth,
    clearToast,
    showToast,
    toggleHideValues,
    setGuideEnabled,
    toggleGuideMode,
    clearPendingInvite,
    enterDemoMode,
    exitToAuth,
    signInWithPassword,
    signUp,
    requestTemporaryPassword,
    completePasswordChange,
    signOut,
    switchDemoProfile,
    resetDemo,
    refreshAuditLogs,
    refreshSuperAdminData,
    refreshWorkspaceData,
    refreshProfile,
    refreshGroups,
    setUserPlanBySuperAdmin,
    updateUserAccessBySuperAdmin,
    updateGroupAccessBySuperAdmin,
    exportMyLgpdData,
    deleteMyAccount,
    updateProfile,
    createPersonalAccount,
    createGroup,
    joinGroup,
    updateGroupBudget,
    updateGroupName,
    updateGroupMode,
    regenerateInviteCode,
    rotatePublicSplitToken,
    recordGroupSettlement,
    getSpaceBankAccounts,
    getSpaceCategories,
    getSpaceMembers,
    createCategoryForSpace,
    refreshWhatsAppLinkBadge,
    toggleMemberBalanceVisibility,
    removeGroupMember,
    addCategory,
    removeCategory,
    restoreDefaultCategory,
    addTransaction,
    addInstallmentTransactions,
    saveCategoryBudget,
    deleteCategoryBudget,
    editTransaction,
    removeTransaction,
    getReceiptUrl,
    getTransactionsByDateRange,
    getBalanceBeforeDate,
    applyBankReconciliation,
    addBankAccount,
    editBankAccount,
    removeBankAccount,
    addScheduledItem,
    editScheduledItem,
    removeScheduledItem,
    payScheduledItem,
    addGoal,
    editGoal,
    removeGoal,
    contributeToGoal,
    addInvestmentSimulation,
    deleteInvestmentSimulation,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp deve ser usado dentro de AppProvider.');
  return ctx;
}
