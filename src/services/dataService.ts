import type { LgpdDataExportPayload } from '../lib/lgpd';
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
  FamilyMemberWithProfile,
  Goal,
  GoalContribution,
  GoalInput,
  GoalWithContributions,
  GroupMode,
  GroupPlanTier,
  GroupSettlement,
  GroupSettlementInput,
  InvestmentSimulation,
  InvestmentSimulationInput,
  MonthPeriod,
  PlanStatus,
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

export interface UserAccessUpdate {
  plan_tier: PlanTier;
  plan_status: PlanStatus;
  plan_expires_at: string | null;
}

export interface GroupAccessUpdate {
  plan_tier: GroupPlanTier;
  plan_status: PlanStatus;
  max_members: number;
  plan_expires_at: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
}

export interface DataService {
  // Auth
  getCurrentUser(): Promise<AuthUser | null>;
  signInWithPassword(email: string, password: string): Promise<AuthUser>;
  signUp(
    email: string,
    password: string,
    fullName: string,
    phone: string
  ): Promise<{ user: AuthUser | null; needsEmailConfirmation: boolean; alreadyRegistered?: boolean }>;
  requestTemporaryPassword(email: string): Promise<{ message: string; demoTempPassword?: string }>;
  completePasswordChange(userId: string, newPassword: string): Promise<Profile>;
  signOut(): Promise<void>;
  onAuthStateChange(callback: (user: AuthUser | null) => void): () => void;

  // Profile, Super Admin & LGPD Access Control
  getProfile(userId: string): Promise<Profile>;
  updateProfile(
    userId: string,
    updates: Partial<
      Pick<
        Profile,
        'full_name' | 'monthly_budget_limit' | 'avatar_url' | 'phone' | 'pix_key_type' | 'pix_key' | 'pix_city'
      >
    >
  ): Promise<Profile>;
  setUserPlanTier?(targetUserId: string, planTier: PlanTier): Promise<Profile>;
  updateUserAccessBySuperAdmin(targetUserId: string, access: UserAccessUpdate): Promise<Profile>;
  updateGroupAccessBySuperAdmin(groupId: string, access: GroupAccessUpdate): Promise<FamilyGroup>;
  exportUserPersonalData(userId: string): Promise<LgpdDataExportPayload>;

  // Super Admin
  getAllGroupsForSuperAdmin(userId: string): Promise<UserGroupMembership[]>;
  getAllProfilesForSuperAdmin(): Promise<Profile[]>;

  // Audit History
  recordAuditLog(input: {
    userId: string;
    actorEmail?: string;
    actorName?: string;
    groupId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    summary: string;
    metadata?: Record<string, unknown>;
  }): Promise<void>;
  getAuditLogs(limit?: number): Promise<AuditLog[]>;

  // Groups & Members
  getUserGroups(userId: string): Promise<UserGroupMembership[]>;
  createGroup(
    userId: string,
    name: string,
    monthlyBudgetLimit: number,
    spaceKind?: SpaceKind,
    groupMode?: GroupMode,
    eventDate?: string | null
  ): Promise<UserGroupMembership>;
  joinGroupByCode(userId: string, inviteCode: string): Promise<string>;
  updateGroup(
    groupId: string,
    updates: Partial<Pick<FamilyGroup, 'name' | 'monthly_budget_limit' | 'group_mode' | 'event_date'>>
  ): Promise<FamilyGroup>;
  regenerateInviteCode(groupId: string): Promise<string>;
  rotatePublicSplitToken(groupId: string): Promise<string>;
  getGroupMembers(groupId: string): Promise<FamilyMemberWithProfile[]>;
  updateMemberPermission(memberId: string, canViewGroupBalance: boolean): Promise<void>;
  removeMember(memberId: string): Promise<void>;

  // Categories
  getCategories(userId: string, groupId: string | null): Promise<Category[]>;
  createCategory(userId: string, groupId: string | null, name: string, type: TransactionType, icon: string): Promise<Category>;
  deleteCategory(categoryId: string): Promise<void>;
  updateHiddenCategories(userId: string, groupId: string | null, hiddenIds: string[]): Promise<string[]>;

