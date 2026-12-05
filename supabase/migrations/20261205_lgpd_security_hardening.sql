-- ============================================================================
-- FamiCash — Adequação LGPD (Lei nº 13.709/2018) & Hardening de Privacidade
-- Idempotente: pode ser executado com segurança no SQL Editor do Supabase.
-- ============================================================================

-- 1. Registro de consentimento explícito na criação da conta
alter table public.profiles
  add column if not exists privacy_accepted_at timestamptz;

alter table public.profiles
  add column if not exists terms_version text;

-- 2. Atualizar handle_new_user() para persistir timestamp e versão dos termos aceitos no cadastro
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

-- 3. View minimizada de diretório de integrantes (expõe apenas id, nome, avatar e created_at)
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
