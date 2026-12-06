-- ============================================================================
-- FamiCash — Telefone Obrigatório + Rateio Inteligente + Pix + Passe de Evento
-- Idempotente: pode ser executado com segurança no SQL Editor do Supabase.
-- ============================================================================

-- 1. Perfis: telefone obrigatório no cadastro + Chave Pix opcional para receber rateios
alter table public.profiles
  add column if not exists phone text;

alter table public.profiles
  add column if not exists pix_key_type text
  check (pix_key_type in ('cpf', 'cnpj', 'email', 'phone', 'random'));

alter table public.profiles
  add column if not exists pix_key text;

alter table public.profiles
  add column if not exists pix_city text;

create index if not exists idx_profiles_phone
  on public.profiles(phone)
  where phone is not null and phone <> '';

-- 2. Atualizar handle_new_user() para persistir também o telefone informado no cadastro
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  derived_name text;
  derived_phone text;
  accepted_terms text;
  accepted_ts timestamptz;
begin
  derived_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(new.email, 'Usuário'), '@', 1)
  );
  derived_phone := nullif(regexp_replace(coalesce(new.raw_user_meta_data ->> 'phone', ''), '\D+', '', 'g'), '');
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
    phone,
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
    derived_phone,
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
        phone = coalesce(nullif(public.profiles.phone, ''), excluded.phone),
        privacy_accepted_at = coalesce(public.profiles.privacy_accepted_at, excluded.privacy_accepted_at),
        terms_version = coalesce(public.profiles.terms_version, excluded.terms_version);

  return new;
end;
$$;

-- 3. Atualizar view minimizada de integrantes para incluir Pix e telefone entre co-membros do mesmo grupo
create or replace view public.group_member_directory
with (security_barrier = true) as
  select
    p.id,
    p.full_name,
    p.avatar_url,
    p.created_at,
    p.phone,
    p.pix_key_type,
    p.pix_key,
    p.pix_city
  from public.profiles p
  where (select auth.uid()) = p.id
     or public.shares_group_with(p.id)
     or public.is_super_admin();

revoke all on public.group_member_directory from public, anon;
grant select on public.group_member_directory to authenticated;

-- 4. Grupos: Modo Contínuo vs Evento/Rateio + Data do Evento + Token Público + Passes Avulsos (event_15, event_50)
alter table public.family_groups
  add column if not exists group_mode text not null default 'continuous'
  check (group_mode in ('continuous', 'event'));

alter table public.family_groups
  add column if not exists event_date date;

alter table public.family_groups
  add column if not exists public_split_token text;

create unique index if not exists idx_family_groups_public_split_token
  on public.family_groups(public_split_token)
  where public_split_token is not null;

do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'family_groups'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%plan_tier%'
  loop
    execute format('alter table public.family_groups drop constraint if exists %I', v_con.conname);
  end loop;
end $$;

alter table public.family_groups
  add constraint family_groups_plan_tier_check
  check (plan_tier in ('free', 'group_2', 'group_5', 'group_15', 'group_50', 'event_15', 'event_50'));

create or replace function public.rotate_public_split_token(p_group_id uuid)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_token text;
begin
  if not (public.is_group_admin(p_group_id) or public.is_super_admin()) then
    raise exception 'Apenas o administrador do grupo pode gerar ou renovar o link público de rateio.';
  end if;

  v_token := encode(extensions.gen_random_bytes(16), 'hex');

  update public.family_groups
  set public_split_token = v_token
  where id = p_group_id
    and space_kind = 'group';

  return v_token;
end;
$$;

revoke all on function public.rotate_public_split_token(uuid) from public;
grant execute on function public.rotate_public_split_token(uuid) to authenticated;

-- 5. Transações: pagador no grupo, modo de rateio, marcador de acerto Pix e origem (app/IA/WhatsApp)
alter table public.transactions
  add column if not exists paid_by_user_id uuid references public.profiles(id) on delete set null;

alter table public.transactions
  add column if not exists split_mode text not null default 'none'
  check (split_mode in ('none', 'equal', 'exact', 'percent', 'shares'));

alter table public.transactions
  add column if not exists is_settlement boolean not null default false;

alter table public.transactions
  add column if not exists source text not null default 'app'
  check (source in ('app', 'receipt_ai', 'statement', 'whatsapp_text', 'whatsapp_audio', 'whatsapp_photo'));

