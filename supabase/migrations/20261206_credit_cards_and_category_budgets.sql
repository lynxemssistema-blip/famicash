-- FamiCash: Parcelamento de Cartão de Crédito por ciclo + Orçamento por Categoria (50-30-20)

-- 1. Colunas de parcelamento em transactions
alter table public.transactions
  add column if not exists installment_group_id uuid;

alter table public.transactions
  add column if not exists installment_index integer;

alter table public.transactions
  add column if not exists installment_total integer;

alter table public.transactions
  drop constraint if exists transactions_installment_bounds_chk;

alter table public.transactions
  add constraint transactions_installment_bounds_chk
  check (
    (installment_index is null and installment_total is null)
    or (
      installment_index >= 1
      and installment_total >= installment_index
      and installment_total <= 120
    )
  );

create index if not exists idx_transactions_installment_group
  on public.transactions (installment_group_id)
  where installment_group_id is not null;

create index if not exists idx_transactions_bank_account_date
  on public.transactions (bank_account_id, transaction_date)
  where bank_account_id is not null;

-- 2. Orçamento por Categoria + Classificação 50-30-20
create table if not exists public.category_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  group_id uuid references public.family_groups(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  monthly_limit numeric(12,2) not null default 0 check (monthly_limit >= 0),
  bucket text not null default 'essential' check (bucket in ('essential', 'want', 'investment')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uidx_category_budgets_personal
  on public.category_budgets (user_id, category_id)
  where group_id is null;

create unique index if not exists uidx_category_budgets_group
  on public.category_budgets (group_id, category_id)
  where group_id is not null;

create index if not exists idx_category_budgets_user_id
  on public.category_budgets (user_id);

create index if not exists idx_category_budgets_group_id
  on public.category_budgets (group_id)
  where group_id is not null;

create index if not exists idx_category_budgets_category_id
  on public.category_budgets (category_id);

alter table public.category_budgets enable row level security;

drop policy if exists "category_budgets_select" on public.category_budgets;
create policy "category_budgets_select"
  on public.category_budgets
  for select
  to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and public.is_group_member(group_id))
  );

drop policy if exists "category_budgets_insert" on public.category_budgets;
create policy "category_budgets_insert"
  on public.category_budgets
  for insert
  to authenticated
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

drop policy if exists "category_budgets_update" on public.category_budgets;
create policy "category_budgets_update"
  on public.category_budgets
  for update
  to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and public.is_group_member(group_id))
  )
  with check (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and public.is_group_member(group_id))
  );

drop policy if exists "category_budgets_delete" on public.category_budgets;
create policy "category_budgets_delete"
  on public.category_budgets
  for delete
  to authenticated
  using (
    public.is_super_admin()
    or (group_id is null and user_id = (select auth.uid()))
    or (group_id is not null and public.is_group_member(group_id))
  );
