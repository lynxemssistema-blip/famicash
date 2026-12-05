-- ============================================================================
-- FamiCash — Schema Completo PostgreSQL / Supabase
-- Controle Financeiro Pessoal e Familiar (Multi-usuário com RLS Rigoroso)
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. TABELAS
-- ----------------------------------------------------------------------------

-- 1.1. Perfis de Usuários (espelho de auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  avatar_url text,
  monthly_budget_limit numeric(10,2) not null default 0 check (monthly_budget_limit >= 0),
  is_super_admin boolean not null default false,
  must_change_password boolean not null default false,
  hidden_category_ids text[] not null default '{}',
  plan_tier text not null default 'free' check (plan_tier in ('free', 'pro')),
  plan_status text not null default 'active' check (plan_status in ('active', 'pending', 'past_due', 'canceled')),
  plan_expires_at timestamptz,
  asaas_customer_id text,
  asaas_subscription_id text,
  privacy_accepted_at timestamptz,
  terms_version text,
  created_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists is_super_admin boolean not null default false;

alter table public.profiles
  add column if not exists must_change_password boolean not null default false;

alter table public.profiles
  add column if not exists hidden_category_ids text[] not null default '{}';

alter table public.profiles
  add column if not exists plan_tier text not null default 'free';

alter table public.profiles
  add column if not exists plan_status text not null default 'active';

alter table public.profiles
  add column if not exists plan_expires_at timestamptz;

alter table public.profiles
  add column if not exists asaas_customer_id text;

alter table public.profiles
  add column if not exists asaas_subscription_id text;

alter table public.profiles
  add column if not exists privacy_accepted_at timestamptz;

alter table public.profiles
  add column if not exists terms_version text;

-- 1.2. Função auxiliar para gerar código de convite único (ex: FAM-8492)
create or replace function public.generate_invite_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text;
  i integer;
  exists_code boolean;
begin
  loop
    code := 'FAM-';
    for i in 1..4 loop
      code := code || substr(chars, floor(random() * length(chars) + 1)::integer, 1);
    end loop;

    select exists(
      select 1 from public.family_groups where invite_code = code
    ) into exists_code;

    exit when not exists_code;
  end loop;
  return code;
end;
$$;

-- 1.3. Grupos Familiares e Contas Individuais Extras
create table if not exists public.family_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text unique not null default public.generate_invite_code(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  monthly_budget_limit numeric(10,2) not null default 0 check (monthly_budget_limit >= 0),
  space_kind text not null default 'group' check (space_kind in ('group', 'personal')),
  hidden_category_ids text[] not null default '{}',
  plan_tier text not null default 'free' check (plan_tier in ('free', 'group_2', 'group_5', 'group_15', 'group_50')),
  plan_status text not null default 'active' check (plan_status in ('active', 'pending', 'past_due', 'canceled')),
  plan_expires_at timestamptz,
  max_members integer not null default 2 check (max_members >= 1 and max_members <= 500),
  asaas_subscription_id text,
  created_at timestamptz not null default now()
);

alter table public.family_groups
  add column if not exists space_kind text not null default 'group' check (space_kind in ('group', 'personal'));

alter table public.family_groups
  add column if not exists hidden_category_ids text[] not null default '{}';

alter table public.family_groups
  add column if not exists plan_tier text not null default 'free';

alter table public.family_groups
  add column if not exists plan_status text not null default 'active';

alter table public.family_groups
  add column if not exists plan_expires_at timestamptz;

alter table public.family_groups
  add column if not exists max_members integer not null default 2;

alter table public.family_groups
  add column if not exists asaas_subscription_id text;

-- 1.4. Membros da Família (Pivô N:N)
create table if not exists public.family_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.family_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('admin', 'member')) default 'member',
  can_view_group_balance boolean not null default true,
  joined_at timestamptz not null default now(),
  unique (group_id, user_id)
);

-- 1.5. Categorias (Globais, Individuais ou do Grupo)
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references public.family_groups(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  name text not null,
  type text not null check (type in ('income', 'expense')),
  icon text not null default 'tag'
);

-- 1.5a. Contas Bancárias e Cartões de Crédito (Individuais ou Familiares)
create table if not exists public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  group_id uuid references public.family_groups(id) on delete cascade,
  bank_name text not null,
  account_type text not null check (account_type in ('checking', 'savings', 'credit_card')) default 'checking',
  account_number text not null default '',
  branch text not null default '',
  nickname text not null default '',
  current_balance numeric(12,2) not null default 0,
  credit_limit numeric(12,2) not null default 0 check (credit_limit >= 0),
  closing_day integer check (closing_day is null or (closing_day between 1 and 31)),
  due_day integer check (due_day is null or (due_day between 1 and 31)),
  created_at timestamptz not null default now()
);

-- 1.5b. Extratos Bancários & Faturas (Importação e Conciliação)
create table if not exists public.bank_statements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  group_id uuid references public.family_groups(id) on delete cascade,
  bank_account_id uuid references public.bank_accounts(id) on delete set null,
  bank_name text not null,
  account_type text not null default 'checking' check (account_type in ('checking', 'savings', 'credit_card')),
  account_number text not null default '',
  file_name text not null default '',
  file_format text not null check (file_format in ('ofx', 'csv', 'pdf')),
  period_start date,
  period_end date,
  opening_balance numeric(12,2),
  closing_balance numeric(12,2),
  total_income numeric(12,2) not null default 0,
  total_expense numeric(12,2) not null default 0,
  imported_count integer not null default 0,
  reconciled_count integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.bank_statements
  add column if not exists bank_account_id uuid references public.bank_accounts(id) on delete set null;
alter table public.bank_statements
  add column if not exists account_type text not null default 'checking';
alter table public.bank_statements
  add column if not exists account_number text not null default '';

-- 1.5c. Financiamentos, Parcelas de Dívidas, Recorrências e Programações Familiares
create table if not exists public.scheduled_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  group_id uuid references public.family_groups(id) on delete cascade,
  bank_account_id uuid references public.bank_accounts(id) on delete set null,
  category_id uuid references public.categories(id) on delete set null,
  kind text not null check (kind in ('financing', 'debt_installment', 'recurring', 'scheduled')),
  type text not null check (type in ('income', 'expense')),
  title text not null,
  amount numeric(12,2) not null check (amount > 0),
  total_installments integer check (total_installments is null or total_installments > 0),
  paid_installments integer not null default 0 check (paid_installments >= 0),
  due_day integer check (due_day is null or (due_day between 1 and 31)),
  next_due_date date not null,
  last_paid_date date,
  status text not null check (status in ('active', 'completed', 'paused')) default 'active',
  notes text not null default '',
  created_at timestamptz not null default now()
);

-- 1.6. Transações (Individuais se group_id IS NULL; Familiares se preenchido)
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  group_id uuid references public.family_groups(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  type text not null check (type in ('income', 'expense')),
  amount numeric(10,2) not null check (amount > 0),
  description text not null,
  transaction_date date not null default current_date,
  receipt_path text,
  reconciled boolean not null default false,
  reconciled_at timestamptz,
  bank_statement_id uuid references public.bank_statements(id) on delete set null,
  bank_account_id uuid references public.bank_accounts(id) on delete set null,
  scheduled_item_id uuid references public.scheduled_items(id) on delete set null,
  bank_name text,
  external_id text,
  created_at timestamptz not null default now()
);

alter table public.transactions
  add column if not exists receipt_path text;
alter table public.transactions
  add column if not exists reconciled boolean not null default false;
alter table public.transactions
  add column if not exists reconciled_at timestamptz;
alter table public.transactions
  add column if not exists bank_statement_id uuid references public.bank_statements(id) on delete set null;
alter table public.transactions
  add column if not exists bank_account_id uuid references public.bank_accounts(id) on delete set null;
alter table public.transactions
  add column if not exists scheduled_item_id uuid references public.scheduled_items(id) on delete set null;
