-- ============================================================================
-- FamiCash — Hardening Oficial de Lançamento (Integridade & Isolamento)
-- Idempotente: pode ser executado com segurança no SQL Editor do Supabase.
-- ============================================================================

-- 1. Helper para identificar o proprietário (criador) do grupo familiar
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

revoke execute on function public.is_group_owner(uuid, uuid) from public, anon;
grant execute on function public.is_group_owner(uuid, uuid) to authenticated, service_role;

-- 2. Impedir transferência indevida de ownership do grupo familiar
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

-- 3. Integridade referencial entre espaços (pessoal vs grupo) em FKs opcionais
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

-- 4. Auditoria resiliente a deleções em cascata (profiles / family_groups)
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

-- 5. Políticas RLS endurecidas contra ex-membros, remoção do owner e spoofing de auditoria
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

-- 6. Categorias padrão ocultadas por usuário / por grupo (sem afetar outros usuários ou grupos)
alter table public.profiles
  add column if not exists hidden_category_ids text[] not null default '{}';

alter table public.family_groups
  add column if not exists hidden_category_ids text[] not null default '{}';