  // Transactions
  getTransactions(userId: string, groupId: string | null, period: MonthPeriod): Promise<TransactionWithRelations[]>;
  getTransactionsByDateRange(
    userId: string,
    groupId: string | null,
    startDate: string,
    endDate: string
  ): Promise<TransactionWithRelations[]>;
  getBalanceBeforeDate(
    userId: string,
    groupId: string | null,
    beforeDateIso: string
  ): Promise<number>;
  createTransaction(userId: string, input: TransactionInput): Promise<Transaction>;
  createTransactionsBatch(userId: string, inputs: TransactionInput[]): Promise<Transaction[]>;
  updateTransaction(transactionId: string, updates: Partial<TransactionInput>): Promise<Transaction>;
  markTransactionsReconciled(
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
  ): Promise<void>;
  deleteTransaction(transactionId: string): Promise<void>;
  uploadTransactionReceipt(userId: string, groupId: string | null, imageDataUrl: string): Promise<string>;
  getTransactionReceiptUrl(receiptPath: string): Promise<string | null>;
  deleteTransactionReceipt(receiptPath: string): Promise<void>;
  clearReceiptUrlCache?(): void;

  // Bank Accounts & Statements
  getBankAccounts(userId: string, groupId: string | null): Promise<BankAccount[]>;
  createBankAccount(userId: string, input: BankAccountInput): Promise<BankAccount>;
  updateBankAccount(accountId: string, updates: Partial<BankAccountInput>): Promise<BankAccount>;
  deleteBankAccount(accountId: string): Promise<void>;
  getBankStatements(userId: string, groupId: string | null): Promise<BankStatement[]>;
  createBankStatement(userId: string, input: BankStatementInput): Promise<BankStatement>;

  // Family Planning: Financings, Debt Installments, Recurring & Scheduled Items
  getScheduledItems(userId: string, groupId: string | null): Promise<ScheduledItem[]>;
  createScheduledItem(userId: string, input: ScheduledItemInput): Promise<ScheduledItem>;
  updateScheduledItem(itemId: string, updates: Partial<ScheduledItemInput>): Promise<ScheduledItem>;
  deleteScheduledItem(itemId: string): Promise<void>;

  // Goals
  getGoals(userId: string, groupId: string | null): Promise<GoalWithContributions[]>;
  createGoal(userId: string, input: GoalInput): Promise<Goal>;
  updateGoal(goalId: string, updates: Partial<Pick<Goal, 'title' | 'target_amount' | 'deadline' | 'status'>>): Promise<Goal>;
  deleteGoal(goalId: string): Promise<void>;
  contributeToGoal(userId: string, goalId: string, amount: number): Promise<GoalContribution>;

  // Investment Simulations (Free, Personal private vs Group shared)
  getInvestmentSimulations(userId: string, groupId: string | null): Promise<InvestmentSimulation[]>;
  createInvestmentSimulation(
    userId: string,
    input: InvestmentSimulationInput
  ): Promise<InvestmentSimulation>;
  deleteInvestmentSimulation(simulationId: string): Promise<void>;

  // Group Splits & Pix Settlements
  getGroupSplitData(groupId: string): Promise<{
    splitTransactions: TransactionWithRelations[];
    splits: TransactionSplit[];
    settlements: GroupSettlement[];
  }>;
  saveTransactionSplits(
    transactionId: string,
    groupId: string,
    splits: TransactionSplitInput[]
  ): Promise<TransactionSplit[]>;
  recordGroupSettlement(
    userId: string,
    input: GroupSettlementInput
  ): Promise<GroupSettlement>;

  // Category Budgets & 50-30-20
  getCategoryBudgets(userId: string, groupId: string | null): Promise<CategoryBudget[]>;
  upsertCategoryBudget(userId: string, input: CategoryBudgetInput): Promise<CategoryBudget>;
  deleteCategoryBudget(budgetId: string): Promise<void>;
}