alter table public.transactions
  add column if not exists bank_name text;
alter table public.transactions
  add column if not exists external_id text;

-- 1.7. Metas e Objetivos (Individuais ou Familiares)
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  group_id uuid references public.family_groups(id) on delete cascade,
  title text not null,
  target_amount numeric(10,2) not null check (target_amount > 0),
  current_amount numeric(10,2) not null default 0 check (current_amount >= 0),
  deadline date,
  status text not null check (status in ('active', 'completed')) default 'active',
  created_at timestamptz not null default now()
);

-- 1.8. Contribuições em Metas
create table if not exists public.goal_contributions (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.goals(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(10,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

-- 1.9. Histórico e Auditoria Completa (Acessos, Trocas de Senha e Operações)
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  actor_email text not null default '',
  actor_name text not null default '',
  group_id uuid references public.family_groups(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Índices para performance
create index if not exists idx_family_members_user_id on public.family_members(user_id);
create index if not exists idx_family_members_group_id on public.family_members(group_id);
create index if not exists idx_family_groups_owner_id on public.family_groups(owner_id);
create index if not exists idx_family_groups_owner_kind on public.family_groups(owner_id, space_kind);
create index if not exists idx_family_groups_asaas_sub on public.family_groups(asaas_subscription_id) where asaas_subscription_id is not null;
create index if not exists idx_categories_group_id on public.categories(group_id);
create index if not exists idx_categories_user_id on public.categories(user_id);
create index if not exists idx_transactions_user_group_date on public.transactions(user_id, group_id, transaction_date desc);
create index if not exists idx_transactions_group_date on public.transactions(group_id, transaction_date desc);
create index if not exists idx_transactions_category_id on public.transactions(category_id);
create index if not exists idx_transactions_personal_date on public.transactions(user_id, transaction_date desc) where group_id is null;
create index if not exists idx_transactions_external_id on public.transactions(external_id) where external_id is not null;
create index if not exists idx_transactions_bank_statement_id on public.transactions(bank_statement_id) where bank_statement_id is not null;
create index if not exists idx_transactions_bank_account_id on public.transactions(bank_account_id) where bank_account_id is not null;
create index if not exists idx_bank_statements_user_group on public.bank_statements(user_id, group_id, created_at desc);
create index if not exists idx_bank_statements_group_date on public.bank_statements(group_id, created_at desc);
create index if not exists idx_bank_statements_account_id on public.bank_statements(bank_account_id) where bank_account_id is not null;
create index if not exists idx_bank_accounts_user_group on public.bank_accounts(user_id, group_id);
create index if not exists idx_bank_accounts_group_id on public.bank_accounts(group_id);
create index if not exists idx_scheduled_items_user_group_due on public.scheduled_items(user_id, group_id, next_due_date asc);
create index if not exists idx_scheduled_items_group_due on public.scheduled_items(group_id, next_due_date asc);
create index if not exists idx_goals_user_group on public.goals(user_id, group_id);
create index if not exists idx_goals_group_id on public.goals(group_id);
create index if not exists idx_goal_contributions_goal_id on public.goal_contributions(goal_id);
create index if not exists idx_goal_contributions_user_id on public.goal_contributions(user_id);
create index if not exists idx_profiles_email_lower on public.profiles(lower(email));
create index if not exists idx_audit_logs_created_at on public.audit_logs(created_at desc);
create index if not exists idx_audit_logs_user_date on public.audit_logs(user_id, created_at desc);
create index if not exists idx_audit_logs_group_date on public.audit_logs(group_id, created_at desc);
create index if not exists idx_profiles_asaas_customer on public.profiles(asaas_customer_id) where asaas_customer_id is not null;

-- 1.10. Pagamentos e Assinaturas Asaas (escrita exclusiva server-side / service_role)
create table if not exists public.asaas_payments (
  id uuid primary key default gen_random_uuid(),
  asaas_payment_id text unique not null,
  asaas_subscription_id text,
  asaas_customer_id text,
  user_id uuid references public.profiles(id) on delete set null,
  group_id uuid references public.family_groups(id) on delete set null,
  event_type text not null,
  billing_type text not null default 'PIX',
  status text not null,
  amount numeric(12,2) not null default 0,
  net_value numeric(12,2),
  due_date date,
  payment_date date,
  invoice_url text,
  external_reference text,
  synced_transaction_id uuid references public.transactions(id) on delete set null,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_asaas_payments_user on public.asaas_payments(user_id, created_at desc);
create index if not exists idx_asaas_payments_group on public.asaas_payments(group_id, created_at desc) where group_id is not null;
create unique index if not exists idx_transactions_unique_personal_ext on public.transactions(user_id, external_id) where external_id is not null and group_id is null;
create unique index if not exists idx_transactions_unique_group_ext on public.transactions(group_id, external_id) where external_id is not null and group_id is not null;

-- 1.11. Campanhas WhatsApp Evolution API (Super Admin)
create table if not exists public.wa_settings (
  id text primary key default 'default',
  api_url text not null default '',
  global_api_key text not null default '',
  default_instance text not null default 'Suporte Lynx',
  instance_token text not null default '',
  instance_aliases jsonb not null default '{"Suporte Lynx":"Lynx EMS Sistema"}'::jsonb,
  min_delay_seconds integer not null default 18 check (min_delay_seconds >= 10),
  max_delay_seconds integer not null default 138 check (max_delay_seconds >= min_delay_seconds),
  daily_limit_per_instance integer not null default 120 check (daily_limit_per_instance >= 1),
  updated_at timestamptz not null default now()
);

create table if not exists public.wa_contacts (
  id uuid primary key default gen_random_uuid(),
  instance_name text not null,
  phone text not null,
  remote_jid text not null,
  contact_name text not null default '',
  profile_pic_url text,
  opted_out boolean not null default false,
  last_sent_at timestamptz,
  last_sent_month text,
  synced_at timestamptz not null default now(),
  unique (instance_name, phone)
);

create table if not exists public.wa_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'scheduled'
    check (status in ('draft', 'scheduled', 'running', 'paused', 'completed', 'canceled')),
  send_instance text,
  creative_path text,
  creative_caption_mode text not null default 'unique_auto',
  min_delay_seconds integer not null default 18,
  max_delay_seconds integer not null default 138,
  include_optout_footer boolean not null default true,
  scheduled_at timestamptz not null default now(),
  total_targets integer not null default 0,
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.wa_dispatches (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.wa_campaigns(id) on delete cascade,
  contact_id uuid references public.wa_contacts(id) on delete set null,
  instance_name text not null,
  phone text not null,
  contact_name text not null default '',
  sent_month text not null,
  tracking_code text unique not null,
  message_text text not null,
  creative_url text,
  status text not null default 'queued'
    check (status in ('queued', 'sending', 'sent', 'failed', 'skipped_monthly_limit', 'canceled')),
  scheduled_for timestamptz not null,
  sent_at timestamptz,
  error_message text,
  click_count integer not null default 0,
  first_clicked_at timestamptz,
  last_clicked_at timestamptz,
  registered_user_id uuid references public.profiles(id) on delete set null,
  registered_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_wa_contacts_phone on public.wa_contacts(phone);
create index if not exists idx_wa_contacts_instance on public.wa_contacts(instance_name);
create unique index if not exists idx_wa_dispatches_unique_phone_month
  on public.wa_dispatches(phone, sent_month)
  where status in ('queued', 'sending', 'sent');
create index if not exists idx_wa_dispatches_campaign_status_sched
  on public.wa_dispatches(campaign_id, status, scheduled_for asc);
create index if not exists idx_wa_dispatches_tracking on public.wa_dispatches(tracking_code);
create index if not exists idx_wa_dispatches_registered_user
  on public.wa_dispatches(registered_user_id)
  where registered_user_id is not null;

-- ----------------------------------------------------------------------------
-- 2. FUNÇÕES AUXILIARES SECURITY DEFINER (Evitam recursão infinita em RLS)
-- ----------------------------------------------------------------------------

create or replace function public.try_parse_uuid(p_text text)
returns uuid
language plpgsql
immutable
set search_path = public
as $$
begin
  return p_text::uuid;
exception when others then
  return null;
end;
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.is_super_admin = true
  );
$$;

create or replace function public.is_group_member(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_super_admin()
    or exists (
      select 1
      from public.family_members fm
      where fm.group_id = p_group_id
        and fm.user_id = (select auth.uid())
    );
$$;

create or replace function public.is_group_owner(p_group_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.family_groups fg
    where fg.id = p_group_id
      and fg.owner_id = p_user_id
  );
$$;

create or replace function public.is_group_admin(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_super_admin()
    or exists (
      select 1
      from public.family_members fm
      where fm.group_id = p_group_id
        and fm.user_id = (select auth.uid())
        and fm.role = 'admin'
    );
$$;

create or replace function public.can_view_group_transactions(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_super_admin()
    or exists (
      select 1
      from public.family_members fm
      where fm.group_id = p_group_id
        and fm.user_id = (select auth.uid())
        and (fm.role = 'admin' or fm.can_view_group_balance = true)
    );
$$;

create or replace function public.shares_group_with(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_super_admin()
    or exists (
      select 1
      from public.family_members fm_me
      join public.family_members fm_other
        on fm_me.group_id = fm_other.group_id
      where fm_me.user_id = (select auth.uid())
        and fm_other.user_id = p_profile_id
    );
$$;

-- ----------------------------------------------------------------------------
-- 3. TRIGGERS E AUTOMAÇÕES SQL
-- ----------------------------------------------------------------------------

-- 3.1. Trigger de Novo Usuário -> cria registro em profiles
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  derived_name text;
  accepted_terms text;
  accepted_ts timestamptz;
begin
  derived_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(new.email, 'Usuário'), '@', 1)
  );
  accepted_terms := nullif(trim(new.raw_user_meta_data ->> 'terms_version'), '');
  if accepted_terms is not null or nullif(trim(new.raw_user_meta_data ->> 'privacy_accepted_at'), '') is not null then
    accepted_ts := now();
  else
    accepted_ts := null;
  end if;

  insert into public.profiles (
    id,
    full_name,
    email,
    avatar_url,
    plan_tier,
    plan_status,
    privacy_accepted_at,
    terms_version
  )
  values (
    new.id,
    derived_name,
    coalesce(new.email, ''),
    new.raw_user_meta_data ->> 'avatar_url',
    'free',
    'active',
    accepted_ts,
    accepted_terms
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = case
          when public.profiles.full_name = '' then excluded.full_name
          else public.profiles.full_name
        end,
        privacy_accepted_at = coalesce(public.profiles.privacy_accepted_at, excluded.privacy_accepted_at),
        terms_version = coalesce(public.profiles.terms_version, excluded.terms_version);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 3.2. Trigger de Criação de Grupo -> insere owner_id como admin em family_members
create or replace function public.handle_new_family_group()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.family_members (group_id, user_id, role, can_view_group_balance)
  values (new.id, new.owner_id, 'admin', true)
  on conflict (group_id, user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_family_group_created on public.family_groups;
create trigger on_family_group_created
  after insert on public.family_groups
  for each row execute function public.handle_new_family_group();

-- 3.3. Trigger de Contribuição em Metas -> soma amount ao current_amount
create or replace function public.handle_goal_contribution_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.goals
  set current_amount = current_amount + new.amount,
      status = case
        when current_amount + new.amount >= target_amount then 'completed'
        else 'active'
      end
  where id = new.goal_id;

  return new;
end;
$$;

drop trigger if exists on_goal_contribution_inserted on public.goal_contributions;
create trigger on_goal_contribution_inserted
  after insert on public.goal_contributions
  for each row execute function public.handle_goal_contribution_insert();

-- 3.4. Trigger de Exclusão de Contribuição -> recalcula current_amount
create or replace function public.handle_goal_contribution_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.goals
  set current_amount = greatest(0, current_amount - old.amount),
      status = case
        when greatest(0, current_amount - old.amount) >= target_amount then 'completed'
        else 'active'
      end
  where id = old.goal_id;

  return old;
end;
$$;

drop trigger if exists on_goal_contribution_deleted on public.goal_contributions;
create trigger on_goal_contribution_deleted
  after delete on public.goal_contributions
  for each row execute function public.handle_goal_contribution_delete();

-- 3.5. Proteção contra auto-promoção para Super Admin e adulteração de assinatura
create or replace function public.prevent_super_admin_escalation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('postgres', 'supabase_admin', 'service_role')
     and not public.is_super_admin() then
    if new.is_super_admin is distinct from old.is_super_admin then
      raise exception 'Apenas um Super Admin pode alterar permissões de Super Admin.';
    end if;
    if new.plan_tier is distinct from old.plan_tier
       or new.plan_status is distinct from old.plan_status
       or new.plan_expires_at is distinct from old.plan_expires_at
       or new.asaas_customer_id is distinct from old.asaas_customer_id
       or new.asaas_subscription_id is distinct from old.asaas_subscription_id then
      raise exception 'O status da assinatura é gerenciado apenas pelo gateway de pagamentos.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_super_admin_column on public.profiles;
create trigger protect_super_admin_column
  before update on public.profiles
  for each row execute function public.prevent_super_admin_escalation();

-- 3.5b. Proteção contra alteração indevida de autoria (user_id imutável)
create or replace function public.protect_immutable_owner()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.user_id is distinct from old.user_id then
    if current_user not in ('postgres', 'supabase_admin', 'service_role')
       and not public.is_super_admin() then
      raise exception 'Não é permitido transferir a autoria do registro.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_transactions_owner on public.transactions;
create trigger protect_transactions_owner
  before update on public.transactions
  for each row execute function public.protect_immutable_owner();

drop trigger if exists protect_goals_owner on public.goals;
create trigger protect_goals_owner
  before update on public.goals
  for each row execute function public.protect_immutable_owner();

drop trigger if exists protect_bank_statements_owner on public.bank_statements;
create trigger protect_bank_statements_owner
  before update on public.bank_statements
  for each row execute function public.protect_immutable_owner();

drop trigger if exists protect_bank_accounts_owner on public.bank_accounts;
create trigger protect_bank_accounts_owner
  before update on public.bank_accounts
  for each row execute function public.protect_immutable_owner();

drop trigger if exists protect_scheduled_items_owner on public.scheduled_items;
create trigger protect_scheduled_items_owner
  before update on public.scheduled_items
  for each row execute function public.protect_immutable_owner();

-- 3.5c. Proteção contra transferência de propriedade de grupo e integridade de espaço em FKs
create or replace function public.protect_immutable_group_owner()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.owner_id is distinct from old.owner_id then
    if current_user not in ('postgres', 'supabase_admin', 'service_role')
       and not public.is_super_admin() then
      raise exception 'Não é permitido transferir a propriedade do grupo familiar.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_family_groups_owner on public.family_groups;
create trigger protect_family_groups_owner
  before update on public.family_groups
  for each row execute function public.protect_immutable_group_owner();

create or replace function public.prevent_group_plan_escalation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('postgres', 'supabase_admin', 'service_role')
     and not public.is_super_admin() then
    if new.plan_tier is distinct from old.plan_tier
       or new.plan_status is distinct from old.plan_status
       or new.plan_expires_at is distinct from old.plan_expires_at
       or new.max_members is distinct from old.max_members
       or new.asaas_subscription_id is distinct from old.asaas_subscription_id then
      raise exception 'O pacote do grupo é gerenciado apenas pelo gateway de pagamentos ou pelo Super Admin.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_family_group_plan on public.family_groups;
create trigger protect_family_group_plan
  before update on public.family_groups
  for each row execute function public.prevent_group_plan_escalation();

create or replace function public.enforce_transaction_scope_integrity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.bank_account_id is not null then
    if not exists (
      select 1
      from public.bank_accounts ba
      where ba.id = new.bank_account_id
        and (
          (new.group_id is null and ba.group_id is null and ba.user_id = new.user_id)
          or (new.group_id is not null and ba.group_id = new.group_id)
        )
    ) then
      raise exception 'Referência inválida: o registro vinculado não pertence a este espaço.';
    end if;
  end if;

  if new.bank_statement_id is not null then
    if not exists (
      select 1
      from public.bank_statements bs
      where bs.id = new.bank_statement_id
        and (
          (new.group_id is null and bs.group_id is null and bs.user_id = new.user_id)
          or (new.group_id is not null and bs.group_id = new.group_id)
        )
    ) then
      raise exception 'Referência inválida: o registro vinculado não pertence a este espaço.';
    end if;
  end if;

  if new.scheduled_item_id is not null then
    if not exists (
      select 1
      from public.scheduled_items si
      where si.id = new.scheduled_item_id
        and (
          (new.group_id is null and si.group_id is null and si.user_id = new.user_id)
          or (new.group_id is not null and si.group_id = new.group_id)
        )
    ) then
      raise exception 'Referência inválida: o registro vinculado não pertence a este espaço.';
    end if;
  end if;

  if new.category_id is not null then
    if not exists (
      select 1
      from public.categories c
      where c.id = new.category_id
        and (
          (c.group_id is null and c.user_id is null)
          or (new.group_id is null and c.group_id is null and c.user_id = new.user_id)
          or (new.group_id is not null and c.group_id = new.group_id)
        )
    ) then
      raise exception 'Referência inválida: o registro vinculado não pertence a este espaço.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_transactions_scope on public.transactions;
create trigger enforce_transactions_scope
  before insert or update on public.transactions
  for each row execute function public.enforce_transaction_scope_integrity();

create or replace function public.enforce_bank_statement_scope_integrity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.bank_account_id is not null then
    if not exists (
      select 1
      from public.bank_accounts ba
      where ba.id = new.bank_account_id
        and (
          (new.group_id is null and ba.group_id is null and ba.user_id = new.user_id)
          or (new.group_id is not null and ba.group_id = new.group_id)
        )
    ) then
      raise exception 'Referência inválida: o registro vinculado não pertence a este espaço.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_bank_statements_scope on public.bank_statements;
create trigger enforce_bank_statements_scope
  before insert or update on public.bank_statements
  for each row execute function public.enforce_bank_statement_scope_integrity();

create or replace function public.enforce_scheduled_item_scope_integrity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.bank_account_id is not null then
    if not exists (
      select 1
      from public.bank_accounts ba
      where ba.id = new.bank_account_id
        and (
          (new.group_id is null and ba.group_id is null and ba.user_id = new.user_id)
          or (new.group_id is not null and ba.group_id = new.group_id)
        )
    ) then
      raise exception 'Referência inválida: o registro vinculado não pertence a este espaço.';
    end if;
  end if;

  if new.category_id is not null then
    if not exists (
      select 1
      from public.categories c
      where c.id = new.category_id
        and (
          (c.group_id is null and c.user_id is null)
          or (new.group_id is null and c.group_id is null and c.user_id = new.user_id)
          or (new.group_id is not null and c.group_id = new.group_id)
        )
    ) then
      raise exception 'Referência inválida: o registro vinculado não pertence a este espaço.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_scheduled_items_scope on public.scheduled_items;
create trigger enforce_scheduled_items_scope
  before insert or update on public.scheduled_items
  for each row execute function public.enforce_scheduled_item_scope_integrity();

-- 3.6. Auditoria Automática para alterações em tabelas principais
create or replace function public.audit_table_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid;
  v_actor_email text := '';
  v_actor_name text := '';
  v_group_id uuid := null;
  v_entity_id text := null;
  v_action text;
  v_summary text;
  v_meta jsonb := '{}'::jsonb;
begin
  v_actor_id := auth.uid();

  if tg_table_name = 'family_groups' then
    if tg_op = 'INSERT' then
      v_actor_id := coalesce(v_actor_id, new.owner_id);
      v_group_id := new.id;
      v_entity_id := new.id::text;
      v_action := 'group_created';
      v_summary := 'Criou o grupo familiar "' || new.name || '"';
      v_meta := jsonb_build_object('name', new.name, 'monthly_budget_limit', new.monthly_budget_limit);
    elsif tg_op = 'UPDATE' then
      v_actor_id := coalesce(v_actor_id, new.owner_id);
      v_group_id := new.id;
      v_entity_id := new.id::text;
      v_action := 'group_updated';
      v_summary := 'Atualizou configurações do grupo "' || new.name || '"';
      v_meta := jsonb_build_object(
        'old_name', old.name,
        'new_name', new.name,
        'old_budget', old.monthly_budget_limit,
        'new_budget', new.monthly_budget_limit,
        'invite_code_changed', old.invite_code is distinct from new.invite_code
      );
    else
      v_actor_id := coalesce(v_actor_id, old.owner_id);
      v_entity_id := old.id::text;
      v_action := 'group_deleted';
      v_summary := 'Excluiu o grupo familiar "' || old.name || '"';
    end if;

  elsif tg_table_name = 'family_members' then
    if tg_op = 'INSERT' then
      v_actor_id := coalesce(v_actor_id, new.user_id);
      v_group_id := new.group_id;
      v_entity_id := new.id::text;
      v_action := 'member_joined';
      v_summary := 'Ingressou no grupo familiar como ' || new.role;
      v_meta := jsonb_build_object('target_user_id', new.user_id, 'role', new.role);
    elsif tg_op = 'UPDATE' then
      v_actor_id := coalesce(v_actor_id, new.user_id);
      v_group_id := new.group_id;
      v_entity_id := new.id::text;
      v_action := 'member_updated';
      v_summary := 'Alterou permissão de integrante no grupo';
      v_meta := jsonb_build_object(
        'target_user_id', new.user_id,
        'can_view_group_balance', new.can_view_group_balance,
        'role', new.role
      );
    else
      v_actor_id := coalesce(v_actor_id, old.user_id);
      v_group_id := old.group_id;
      v_entity_id := old.id::text;
      v_action := 'member_removed';
      v_summary := 'Saiu ou foi removido do grupo familiar';
      v_meta := jsonb_build_object('target_user_id', old.user_id);
    end if;

  elsif tg_table_name = 'transactions' then
    if tg_op = 'INSERT' then
      v_actor_id := coalesce(v_actor_id, new.user_id);
      v_group_id := new.group_id;
      v_entity_id := new.id::text;
      v_action := 'transaction_created';
      v_summary := 'Lançou ' || (case when new.type = 'income' then 'receita' else 'despesa' end)
        || ' "' || new.description || '" (R$ ' || trim(to_char(new.amount, '999999990D99')) || ')';
      v_meta := jsonb_build_object(
        'type', new.type,
        'amount', new.amount,
        'description', new.description,
        'has_receipt', new.receipt_path is not null
      );
    elsif tg_op = 'UPDATE' then
      v_actor_id := coalesce(v_actor_id, new.user_id);
      v_group_id := new.group_id;
      v_entity_id := new.id::text;
      v_action := 'transaction_updated';
      v_summary := 'Editou lançamento "' || new.description || '" (R$ ' || trim(to_char(new.amount, '999999990D99')) || ')';
      v_meta := jsonb_build_object(
        'old_amount', old.amount,
        'new_amount', new.amount,
        'has_receipt', new.receipt_path is not null
      );
    else
      v_actor_id := coalesce(v_actor_id, old.user_id);
      v_group_id := old.group_id;
      v_entity_id := old.id::text;
      v_action := 'transaction_deleted';
      v_summary := 'Excluiu lançamento "' || old.description || '" (R$ ' || trim(to_char(old.amount, '999999990D99')) || ')';
      v_meta := jsonb_build_object('amount', old.amount, 'description', old.description);
    end if;

  elsif tg_table_name = 'bank_statements' then
    if tg_op = 'INSERT' then
      v_actor_id := coalesce(v_actor_id, new.user_id);
      v_group_id := new.group_id;
      v_entity_id := new.id::text;
      v_action := 'statement_imported';
      v_summary := 'Conciliou extrato ' || new.bank_name || ' (' || upper(new.file_format) || '): '
        || new.imported_count || ' novos, ' || new.reconciled_count || ' conciliados';
      v_meta := jsonb_build_object(
        'bank_name', new.bank_name,
        'file_format', new.file_format,
        'imported_count', new.imported_count,
        'reconciled_count', new.reconciled_count
      );
    elsif tg_op = 'DELETE' then
      v_actor_id := coalesce(v_actor_id, old.user_id);
      v_group_id := old.group_id;
      v_entity_id := old.id::text;
      v_action := 'statement_deleted';
      v_summary := 'Excluiu extrato ' || old.bank_name || ' (' || old.file_name || ')';
    else
      return coalesce(new, old);
    end if;

  elsif tg_table_name = 'bank_accounts' then
    if tg_op = 'INSERT' then
      v_actor_id := coalesce(v_actor_id, new.user_id);
      v_group_id := new.group_id;
      v_entity_id := new.id::text;
      v_action := 'bank_account_created';
      v_summary := 'Cadastrou conta/cartão ' || new.bank_name
        || (case when new.account_number <> '' then ' (' || new.account_number || ')' else '' end);
      v_meta := jsonb_build_object('bank_name', new.bank_name, 'account_type', new.account_type);
    elsif tg_op = 'DELETE' then
      v_actor_id := coalesce(v_actor_id, old.user_id);
      v_group_id := old.group_id;
      v_entity_id := old.id::text;
      v_action := 'bank_account_deleted';
      v_summary := 'Removeu conta/cartão ' || old.bank_name;
    else
      return coalesce(new, old);
    end if;

  elsif tg_table_name = 'scheduled_items' then
    if tg_op = 'INSERT' then
      v_actor_id := coalesce(v_actor_id, new.user_id);
      v_group_id := new.group_id;
      v_entity_id := new.id::text;
      v_action := 'scheduled_item_created';
      v_summary := 'Cadastrou programação "' || new.title || '" (R$ ' || trim(to_char(new.amount, '999999990D99')) || ')';
      v_meta := jsonb_build_object('kind', new.kind, 'type', new.type, 'amount', new.amount);
    elsif tg_op = 'DELETE' then
      v_actor_id := coalesce(v_actor_id, old.user_id);
      v_group_id := old.group_id;
      v_entity_id := old.id::text;
      v_action := 'scheduled_item_deleted';
      v_summary := 'Removeu programação "' || old.title || '"';
    else
      return coalesce(new, old);
    end if;

  elsif tg_table_name = 'goals' then
    if tg_op = 'INSERT' then
      v_actor_id := coalesce(v_actor_id, new.user_id);
      v_group_id := new.group_id;
      v_entity_id := new.id::text;
      v_action := 'goal_created';
      v_summary := 'Criou meta "' || new.title || '" (alvo R$ ' || trim(to_char(new.target_amount, '999999990D99')) || ')';
    elsif tg_op = 'UPDATE' then
      -- Evita duplicar ruído quando trigger de contribuição atualiza apenas current_amount
      if old.title = new.title and old.target_amount = new.target_amount
         and old.deadline is not distinct from new.deadline
         and old.status = new.status then
        return new;
      end if;
      v_actor_id := coalesce(v_actor_id, new.user_id);
      v_group_id := new.group_id;
      v_entity_id := new.id::text;
      v_action := 'goal_updated';
      v_summary := 'Atualizou meta "' || new.title || '" (status: ' || new.status || ')';
    else
      v_actor_id := coalesce(v_actor_id, old.user_id);
      v_group_id := old.group_id;
      v_entity_id := old.id::text;
      v_action := 'goal_deleted';
      v_summary := 'Excluiu meta "' || old.title || '"';
    end if;

  elsif tg_table_name = 'goal_contributions' then
    if tg_op = 'INSERT' then
      v_actor_id := coalesce(v_actor_id, new.user_id);
      select g.group_id into v_group_id from public.goals g where g.id = new.goal_id;
      v_entity_id := new.id::text;
      v_action := 'goal_contribution';
      v_summary := 'Contribuiu com R$ ' || trim(to_char(new.amount, '999999990D99')) || ' em uma meta';
      v_meta := jsonb_build_object('goal_id', new.goal_id, 'amount', new.amount);
    else
      v_actor_id := coalesce(v_actor_id, old.user_id);
      select g.group_id into v_group_id from public.goals g where g.id = old.goal_id;
      v_entity_id := old.id::text;
      v_action := 'goal_contribution_deleted';
      v_summary := 'Removeu contribuição de R$ ' || trim(to_char(old.amount, '999999990D99'));
    end if;

  elsif tg_table_name = 'profiles' and tg_op = 'UPDATE' then
    v_actor_id := coalesce(v_actor_id, new.id);
    v_entity_id := new.id::text;
    if new.must_change_password is distinct from old.must_change_password then
      if new.must_change_password then
        return new;
      else
        v_action := 'password_changed';
        v_summary := 'Definiu nova senha definitiva após recuperação';
      end if;
    elsif new.is_super_admin is distinct from old.is_super_admin then
      v_action := 'super_admin_changed';
      v_summary := 'Alterou privilégio de Super Admin para ' || new.is_super_admin::text;
    else
      v_action := 'profile_updated';
      v_summary := 'Atualizou dados do perfil (' || new.full_name || ')';
    end if;
  else
    return coalesce(new, old);
  end if;

  if v_actor_id is not null then
    select coalesce(p.email, ''), coalesce(p.full_name, '')
      into v_actor_email, v_actor_name
      from public.profiles p
      where p.id = v_actor_id;
    if not found then
      v_actor_id := null;
    end if;
  end if;

  if v_group_id is not null then
    if not exists (select 1 from public.family_groups fg where fg.id = v_group_id) then
      v_group_id := null;
    end if;
  end if;

  insert into public.audit_logs (
    user_id, actor_email, actor_name, group_id, action, entity_type, entity_id, summary, metadata
  ) values (
    v_actor_id,
    coalesce(v_actor_email, ''),
    coalesce(v_actor_name, ''),
    v_group_id,
    v_action,
    tg_table_name,
    v_entity_id,
    v_summary,
    v_meta
  );

  return coalesce(new, old);
end;
$$;

drop trigger if exists audit_family_groups on public.family_groups;
create trigger audit_family_groups
  after insert or update or delete on public.family_groups
  for each row execute function public.audit_table_changes();

drop trigger if exists audit_family_members on public.family_members;
create trigger audit_family_members
  after insert or update or delete on public.family_members
  for each row execute function public.audit_table_changes();

drop trigger if exists audit_transactions on public.transactions;
create trigger audit_transactions
  after insert or update or delete on public.transactions
  for each row execute function public.audit_table_changes();

drop trigger if exists audit_goals on public.goals;
create trigger audit_goals
  after insert or update or delete on public.goals
  for each row execute function public.audit_table_changes();

drop trigger if exists audit_goal_contributions on public.goal_contributions;
create trigger audit_goal_contributions
  after insert or delete on public.goal_contributions
  for each row execute function public.audit_table_changes();

drop trigger if exists audit_profiles on public.profiles;
create trigger audit_profiles
  after update on public.profiles
  for each row execute function public.audit_table_changes();

drop trigger if exists audit_bank_statements on public.bank_statements;
create trigger audit_bank_statements
  after insert or delete on public.bank_statements
  for each row execute function public.audit_table_changes();

drop trigger if exists audit_bank_accounts on public.bank_accounts;
create trigger audit_bank_accounts
  after insert or delete on public.bank_accounts
  for each row execute function public.audit_table_changes();

drop trigger if exists audit_scheduled_items on public.scheduled_items;
create trigger audit_scheduled_items
  after insert or delete on public.scheduled_items
  for each row execute function public.audit_table_changes();

-- ----------------------------------------------------------------------------
-- 4. FUNÇÕES RPC (Entrada por Código de Convite & Regeneração)
-- ----------------------------------------------------------------------------

create or replace function public.join_group_by_invite_code(p_invite_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_group record;
  v_clean_code text;
  v_member_count integer;
  v_limit integer;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Usuário não autenticado.';
  end if;

  v_clean_code := upper(trim(coalesce(p_invite_code, '')));
  if v_clean_code = '' then
    raise exception 'Informe um código de convite válido.';
  end if;

  select id, plan_tier, plan_status, plan_expires_at, max_members
  into v_group
  from public.family_groups
  where upper(invite_code) = v_clean_code
    and space_kind = 'group'
  limit 1
  for update;

  if v_group.id is null then
    raise exception 'Código de convite inválido ou grupo não encontrado.';
  end if;

  if exists (
    select 1
    from public.family_members fm
    where fm.group_id = v_group.id
      and fm.user_id = v_user_id
  ) then
    return v_group.id;
  end if;

  if v_group.plan_status in ('active', 'canceled')
     and (v_group.plan_expires_at is null or v_group.plan_expires_at > now()) then
    v_limit := greatest(coalesce(v_group.max_members, 2), 2);
  else
    v_limit := 2;
  end if;

  select count(*)
  into v_member_count
  from public.family_members fm
  where fm.group_id = v_group.id;

  if v_member_count >= v_limit and not public.is_super_admin() then
    raise exception 'Este grupo atingiu o limite de % pessoas do pacote atual. O administrador pode assinar um pacote maior (2, 5, 15 ou 50 pessoas).', v_limit;
  end if;

  insert into public.family_members (group_id, user_id, role, can_view_group_balance)
  values (v_group.id, v_user_id, 'member', true)
  on conflict (group_id, user_id) do nothing;

  return v_group.id;
end;
$$;

create or replace function public.regenerate_invite_code(p_group_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new_code text;
begin
  if not public.is_group_admin(p_group_id) then
    raise exception 'Apenas o administrador do grupo pode gerar um novo código.';
  end if;

  v_new_code := public.generate_invite_code();

  update public.family_groups
  set invite_code = v_new_code
  where id = p_group_id;

  return v_new_code;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.family_groups enable row level security;
alter table public.family_members enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.goals enable row level security;
alter table public.goal_contributions enable row level security;
alter table public.audit_logs enable row level security;
alter table public.bank_statements enable row level security;
alter table public.bank_accounts enable row level security;
alter table public.scheduled_items enable row level security;
alter table public.asaas_payments enable row level security;

-- 5.1. Policies: profiles
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
  for select to authenticated
  using (
    (select auth.uid()) = id
    or public.shares_group_with(id)
    or public.is_super_admin()
  );

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id or public.is_super_admin())
  with check ((select auth.uid()) = id or public.is_super_admin());

create or replace view public.group_member_directory
with (security_barrier = true) as
  select
    p.id,
    p.full_name,
    p.avatar_url,
    p.created_at
  from public.profiles p
  where (select auth.uid()) = p.id
     or public.shares_group_with(p.id)
     or public.is_super_admin();

revoke all on public.group_member_directory from public, anon;
grant select on public.group_member_directory to authenticated;

-- 5.2. Policies: family_groups
drop policy if exists "family_groups_select" on public.family_groups;
create policy "family_groups_select" on public.family_groups
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or public.is_super_admin()
    or (space_kind = 'group' and public.is_group_member(id))
  );

drop policy if exists "family_groups_insert" on public.family_groups;
create policy "family_groups_insert" on public.family_groups
  for insert to authenticated
  with check ((select auth.uid()) = owner_id or public.is_super_admin());

drop policy if exists "family_groups_update_admin" on public.family_groups;
create policy "family_groups_update_admin" on public.family_groups
  for update to authenticated
  using (public.is_group_admin(id) or public.is_super_admin())
  with check (public.is_group_admin(id) or public.is_super_admin());

drop policy if exists "family_groups_delete_admin" on public.family_groups;
create policy "family_groups_delete_admin" on public.family_groups
  for delete to authenticated
  using (public.is_group_admin(id) or public.is_super_admin());

-- 5.3. Policies: family_members
drop policy if exists "family_members_select" on public.family_members;
create policy "family_members_select" on public.family_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_group_member(group_id)
    or public.is_super_admin()
  );

drop policy if exists "family_members_insert_admin" on public.family_members;
create policy "family_members_insert_admin" on public.family_members
  for insert to authenticated
  with check (
    exists (
      select 1
      from public.family_groups fg
      where fg.id = group_id
        and fg.space_kind = 'group'
    )
    and (public.is_group_admin(group_id) or public.is_super_admin())
  );

drop policy if exists "family_members_update_admin" on public.family_members;
create policy "family_members_update_admin" on public.family_members
  for update to authenticated
  using (public.is_group_admin(group_id) or public.is_super_admin())
  with check (public.is_group_admin(group_id) or public.is_super_admin());

drop policy if exists "family_members_delete" on public.family_members;
create policy "family_members_delete" on public.family_members
  for delete to authenticated
  using (
    public.is_super_admin()
    or (
      not public.is_group_owner(group_id, user_id)
      and (
        public.is_group_admin(group_id)
        or user_id = (select auth.uid())
      )
    )
  );

-- 5.4. Policies: categories
drop policy if exists "categories_select" on public.categories;
create policy "categories_select" on public.categories
  for select to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id is null)
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and public.is_group_member(group_id))
  );

drop policy if exists "categories_insert" on public.categories;
create policy "categories_insert" on public.categories
  for insert to authenticated
  with check (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and public.is_group_admin(group_id))
  );

drop policy if exists "categories_update" on public.categories;
create policy "categories_update" on public.categories
  for update to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and public.is_group_admin(group_id))
  )
  with check (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and public.is_group_admin(group_id))
  );

drop policy if exists "categories_delete" on public.categories;
create policy "categories_delete" on public.categories
  for delete to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and public.is_group_admin(group_id))
  );

