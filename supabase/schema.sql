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
  created_at timestamptz not null default now()
);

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

-- 1.3. Grupos Familiares
create table if not exists public.family_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text unique not null default public.generate_invite_code(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  monthly_budget_limit numeric(10,2) not null default 0 check (monthly_budget_limit >= 0),
  created_at timestamptz not null default now()
);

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
  created_at timestamptz not null default now()
);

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

-- Índices para performance
create index if not exists idx_family_members_user_id on public.family_members(user_id);
create index if not exists idx_family_members_group_id on public.family_members(group_id);
create index if not exists idx_transactions_user_group_date on public.transactions(user_id, group_id, transaction_date desc);
create index if not exists idx_transactions_group_date on public.transactions(group_id, transaction_date desc);
create index if not exists idx_goals_user_group on public.goals(user_id, group_id);
create index if not exists idx_goal_contributions_goal_id on public.goal_contributions(goal_id);

-- ----------------------------------------------------------------------------
-- 2. FUNÇÕES AUXILIARES SECURITY DEFINER (Evitam recursão infinita em RLS)
-- ----------------------------------------------------------------------------

create or replace function public.is_group_member(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.family_members fm
    where fm.group_id = p_group_id
      and fm.user_id = auth.uid()
  );
$$;

create or replace function public.is_group_admin(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.family_members fm
    where fm.group_id = p_group_id
      and fm.user_id = auth.uid()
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
  select exists (
    select 1
    from public.family_members fm
    where fm.group_id = p_group_id
      and fm.user_id = auth.uid()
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
  select exists (
    select 1
    from public.family_members fm_me
    join public.family_members fm_other
      on fm_me.group_id = fm_other.group_id
    where fm_me.user_id = auth.uid()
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
begin
  derived_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(new.email, 'Usuário'), '@', 1)
  );

  insert into public.profiles (id, full_name, email, avatar_url)
  values (
    new.id,
    derived_name,
    coalesce(new.email, ''),
    new.raw_user_meta_data ->> 'avatar_url'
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
  v_group_id uuid;
  v_clean_code text;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Usuário não autenticado.';
  end if;

  v_clean_code := upper(trim(coalesce(p_invite_code, '')));
  if v_clean_code = '' then
    raise exception 'Informe um código de convite válido.';
  end if;

  select id into v_group_id
  from public.family_groups
  where upper(invite_code) = v_clean_code
  limit 1;

  if v_group_id is null then
    raise exception 'Código de convite inválido ou grupo não encontrado.';
  end if;

  insert into public.family_members (group_id, user_id, role, can_view_group_balance)
  values (v_group_id, v_user_id, 'member', true)
  on conflict (group_id, user_id) do nothing;

  return v_group_id;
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

-- 5.1. Policies: profiles
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
  for select using (
    auth.uid() = id
    or public.shares_group_with(id)
  );

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id)
  with check (auth.uid() = id);

-- 5.2. Policies: family_groups
drop policy if exists "family_groups_select" on public.family_groups;
create policy "family_groups_select" on public.family_groups
  for select using (
    owner_id = auth.uid()
    or public.is_group_member(id)
  );

drop policy if exists "family_groups_insert" on public.family_groups;
create policy "family_groups_insert" on public.family_groups
  for insert with check (auth.uid() = owner_id);

drop policy if exists "family_groups_update_admin" on public.family_groups;
create policy "family_groups_update_admin" on public.family_groups
  for update using (public.is_group_admin(id))
  with check (public.is_group_admin(id));

drop policy if exists "family_groups_delete_admin" on public.family_groups;
create policy "family_groups_delete_admin" on public.family_groups
  for delete using (public.is_group_admin(id));

-- 5.3. Policies: family_members
drop policy if exists "family_members_select" on public.family_members;
create policy "family_members_select" on public.family_members
  for select using (
    user_id = auth.uid()
    or public.is_group_member(group_id)
  );

drop policy if exists "family_members_insert_admin" on public.family_members;
create policy "family_members_insert_admin" on public.family_members
  for insert with check (public.is_group_admin(group_id));

drop policy if exists "family_members_update_admin" on public.family_members;
create policy "family_members_update_admin" on public.family_members
  for update using (public.is_group_admin(group_id))
  with check (public.is_group_admin(group_id));

drop policy if exists "family_members_delete" on public.family_members;
create policy "family_members_delete" on public.family_members
  for delete using (
    public.is_group_admin(group_id)
    or user_id = auth.uid()
  );

-- 5.4. Policies: categories
drop policy if exists "categories_select" on public.categories;
create policy "categories_select" on public.categories
  for select using (
    (group_id is null and user_id is null)
    or (group_id is null and user_id = auth.uid())
    or (group_id is not null and public.is_group_member(group_id))
  );

drop policy if exists "categories_insert" on public.categories;
create policy "categories_insert" on public.categories
  for insert with check (
    (group_id is null and user_id = auth.uid())
    or (group_id is not null and public.is_group_admin(group_id))
  );

drop policy if exists "categories_update" on public.categories;
create policy "categories_update" on public.categories
  for update using (
    (group_id is null and user_id = auth.uid())
    or (group_id is not null and public.is_group_admin(group_id))
  );

drop policy if exists "categories_delete" on public.categories;
create policy "categories_delete" on public.categories
  for delete using (
    (group_id is null and user_id = auth.uid())
    or (group_id is not null and public.is_group_admin(group_id))
  );

-- 5.5. Policies: transactions
drop policy if exists "transactions_select" on public.transactions;
create policy "transactions_select" on public.transactions
  for select using (
    (group_id is null and user_id = auth.uid())
    or (
      group_id is not null
      and public.is_group_member(group_id)
      and (user_id = auth.uid() or public.can_view_group_transactions(group_id))
    )
  );

drop policy if exists "transactions_insert" on public.transactions;
create policy "transactions_insert" on public.transactions
  for insert with check (
    user_id = auth.uid()
    and (
      group_id is null
      or public.is_group_member(group_id)
    )
  );

drop policy if exists "transactions_update" on public.transactions;
create policy "transactions_update" on public.transactions
  for update using (
    (group_id is null and user_id = auth.uid())
    or (group_id is not null and (user_id = auth.uid() or public.is_group_admin(group_id)))
  )
  with check (
    (group_id is null and user_id = auth.uid())
    or (group_id is not null and public.is_group_member(group_id))
  );

drop policy if exists "transactions_delete" on public.transactions;
create policy "transactions_delete" on public.transactions
  for delete using (
    (group_id is null and user_id = auth.uid())
    or (group_id is not null and (user_id = auth.uid() or public.is_group_admin(group_id)))
  );

-- 5.6. Policies: goals
drop policy if exists "goals_select" on public.goals;
create policy "goals_select" on public.goals
  for select using (
    (group_id is null and user_id = auth.uid())
    or (group_id is not null and public.is_group_member(group_id))
  );

drop policy if exists "goals_insert" on public.goals;
create policy "goals_insert" on public.goals
  for insert with check (
    (group_id is null and user_id = auth.uid())
    or (group_id is not null and user_id = auth.uid() and public.is_group_admin(group_id))
  );

drop policy if exists "goals_update" on public.goals;
create policy "goals_update" on public.goals
  for update using (
    (group_id is null and user_id = auth.uid())
    or (group_id is not null and public.is_group_admin(group_id))
  )
  with check (
    (group_id is null and user_id = auth.uid())
    or (group_id is not null and public.is_group_admin(group_id))
  );

drop policy if exists "goals_delete" on public.goals;
create policy "goals_delete" on public.goals
  for delete using (
    (group_id is null and user_id = auth.uid())
    or (group_id is not null and public.is_group_admin(group_id))
  );

-- 5.7. Policies: goal_contributions
drop policy if exists "goal_contributions_select" on public.goal_contributions;
create policy "goal_contributions_select" on public.goal_contributions
  for select using (
    exists (
      select 1
      from public.goals g
      where g.id = goal_id
        and (
          (g.group_id is null and g.user_id = auth.uid())
          or (g.group_id is not null and public.is_group_member(g.group_id))
        )
    )
  );

drop policy if exists "goal_contributions_insert" on public.goal_contributions;
create policy "goal_contributions_insert" on public.goal_contributions
  for insert with check (
    user_id = auth.uid()
    and exists (
      select 1
      from public.goals g
      where g.id = goal_id
        and (
          (g.group_id is null and g.user_id = auth.uid())
          or (g.group_id is not null and public.is_group_member(g.group_id))
        )
    )
  );

drop policy if exists "goal_contributions_delete" on public.goal_contributions;
create policy "goal_contributions_delete" on public.goal_contributions
  for delete using (
    user_id = auth.uid()
    or exists (
      select 1
      from public.goals g
      where g.id = goal_id
        and g.group_id is not null
        and public.is_group_admin(g.group_id)
    )
  );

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
