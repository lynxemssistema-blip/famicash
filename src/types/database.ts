export type MemberRole = 'admin' | 'member';
export type TransactionType = 'income' | 'expense';
export type GoalStatus = 'active' | 'completed';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  avatar_url: string | null;
  monthly_budget_limit: number;
  is_super_admin?: boolean;
  must_change_password?: boolean;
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
  created_at: string;
}

export interface TransactionWithRelations extends Transaction {
  author?: Profile | null;
  category?: Category | null;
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
}

export interface GoalInput {
  group_id: string | null;
  title: string;
  target_amount: number;
  deadline: string | null;
}

export interface MonthPeriod {
  year: number;
  month: number; // 1..12
}