-- 5.5. Policies: transactions
drop policy if exists "transactions_select" on public.transactions;
create policy "transactions_select" on public.transactions
  for select to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.can_view_group_transactions(group_id))
    )
  );

drop policy if exists "transactions_insert" on public.transactions;
create policy "transactions_insert" on public.transactions
  for insert to authenticated
  with check (
    public.is_super_admin()
    or (
      user_id = (select auth.uid())
      and (
        group_id is null
        or public.is_group_member(group_id)
      )
    )
  );

drop policy if exists "transactions_update" on public.transactions;
create policy "transactions_update" on public.transactions
  for update to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.is_group_admin(group_id))
    )
  )
  with check (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.is_group_admin(group_id))
    )
  );

drop policy if exists "transactions_delete" on public.transactions;
create policy "transactions_delete" on public.transactions
  for delete to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.is_group_admin(group_id))
    )
  );

-- 5.6. Policies: goals
drop policy if exists "goals_select" on public.goals;
create policy "goals_select" on public.goals
  for select to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and public.is_group_member(group_id))
  );

drop policy if exists "goals_insert" on public.goals;
create policy "goals_insert" on public.goals
  for insert to authenticated
  with check (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and user_id = (select auth.uid()) and public.is_group_admin(group_id))
  );

drop policy if exists "goals_update" on public.goals;
create policy "goals_update" on public.goals
  for update to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and public.is_group_admin(group_id))
  )
  with check (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and public.is_group_admin(group_id))
  );

