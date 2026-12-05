-- ============================================================================
-- FamiCash — Pacotes de Grupo Asaas (2 / 5 / 15 / 50 pessoas) + Controle Total Super Admin
-- Idempotente: pode ser executado com segurança no SQL Editor do Supabase.
-- ============================================================================

-- 1. Colunas de pacote e validade em family_groups
alter table public.family_groups
  add column if not exists plan_tier text not null default 'free'
  check (plan_tier in ('free', 'group_2', 'group_5', 'group_15', 'group_50'));

alter table public.family_groups
  add column if not exists plan_status text not null default 'active'
  check (plan_status in ('active', 'pending', 'past_due', 'canceled'));

alter table public.family_groups
  add column if not exists plan_expires_at timestamptz;

alter table public.family_groups
  add column if not exists max_members integer not null default 2
  check (max_members >= 1 and max_members <= 500);

alter table public.family_groups
  add column if not exists asaas_subscription_id text;

create index if not exists idx_family_groups_asaas_sub
  on public.family_groups(asaas_subscription_id)
  where asaas_subscription_id is not null;

-- 2. Vincular pagamentos Asaas também a pacotes de grupo
alter table public.asaas_payments
  add column if not exists group_id uuid references public.family_groups(id) on delete set null;

create index if not exists idx_asaas_payments_group
  on public.asaas_payments(group_id, created_at desc)
  where group_id is not null;

-- 3. Proteger campos de plano do grupo contra alteração direta fora do gateway/Super Admin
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

-- 4. Atualizar RPC join_group_by_invite_code para respeitar o limite de integrantes do pacote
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

  -- Já integrante do grupo: retorna imediatamente sem consumir vaga adicional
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
