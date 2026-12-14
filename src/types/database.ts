export type MemberRole = 'admin' | 'member';
export type TransactionType = 'income' | 'expense';
export type GoalStatus = 'active' | 'completed';
export type BankAccountType = 'checking' | 'savings' | 'credit_card';
export type StatementFileFormat = 'ofx' | 'csv' | 'pdf';
export type ScheduledItemKind = 'financing' | 'debt_installment' | 'recurring' | 'scheduled';
export type ScheduledItemStatus = 'active' | 'completed' | 'paused';
export type BudgetBucket = 'essential' | 'want' | 'investment';
export type PlanTier = 'free' | 'pro';
export type GroupPlanTier = 'free' | 'group_2' | 'group_5' | 'group_15' | 'group_50' | 'event_15' | 'event_50';
export type PlanStatus = 'active' | 'pending' | 'past_due' | 'canceled';
export type GroupMode = 'continuous' | 'event';
export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';
export type SplitMode = 'none' | 'equal' | 'exact' | 'percent' | 'shares';
export type TransactionSource =
  | 'app'
  | 'receipt_ai'
  | 'statement'
  | 'whatsapp_text'
  | 'whatsapp_audio'
  | 'whatsapp_photo';
export type BillingPlanKey =
  | 'pro_monthly'
  | 'pro_yearly'
  | 'group_2_monthly'
  | 'group_2_yearly'
  | 'group_5_monthly'
  | 'group_5_yearly'
  | 'group_15_monthly'
  | 'group_15_yearly'
  | 'group_50_monthly'
  | 'group_50_yearly'
  | 'event_15_once'
  | 'event_50_once';
export type SpaceKind = 'group' | 'personal';
export type InvestmentProductId =
  | 'poupanca'
  | 'cdb'
  | 'tesouro_selic'
  | 'lci_lca'
  | 'tesouro_ipca'
  | 'tesouro_prefixado';
export type InvestmentTermUnit = 'days' | 'months' | 'years';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone?: string | null;
  pix_key_type?: PixKeyType | null;
  pix_key?: string | null;
  pix_city?: string | null;
  avatar_url: string | null;
  monthly_budget_limit: number;
  is_super_admin?: boolean;
  must_change_password?: boolean;
  hidden_category_ids?: string[];
  plan_tier?: PlanTier;
  plan_status?: PlanStatus;
  plan_expires_at?: string | null;
  asaas_customer_id?: string | null;
  asaas_subscription_id?: string | null;
  privacy_accepted_at?: string | null;
  terms_version?: string | null;
  created_at: string;
}