drop policy if exists "goals_delete" on public.goals;
create policy "goals_delete" on public.goals
  for delete to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and public.is_group_admin(group_id))
  );

-- 5.7. Policies: goal_contributions
drop policy if exists "goal_contributions_select" on public.goal_contributions;
create policy "goal_contributions_select" on public.goal_contributions
  for select to authenticated
  using (
    public.is_super_admin()
    or exists (
      select 1
      from public.goals g
      where g.id = goal_id
        and (
          (g.group_id is null and g.user_id = (select auth.uid()))
          or (g.group_id is not null and public.is_group_member(g.group_id))
        )
    )
  );

drop policy if exists "goal_contributions_insert" on public.goal_contributions;
create policy "goal_contributions_insert" on public.goal_contributions
  for insert to authenticated
  with check (
    public.is_super_admin()
    or (
      user_id = (select auth.uid())
      and exists (
        select 1
        from public.goals g
        where g.id = goal_id
          and (
            (g.group_id is null and g.user_id = (select auth.uid()))
            or (g.group_id is not null and public.is_group_member(g.group_id))
          )
      )
    )
  );

drop policy if exists "goal_contributions_delete" on public.goal_contributions;
create policy "goal_contributions_delete" on public.goal_contributions
  for delete to authenticated
  using (
    public.is_super_admin()
    or exists (
      select 1
      from public.goals g
      where g.id = goal_id
        and (
          (g.group_id is null and g.user_id = (select auth.uid()))
          or (
            g.group_id is not null
            and public.is_group_member(g.group_id)
            and (goal_contributions.user_id = (select auth.uid()) or public.is_group_admin(g.group_id))
          )
        )
    )
  );

