-- ============================================================================
-- FamiCash — Integração Asaas v3 (Assinaturas, Clientes Grupo famicash & Receitas)
-- Idempotente: pode ser executado com segurança no SQL Editor do Supabase.
-- ============================================================================

-- 1. Colunas de assinatura/cobrança no perfil do usuário
alter table public.profiles
  add column if not exists plan_tier text not null default 'free' check (plan_tier in ('free', 'pro'));

alter table public.profiles
  add column if not exists plan_status text not null default 'active' check (plan_status in ('active', 'pending', 'past_due', 'canceled'));

alter table public.profiles
  add column if not exists plan_expires_at timestamptz;

alter table public.profiles
  add column if not exists asaas_customer_id text;

alter table public.profiles
  add column if not exists asaas_subscription_id text;

create index if not exists idx_profiles_asaas_customer
  on public.profiles(asaas_customer_id) where asaas_customer_id is not null;

-- 2. Endurecer proteção contra adulteração de plano ou privilégio pelo próprio usuário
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

-- 3. Tabela de pagamentos & assinaturas Asaas (escrita exclusiva via service_role / PHP)
create table if not exists public.asaas_payments (
  id uuid primary key default gen_random_uuid(),
  asaas_payment_id text unique not null,
  asaas_subscription_id text,
  asaas_customer_id text,
  user_id uuid references public.profiles(id) on delete set null,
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

create index if not exists idx_asaas_payments_user
  on public.asaas_payments(user_id, created_at desc);

alter table public.asaas_payments enable row level security;

drop policy if exists "asaas_payments_select" on public.asaas_payments;
create policy "asaas_payments_select" on public.asaas_payments
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_super_admin()
  );

-- 4. Índices de deduplicação para sincronização idempotente de receitas (external_id)
create unique index if not exists idx_transactions_unique_personal_ext
  on public.transactions(user_id, external_id)
  where external_id is not null and group_id is null;

create unique index if not exists idx_transactions_unique_group_ext
  on public.transactions(group_id, external_id)
  where external_id is not null and group_id is not null;

-- 5. Garantir que todo novo cadastro já entre ativado na versão Grátis
update public.profiles
set plan_tier = coalesce(nullif(plan_tier, ''), 'free'),
    plan_status = coalesce(nullif(plan_status, ''), 'active')
where plan_tier is null or plan_status is null;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  derived_name text;
begin
  derived_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(new.email, 'Usuário'), '@', 1)
  );

  insert into public.profiles (id, full_name, email, avatar_url, plan_tier, plan_status)
  values (
    new.id,
    derived_name,
    coalesce(new.email, ''),
    new.raw_user_meta_data ->> 'avatar_url',
    'free',
    'active'
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = case
          when public.profiles.full_name = '' then excluded.full_name
          else public.profiles.full_name
        end;

  return new;
end;
$$;