alter table public.transactions
  add column if not exists source_transcript text;

create index if not exists idx_transactions_group_split
  on public.transactions(group_id, split_mode)
  where group_id is not null;

-- 6. Tabela de rateios por transação
create table if not exists public.transaction_splits (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  group_id uuid not null references public.family_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  share_amount numeric(12,2) not null check (share_amount >= 0),
  share_weight numeric(10,4),
  share_percent numeric(6,2),
  created_at timestamptz not null default now(),
  unique (transaction_id, user_id)
);

create index if not exists idx_transaction_splits_tx on public.transaction_splits(transaction_id);
create index if not exists idx_transaction_splits_group on public.transaction_splits(group_id);
create index if not exists idx_transaction_splits_user on public.transaction_splits(user_id);

alter table public.transaction_splits enable row level security;
grant select, insert, update, delete on public.transaction_splits to authenticated;

drop policy if exists "transaction_splits_select" on public.transaction_splits;
create policy "transaction_splits_select"
  on public.transaction_splits
  for select
  to authenticated
  using (public.is_group_member(group_id) or public.is_super_admin());

drop policy if exists "transaction_splits_insert" on public.transaction_splits;
create policy "transaction_splits_insert"
  on public.transaction_splits
  for insert
  to authenticated
  with check (
    (public.is_group_member(group_id) and exists (
      select 1 from public.transactions t
      where t.id = transaction_id and t.group_id = transaction_splits.group_id
    ))
    or public.is_super_admin()
  );

drop policy if exists "transaction_splits_update" on public.transaction_splits;
create policy "transaction_splits_update"
  on public.transaction_splits
  for update
  to authenticated
  using (public.is_group_member(group_id) or public.is_super_admin())
  with check (public.is_group_member(group_id) or public.is_super_admin());

drop policy if exists "transaction_splits_delete" on public.transaction_splits;
create policy "transaction_splits_delete"
  on public.transaction_splits
  for delete
  to authenticated
  using (public.is_group_member(group_id) or public.is_super_admin());

-- 7. Tabela de acertos Pix entre integrantes do grupo
create table if not exists public.group_settlements (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.family_groups(id) on delete cascade,
  from_user_id uuid not null references public.profiles(id) on delete cascade,
  to_user_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  status text not null default 'paid' check (status in ('pending', 'paid')),
  pix_payload text,
  notes text not null default '',
  paid_at timestamptz,
  confirmed_by_user_id uuid references public.profiles(id) on delete set null,
  mirrored_tx_id uuid references public.transactions(id) on delete set null,
  created_at timestamptz not null default now(),
  check (from_user_id <> to_user_id)
);

create index if not exists idx_group_settlements_group on public.group_settlements(group_id, created_at desc);
create index if not exists idx_group_settlements_from on public.group_settlements(from_user_id);
create index if not exists idx_group_settlements_to on public.group_settlements(to_user_id);

alter table public.group_settlements enable row level security;
grant select, insert, update, delete on public.group_settlements to authenticated;

drop policy if exists "group_settlements_select" on public.group_settlements;
create policy "group_settlements_select"
  on public.group_settlements
  for select
  to authenticated
  using (public.is_group_member(group_id) or public.is_super_admin());

drop policy if exists "group_settlements_insert" on public.group_settlements;
create policy "group_settlements_insert"
  on public.group_settlements
  for insert
  to authenticated
  with check (
    public.is_group_member(group_id)
    or public.is_super_admin()
  );

drop policy if exists "group_settlements_update" on public.group_settlements;
create policy "group_settlements_update"
  on public.group_settlements
  for update
  to authenticated
  using (
    (select auth.uid()) in (from_user_id, to_user_id)
    or public.is_group_admin(group_id)
    or public.is_super_admin()
  )
  with check (
    (select auth.uid()) in (from_user_id, to_user_id)
    or public.is_group_admin(group_id)
    or public.is_super_admin()
  );

drop policy if exists "group_settlements_delete" on public.group_settlements;
create policy "group_settlements_delete"
  on public.group_settlements
  for delete
  to authenticated
  using (
    (select auth.uid()) in (from_user_id, to_user_id, confirmed_by_user_id)
    or public.is_group_admin(group_id)
    or public.is_super_admin()
  );