-- 5.8. Policies: audit_logs (Imutável: apenas SELECT e INSERT)
drop policy if exists "audit_logs_select" on public.audit_logs;
create policy "audit_logs_select" on public.audit_logs
  for select to authenticated
  using (
    public.is_super_admin()
    or user_id = (select auth.uid())
    or (group_id is not null and public.is_group_admin(group_id))
  );

drop policy if exists "audit_logs_insert" on public.audit_logs;
create policy "audit_logs_insert" on public.audit_logs
  for insert to authenticated
  with check (
    (select auth.uid()) is not null
    and (
      public.is_super_admin()
      or (
        user_id = (select auth.uid())
        and (group_id is null or public.is_group_member(group_id))
      )
    )
  );

-- 5.8b. Policies: bank_statements
drop policy if exists "bank_statements_select" on public.bank_statements;
create policy "bank_statements_select" on public.bank_statements
  for select to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.can_view_group_transactions(group_id))
    )
  );

drop policy if exists "bank_statements_insert" on public.bank_statements;
create policy "bank_statements_insert" on public.bank_statements
  for insert to authenticated
  with check (
    public.is_super_admin()
    or (
      user_id = (select auth.uid())
      and (
        group_id is null
        or public.is_group_member(group_id)
      )
    )
  );

drop policy if exists "bank_statements_update" on public.bank_statements;
create policy "bank_statements_update" on public.bank_statements
  for update to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.is_group_admin(group_id))
    )
  )
  with check (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.is_group_admin(group_id))
    )
  );