export interface AuditLog {
  id: string;
  user_id: string | null;
  actor_email: string;
  actor_name: string;
  group_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface FamilyGroup {
  id: string;
  name: string;
  invite_code: string;
  owner_id: string;
  monthly_budget_limit: number;
  space_kind?: SpaceKind;
  group_mode?: GroupMode;
  event_date?: string | null;
  public_split_token?: string | null;
  hidden_category_ids?: string[];
  plan_tier?: GroupPlanTier;
  plan_status?: PlanStatus;
  plan_expires_at?: string | null;
  max_members?: number;
  asaas_subscription_id?: string | null;
  created_at: string;
}

export interface FamilyMember {
  id: string;
  group_id: string;
  user_id: string;
  role: MemberRole;
  can_view_group_balance: boolean;
  joined_at: string;
}

export interface FamilyMemberWithProfile extends FamilyMember {
  profile: Profile;
}

export interface UserGroupMembership {
  group: FamilyGroup;
  membership: FamilyMember;
}

export interface Category {
  id: string;
  group_id: string | null;
  user_id: string | null;
  name: string;
  type: TransactionType;
  icon: string;
}

export interface BankAccount {
  id: string;
  user_id: string;
  group_id: string | null;
  bank_name: string;
  account_type: BankAccountType;
  account_number: string;
  branch: string;
  nickname: string;
  current_balance: number;
  credit_limit: number;
  closing_day: number | null;
  due_day: number | null;
  created_at: string;
}

export interface BankAccountInput {
  group_id: string | null;
  bank_name: string;
  account_type: BankAccountType;
  account_number: string;
  branch?: string;
  nickname?: string;
  current_balance?: number;
  credit_limit?: number;
  closing_day?: number | null;
  due_day?: number | null;
}

export interface BankStatement {
  id: string;
  user_id: string;
  group_id: string | null;
  bank_account_id?: string | null;
  bank_name: string;
  account_type: BankAccountType;
  account_number: string;
  file_name: string;
  file_format: StatementFileFormat;
  period_start: string | null;
  period_end: string | null;
  opening_balance: number | null;
  closing_balance: number | null;
  total_income: number;
  total_expense: number;
  imported_count: number;
  reconciled_count: number;
  created_at: string;
}

export interface BankStatementInput {
  group_id: string | null;
  bank_account_id?: string | null;
  bank_name: string;
  account_type: BankAccountType;
  account_number: string;
  file_name: string;
  file_format: StatementFileFormat;
  period_start: string | null;
  period_end: string | null;
  opening_balance: number | null;
  closing_balance: number | null;
  total_income: number;
  total_expense: number;
  imported_count: number;
  reconciled_count: number;
}

export interface ScheduledItem {
  id: string;
  user_id: string;
  group_id: string | null;
  bank_account_id: string | null;
  category_id: string | null;
  kind: ScheduledItemKind;
  type: TransactionType;
  title: string;
  amount: number;
  total_installments: number | null;
  paid_installments: number;
  due_day: number | null;
  next_due_date: string; // YYYY-MM-DD
  last_paid_date: string | null;
  status: ScheduledItemStatus;
  notes: string;
  created_at: string;
}

export interface ScheduledItemInput {
  group_id: string | null;
  bank_account_id: string | null;
  category_id: string | null;
  kind: ScheduledItemKind;
  type: TransactionType;
  title: string;
  amount: number;
  total_installments: number | null;
  paid_installments?: number;
  due_day: number | null;
  next_due_date: string;
  last_paid_date?: string | null;
  status?: ScheduledItemStatus;
  notes?: string;
}

export interface Transaction {
  id: string;
  user_id: string;
  group_id: string | null;
  category_id: string | null;
  type: TransactionType;
  amount: number;
  description: string;
  transaction_date: string; // YYYY-MM-DD
  receipt_path?: string | null;
  reconciled?: boolean;
  reconciled_at?: string | null;
  bank_statement_id?: string | null;
  bank_account_id?: string | null;
  scheduled_item_id?: string | null;
  bank_name?: string | null;
  external_id?: string | null;
  paid_by_user_id?: string | null;
  split_mode?: SplitMode;
  is_settlement?: boolean;
  installment_group_id?: string | null;
  installment_index?: number | null;
  installment_total?: number | null;
  counterparty_name?: string | null;
  counterparty_document?: string | null;
  counterparty_bank?: string | null;
  payment_method?: string | null;
  statement_details?: string | null;
  source?: TransactionSource;
  source_transcript?: string | null;
  created_at: string;
}

export interface CategoryBudget {
  id: string;
  user_id: string;
  group_id: string | null;
  category_id: string;
  monthly_limit: number;
  bucket: BudgetBucket;
  created_at: string;
  updated_at: string;
}

export interface CategoryBudgetInput {
  group_id: string | null;
  category_id: string;
  monthly_limit: number;
  bucket: BudgetBucket;
}

export interface TransactionSplit {
  id: string;
  transaction_id: string;
  group_id: string;
  user_id: string;
  share_amount: number;
  share_weight?: number | null;
  share_percent?: number | null;
  created_at: string;
}

export interface TransactionSplitInput {
  user_id: string;
  share_amount: number;
  share_weight?: number | null;
  share_percent?: number | null;
}

export interface GroupSettlement {
  id: string;
  group_id: string;
  from_user_id: string;
  to_user_id: string;
  amount: number;
  status: 'pending' | 'paid';
  pix_payload?: string | null;
  notes?: string;
  paid_at?: string | null;
  confirmed_by_user_id?: string | null;
  mirrored_tx_id?: string | null;
  created_at: string;
}

export interface GroupSettlementInput {
  group_id: string;
  from_user_id: string;
  to_user_id: string;
  amount: number;
  status?: 'pending' | 'paid';
  pix_payload?: string | null;
  notes?: string;
  mirror_to_ledger?: boolean;
}

export interface TransactionWithRelations extends Transaction {
  author?: Profile | null;
  payer?: Profile | null;
  category?: Category | null;
  splits?: TransactionSplit[];
}

export interface Goal {
  id: string;
  user_id: string;
  group_id: string | null;
  title: string;
  target_amount: number;
  current_amount: number;
  deadline: string | null; // YYYY-MM-DD
  status: GoalStatus;
  created_at: string;
}

export interface GoalContribution {
  id: string;
  goal_id: string;
  user_id: string;
  amount: number;
  created_at: string;
}

export interface GoalContributionWithProfile extends GoalContribution {
  contributor?: Profile | null;
}

export interface GoalWithContributions extends Goal {
  contributions: GoalContributionWithProfile[];
}

export type Workspace =
  | { type: 'personal' }
  | { type: 'group'; group: FamilyGroup; membership: FamilyMember };

export interface TransactionInput {
  group_id: string | null;
  category_id: string | null;
  type: TransactionType;
  amount: number;
  description: string;
  transaction_date: string;
  receipt_path?: string | null;
  reconciled?: boolean;
  reconciled_at?: string | null;
  bank_statement_id?: string | null;
  bank_account_id?: string | null;
  scheduled_item_id?: string | null;
  bank_name?: string | null;
  external_id?: string | null;
  paid_by_user_id?: string | null;
  split_mode?: SplitMode;
  is_settlement?: boolean;
  installment_group_id?: string | null;
  installment_index?: number | null;
  installment_total?: number | null;
  counterparty_name?: string | null;
  counterparty_document?: string | null;
  counterparty_bank?: string | null;
  payment_method?: string | null;
  statement_details?: string | null;
  source?: TransactionSource;
  source_transcript?: string | null;
  splits?: TransactionSplitInput[];
}

export interface GoalInput {
  group_id: string | null;
  title: string;
  target_amount: number;
  deadline: string | null;
}

export interface InvestmentSimulation {
  id: string;
  user_id: string;
  group_id: string | null;
  title: string;
  product_id: InvestmentProductId;
  initial_amount: number;
  monthly_contribution: number;
  term_value: number;
  term_unit: InvestmentTermUnit;
  custom_rate: number | null;
  selic_rate: number;
  cdi_rate: number;
  ipca_rate: number;
  tr_rate: number;
  notes: string;
  creator_name?: string;
  created_at: string;
  updated_at: string;
}

export interface InvestmentSimulationInput {
  group_id: string | null;
  title: string;
  product_id: InvestmentProductId;
  initial_amount: number;
  monthly_contribution: number;
  term_value: number;
  term_unit: InvestmentTermUnit;
  custom_rate: number | null;
  selic_rate: number;
  cdi_rate: number;
  ipca_rate: number;
  tr_rate: number;
  notes?: string;
}

export interface MonthPeriod {
  year: number;
  month: number; // 1..12
}

export interface WhatsAppLinkStatus {
  linked: boolean;
  verified: boolean;
  enabled: boolean;
  phone_e164: string;
  bot_phone: string;
  bot_instance: string;
  default_space_type: 'personal' | 'group';
  default_group_id: string | null;
  alert_due_bills: boolean;
  alert_thermometer: boolean;
  alert_group_splits: boolean;
  alert_weekly_summary: boolean;
  verified_at: string | null;
  pending_code_expires_at: string | null;
  monthly_ai_count: number;
  recent_logs: Array<{
    id: string;
    direction: 'inbound' | 'outbound';
    media_type: string;
    intent: string;
    transcript: string | null;
    reply_preview: string | null;
    created_at: string;
  }>;
}
