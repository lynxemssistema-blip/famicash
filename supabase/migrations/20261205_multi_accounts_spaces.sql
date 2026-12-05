-- ============================================================================
-- FamiCash — Múltiplas Contas Individuais & Grupos Isolados sob o Mesmo E-mail
-- Idempotente: pode ser executado com segurança no SQL Editor do Supabase.
-- ============================================================================

-- 1. Diferenciação explícita de espaço: 'group' (grupo compartilhado) vs 'personal' (conta privada)
alter table public.family_groups
  add column if not exists space_kind text not null default 'group'
  check (space_kind in ('group', 'personal'));

create index if not exists idx_family_groups_owner_kind
  on public.family_groups(owner_id, space_kind);

-- 2. Impedir que qualquer pessoa entre em uma Conta Individual ('personal') via código de convite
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
    and space_kind = 'group'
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

-- 3. RLS reforçado: Contas Individuais ('personal') visíveis apenas para o dono; sem outros membros
drop policy if exists "family_groups_select" on public.family_groups;
create policy "family_groups_select" on public.family_groups
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or public.is_super_admin()
    or (space_kind = 'group' and public.is_group_member(id))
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