drop policy if exists "bank_statements_delete" on public.bank_statements;
create policy "bank_statements_delete" on public.bank_statements
  for delete to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.is_group_admin(group_id))
    )
  );

-- 5.8c. Policies: bank_accounts
drop policy if exists "bank_accounts_select" on public.bank_accounts;
create policy "bank_accounts_select" on public.bank_accounts
  for select to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.can_view_group_transactions(group_id))
    )
  );

drop policy if exists "bank_accounts_insert" on public.bank_accounts;
create policy "bank_accounts_insert" on public.bank_accounts
  for insert to authenticated
  with check (
    public.is_super_admin()
    or (
      user_id = (select auth.uid())
      and (
        group_id is null
        or public.is_group_member(group_id)
      )
    )
  );

drop policy if exists "bank_accounts_update" on public.bank_accounts;
create policy "bank_accounts_update" on public.bank_accounts
  for update to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.is_group_admin(group_id))
    )
  )
  with check (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.is_group_admin(group_id))
    )
  );

drop policy if exists "bank_accounts_delete" on public.bank_accounts;
create policy "bank_accounts_delete" on public.bank_accounts
  for delete to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.is_group_admin(group_id))
    )
  );

-- 5.8d. Policies: scheduled_items
drop policy if exists "scheduled_items_select" on public.scheduled_items;
create policy "scheduled_items_select" on public.scheduled_items
  for select to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.can_view_group_transactions(group_id))
    )
  );

