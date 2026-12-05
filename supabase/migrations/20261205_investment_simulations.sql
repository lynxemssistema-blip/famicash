-- =============================================================================
-- FamiCash: Página Exclusiva de Simulador e Guia de Investimentos
-- Suporta múltiplas simulações salvas por usuário (privadas) ou por grupo
-- (visíveis para todo o grupo). 100% liberado na Versão Grátis.
-- Execute este arquivo no SQL Editor do Supabase.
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
