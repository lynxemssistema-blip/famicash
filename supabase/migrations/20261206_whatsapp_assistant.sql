-- ============================================================================
-- FamiCash — Assistente Financeiro no WhatsApp (Áudio / Texto / Foto + Alertas)
-- + Deduplicação estrita e silêncio absoluto para números não vinculados.
-- Idempotente: pode ser executado com segurança no SQL Editor do Supabase.
-- ============================================================================

-- 1. Instância e número opcionais dedicados ao Assistente em wa_settings
alter table public.wa_settings
  add column if not exists assistant_instance text;

alter table public.wa_settings
  add column if not exists assistant_phone text;

-- 2. Vínculo verificado do usuário ao Assistente no WhatsApp
create table if not exists public.whatsapp_links (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  phone_e164 text not null,
  verification_code_hash text,
  verification_expires_at timestamptz,
  verified_at timestamptz,
  enabled boolean not null default true,
  default_space_type text not null default 'personal' check (default_space_type in ('personal', 'group')),
  default_group_id uuid references public.family_groups(id) on delete set null,
  alert_due_bills boolean not null default true,
  alert_thermometer boolean not null default true,
  alert_group_splits boolean not null default true,
  alert_weekly_summary boolean not null default false,
  consent_accepted_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create unique index if not exists idx_whatsapp_links_verified_phone
  on public.whatsapp_links(phone_e164)
  where verified_at is not null;

create index if not exists idx_whatsapp_links_default_group
  on public.whatsapp_links(default_group_id)
  where default_group_id is not null;

alter table public.whatsapp_links enable row level security;
grant select, insert, update, delete on public.whatsapp_links to authenticated;

drop policy if exists "whatsapp_links_select" on public.whatsapp_links;
create policy "whatsapp_links_select"
  on public.whatsapp_links
  for select
  to authenticated
  using ((select auth.uid()) = user_id or public.is_super_admin());

drop policy if exists "whatsapp_links_insert" on public.whatsapp_links;
create policy "whatsapp_links_insert"
  on public.whatsapp_links
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id or public.is_super_admin());

drop policy if exists "whatsapp_links_update" on public.whatsapp_links;
create policy "whatsapp_links_update"
  on public.whatsapp_links
  for update
  to authenticated
  using ((select auth.uid()) = user_id or public.is_super_admin())
  with check ((select auth.uid()) = user_id or public.is_super_admin());

drop policy if exists "whatsapp_links_delete" on public.whatsapp_links;
create policy "whatsapp_links_delete"
  on public.whatsapp_links
  for delete
  to authenticated
  using ((select auth.uid()) = user_id or public.is_super_admin());

-- 3. Logs de interações do Assistente (idempotência por wa_message_id + auditoria)
create table if not exists public.whatsapp_assistant_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  phone_e164 text not null,
  wa_message_id text unique,
  direction text not null check (direction in ('inbound', 'outbound')),
  media_type text not null default 'text',
  intent text not null default 'unknown',
  transcript text,
  created_transaction_id uuid references public.transactions(id) on delete set null,
  group_id uuid references public.family_groups(id) on delete set null,
  reply_preview text,
  created_at timestamptz not null default now()
);

create index if not exists idx_wa_assistant_logs_user_created
  on public.whatsapp_assistant_logs(user_id, created_at desc);

create index if not exists idx_wa_assistant_logs_tx
  on public.whatsapp_assistant_logs(created_transaction_id)
  where created_transaction_id is not null;

alter table public.whatsapp_assistant_logs enable row level security;
grant select, delete on public.whatsapp_assistant_logs to authenticated;

drop policy if exists "wa_assistant_logs_select" on public.whatsapp_assistant_logs;
create policy "wa_assistant_logs_select"
  on public.whatsapp_assistant_logs
  for select
  to authenticated
  using ((select auth.uid()) = user_id or public.is_super_admin());

drop policy if exists "wa_assistant_logs_delete" on public.whatsapp_assistant_logs;
create policy "wa_assistant_logs_delete"
  on public.whatsapp_assistant_logs
  for delete
  to authenticated
  using ((select auth.uid()) = user_id or public.is_super_admin());

-- 4. Deduplicação de alertas proativos (1 alerta por evento/período)
create table if not exists public.whatsapp_alert_dedup (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  alert_key text not null,
  sent_at timestamptz not null default now(),
  unique (user_id, alert_key)
);

alter table public.whatsapp_alert_dedup enable row level security;
grant select on public.whatsapp_alert_dedup to authenticated;

drop policy if exists "wa_alert_dedup_select" on public.whatsapp_alert_dedup;
create policy "wa_alert_dedup_select"
  on public.whatsapp_alert_dedup
  for select
  to authenticated
  using ((select auth.uid()) = user_id or public.is_super_admin());