drop policy if exists "scheduled_items_insert" on public.scheduled_items;
create policy "scheduled_items_insert" on public.scheduled_items
  for insert to authenticated
  with check (
    public.is_super_admin()
    or (
      user_id = (select auth.uid())
      and (
        group_id is null
        or public.is_group_member(group_id)
      )
    )
  );

drop policy if exists "scheduled_items_update" on public.scheduled_items;
create policy "scheduled_items_update" on public.scheduled_items
  for update to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.is_group_admin(group_id))
    )
  )
  with check (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.is_group_admin(group_id))
    )
  );

drop policy if exists "scheduled_items_delete" on public.scheduled_items;
create policy "scheduled_items_delete" on public.scheduled_items
  for delete to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = (select auth.uid()) or public.is_group_admin(group_id))
    )
  );

-- 5.8e. Policies: asaas_payments (leitura própria ou Super Admin; escrita via service_role)
drop policy if exists "asaas_payments_select" on public.asaas_payments;
create policy "asaas_payments_select" on public.asaas_payments
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_super_admin()
  );

alter table public.wa_settings enable row level security;
alter table public.wa_contacts enable row level security;
alter table public.wa_campaigns enable row level security;
alter table public.wa_dispatches enable row level security;

drop policy if exists "wa_settings_super_admin" on public.wa_settings;
create policy "wa_settings_super_admin" on public.wa_settings
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "wa_contacts_super_admin" on public.wa_contacts;
create policy "wa_contacts_super_admin" on public.wa_contacts
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "wa_campaigns_super_admin" on public.wa_campaigns;
create policy "wa_campaigns_super_admin" on public.wa_campaigns
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "wa_dispatches_super_admin" on public.wa_dispatches;
create policy "wa_dispatches_super_admin" on public.wa_dispatches
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

-- 5.9. Privilégios mínimos de execução nas funções
revoke execute on function public.generate_invite_code() from public, anon;
revoke execute on function public.try_parse_uuid(text) from public, anon;
revoke execute on function public.is_super_admin() from public, anon;
revoke execute on function public.is_group_member(uuid) from public, anon;
revoke execute on function public.is_group_owner(uuid, uuid) from public, anon;
revoke execute on function public.is_group_admin(uuid) from public, anon;
revoke execute on function public.can_view_group_transactions(uuid) from public, anon;
revoke execute on function public.shares_group_with(uuid) from public, anon;
revoke execute on function public.join_group_by_invite_code(text) from public, anon;
revoke execute on function public.regenerate_invite_code(uuid) from public, anon;

grant execute on function public.generate_invite_code() to authenticated, service_role;
grant execute on function public.try_parse_uuid(text) to authenticated, service_role;
grant execute on function public.is_super_admin() to authenticated, service_role;
grant execute on function public.is_group_member(uuid) to authenticated, service_role;
grant execute on function public.is_group_owner(uuid, uuid) to authenticated, service_role;
grant execute on function public.is_group_admin(uuid) to authenticated, service_role;
grant execute on function public.can_view_group_transactions(uuid) to authenticated, service_role;
grant execute on function public.shares_group_with(uuid) to authenticated, service_role;
grant execute on function public.join_group_by_invite_code(text) to authenticated, service_role;
grant execute on function public.regenerate_invite_code(uuid) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. SEED DE CATEGORIAS PADRÃO GLOBAIS (group_id IS NULL AND user_id IS NULL)
-- ----------------------------------------------------------------------------

insert into public.categories (id, group_id, user_id, name, type, icon) values
  -- Despesas
  ('00000000-0000-4000-a000-000000000001', null, null, 'Alimentação', 'expense', 'utensils'),
  ('00000000-0000-4000-a000-000000000002', null, null, 'Supermercado', 'expense', 'shopping-cart'),
  ('00000000-0000-4000-a000-000000000003', null, null, 'Moradia', 'expense', 'home'),
  ('00000000-0000-4000-a000-000000000004', null, null, 'Transporte', 'expense', 'car'),
  ('00000000-0000-4000-a000-000000000005', null, null, 'Saúde', 'expense', 'heart-pulse'),
  ('00000000-0000-4000-a000-000000000006', null, null, 'Educação', 'expense', 'graduation-cap'),
  ('00000000-0000-4000-a000-000000000007', null, null, 'Lazer', 'expense', 'gamepad-2'),
  ('00000000-0000-4000-a000-000000000008', null, null, 'Contas Fixas', 'expense', 'zap'),
  ('00000000-0000-4000-a000-000000000009', null, null, 'Vestuário', 'expense', 'shirt'),
  ('00000000-0000-4000-a000-000000000010', null, null, 'Outros', 'expense', 'tag'),
  -- Receitas
  ('00000000-0000-4000-a000-000000000101', null, null, 'Salário', 'income', 'briefcase'),
  ('00000000-0000-4000-a000-000000000102', null, null, 'Freelance', 'income', 'laptop'),
  ('00000000-0000-4000-a000-000000000103', null, null, 'Investimentos', 'income', 'trending-up'),
  ('00000000-0000-4000-a000-000000000104', null, null, 'Presente / Bônus', 'income', 'gift'),
  ('00000000-0000-4000-a000-000000000105', null, null, 'Outras Receitas', 'income', 'plus-circle')
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 7. STORAGE DE COMPROVANTES (BUCKET PRIVADO + RLS MULTI-USUÁRIO / GRUPO)
-- ----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'receipts',
  'receipts',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "receipts_select" on storage.objects;
create policy "receipts_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'receipts'
    and (
      public.is_super_admin()
      or (
        (storage.foldername(name))[1] = 'personal'
        and (storage.foldername(name))[2] = (select auth.uid())::text
      )
      or (
        (storage.foldername(name))[1] = 'group'
        and public.try_parse_uuid((storage.foldername(name))[2]) is not null
        and public.is_group_member(public.try_parse_uuid((storage.foldername(name))[2]))
        and (
          (storage.foldername(name))[3] = (select auth.uid())::text
          or public.can_view_group_transactions(public.try_parse_uuid((storage.foldername(name))[2]))
        )
      )
    )
  );

drop policy if exists "receipts_insert" on storage.objects;
create policy "receipts_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'receipts'
    and (
      public.is_super_admin()
      or (
        (storage.foldername(name))[1] = 'personal'
        and (storage.foldername(name))[2] = (select auth.uid())::text
      )
      or (
        (storage.foldername(name))[1] = 'group'
        and public.try_parse_uuid((storage.foldername(name))[2]) is not null
        and (storage.foldername(name))[3] = (select auth.uid())::text
        and public.is_group_member(public.try_parse_uuid((storage.foldername(name))[2]))
      )
    )
  );

drop policy if exists "receipts_update" on storage.objects;
create policy "receipts_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'receipts'
    and (
      public.is_super_admin()
      or (
        (storage.foldername(name))[1] = 'personal'
        and (storage.foldername(name))[2] = (select auth.uid())::text
      )
      or (
        (storage.foldername(name))[1] = 'group'
        and public.try_parse_uuid((storage.foldername(name))[2]) is not null
        and public.is_group_member(public.try_parse_uuid((storage.foldername(name))[2]))
        and (
          (storage.foldername(name))[3] = (select auth.uid())::text
          or public.is_group_admin(public.try_parse_uuid((storage.foldername(name))[2]))
        )
      )
    )
  )
  with check (
    bucket_id = 'receipts'
    and (
      public.is_super_admin()
      or (
        (storage.foldername(name))[1] = 'personal'
        and (storage.foldername(name))[2] = (select auth.uid())::text
      )
      or (
        (storage.foldername(name))[1] = 'group'
        and public.try_parse_uuid((storage.foldername(name))[2]) is not null
        and public.is_group_member(public.try_parse_uuid((storage.foldername(name))[2]))
        and (
          (storage.foldername(name))[3] = (select auth.uid())::text
          or public.is_group_admin(public.try_parse_uuid((storage.foldername(name))[2]))
        )
      )
    )
  );

drop policy if exists "receipts_delete" on storage.objects;
create policy "receipts_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'receipts'
    and (
      public.is_super_admin()
      or (
        (storage.foldername(name))[1] = 'personal'
        and (storage.foldername(name))[2] = (select auth.uid())::text
      )
      or (
        (storage.foldername(name))[1] = 'group'
        and public.try_parse_uuid((storage.foldername(name))[2]) is not null
        and public.is_group_member(public.try_parse_uuid((storage.foldername(name))[2]))
        and (
          (storage.foldername(name))[3] = (select auth.uid())::text
          or public.is_group_admin(public.try_parse_uuid((storage.foldername(name))[2]))
        )
      )
    )
  );


-- =============================================================================
-- Simulador e Guia de Investimentos (Versão Grátis, Pessoal e Grupo)
-- =============================================================================
create table if not exists public.investment_simulations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  group_id uuid null references public.family_groups(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 120),
  product_id text not null check (
    product_id in (
      'poupanca',
      'cdb',
      'tesouro_selic',
      'lci_lca',
      'tesouro_ipca',
      'tesouro_prefixado'
    )
  ),
  initial_amount numeric(14, 2) not null default 0 check (initial_amount >= 0),
  monthly_contribution numeric(14, 2) not null default 0 check (monthly_contribution >= 0),
  term_value integer not null check (term_value > 0 and term_value <= 36500),
  term_unit text not null check (term_unit in ('days', 'months', 'years')),
  custom_rate numeric(8, 4) null,
  selic_rate numeric(8, 4) not null default 13.75,
  cdi_rate numeric(8, 4) not null default 13.65,
  ipca_rate numeric(8, 4) not null default 4.63,
  tr_rate numeric(8, 4) not null default 0.10,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_investment_simulations_personal
  on public.investment_simulations (user_id, created_at desc)
  where group_id is null;

create index if not exists idx_investment_simulations_group
  on public.investment_simulations (group_id, created_at desc)
  where group_id is not null;

alter table public.investment_simulations enable row level security;

grant select, insert, update, delete on public.investment_simulations to authenticated;

drop policy if exists "investment_simulations_select" on public.investment_simulations;
create policy "investment_simulations_select"
  on public.investment_simulations
  for select
  to authenticated
  using (
    (group_id is null and (select auth.uid()) = user_id)
    or (group_id is not null and public.is_group_member(group_id))
    or public.is_super_admin()
  );

drop policy if exists "investment_simulations_insert" on public.investment_simulations;
create policy "investment_simulations_insert"
  on public.investment_simulations
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and (group_id is null or public.is_group_member(group_id))
  );

drop policy if exists "investment_simulations_update" on public.investment_simulations;
create policy "investment_simulations_update"
  on public.investment_simulations
  for update
  to authenticated
  using (
    (
      (select auth.uid()) = user_id
      and (group_id is null or public.is_group_member(group_id))
    )
    or public.is_super_admin()
  )
  with check (
    (
      (select auth.uid()) = user_id
      and (group_id is null or public.is_group_member(group_id))
    )
    or public.is_super_admin()
  );

drop policy if exists "investment_simulations_delete" on public.investment_simulations;
create policy "investment_simulations_delete"
  on public.investment_simulations
  for delete
  to authenticated
  using (
    (select auth.uid()) = user_id
    or (group_id is not null and public.is_group_admin(group_id))
    or public.is_super_admin()
  );
