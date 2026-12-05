-- ============================================================================
-- FamiCash — Campanhas WhatsApp Exclusivas Super Admin (Evolution API)
-- + Regra Estrita: no máximo 1 mensagem por número dentro do mesmo mês (YYYY-MM)
-- Idempotente: pode ser executado com segurança no SQL Editor do Supabase.
-- ============================================================================

-- 1. Configurações Evolution API (somente Super Admin)
create table if not exists public.wa_settings (
  id text primary key default 'default',
  api_url text not null default '',
  global_api_key text not null default '',
  default_instance text not null default 'Suporte Lynx',
  instance_token text not null default '',
  instance_aliases jsonb not null default '{"Suporte Lynx":"Lynx EMS Sistema"}'::jsonb,
  min_delay_seconds integer not null default 18 check (min_delay_seconds >= 10),
  max_delay_seconds integer not null default 138 check (max_delay_seconds >= min_delay_seconds),
  daily_limit_per_instance integer not null default 120 check (daily_limit_per_instance >= 1),
  updated_at timestamptz not null default now()
);

-- 2. Contatos sincronizados de todas as instâncias da Evolution API
create table if not exists public.wa_contacts (
  id uuid primary key default gen_random_uuid(),
  instance_name text not null,
  phone text not null,
  remote_jid text not null,
  contact_name text not null default '',
  profile_pic_url text,
  opted_out boolean not null default false,
  last_sent_at timestamptz,
  last_sent_month text,
  synced_at timestamptz not null default now(),
  unique (instance_name, phone)
);

create index if not exists idx_wa_contacts_phone on public.wa_contacts(phone);
create index if not exists idx_wa_contacts_instance on public.wa_contacts(instance_name);

-- 3. Campanhas agendadas de criativos WhatsApp
create table if not exists public.wa_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'scheduled'
    check (status in ('draft', 'scheduled', 'running', 'paused', 'completed', 'canceled')),
  send_instance text,
  creative_path text,
  creative_caption_mode text not null default 'unique_auto',
  min_delay_seconds integer not null default 18,
  max_delay_seconds integer not null default 138,
  include_optout_footer boolean not null default true,
  scheduled_at timestamptz not null default now(),
  total_targets integer not null default 0,
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Fila de disparos & Funil (Cliques -> Cadastro Grátis -> Assinatura)
create table if not exists public.wa_dispatches (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.wa_campaigns(id) on delete cascade,
  contact_id uuid references public.wa_contacts(id) on delete set null,
  instance_name text not null,
  phone text not null,
  contact_name text not null default '',
  sent_month text not null,
  tracking_code text unique not null,
  message_text text not null,
  creative_url text,
  status text not null default 'queued'
    check (status in ('queued', 'sending', 'sent', 'failed', 'skipped_monthly_limit', 'canceled')),
  scheduled_for timestamptz not null,
  sent_at timestamptz,
  error_message text,
  click_count integer not null default 0,
  first_clicked_at timestamptz,
  last_clicked_at timestamptz,
  registered_user_id uuid references public.profiles(id) on delete set null,
  registered_at timestamptz,
  created_at timestamptz not null default now()
);

-- Bloqueio absoluto em nível de banco: no máximo 1 envio ativo/realizado por telefone no mesmo mês (YYYY-MM)
create unique index if not exists idx_wa_dispatches_unique_phone_month
  on public.wa_dispatches(phone, sent_month)
  where status in ('queued', 'sending', 'sent');

create index if not exists idx_wa_dispatches_campaign_status_sched
  on public.wa_dispatches(campaign_id, status, scheduled_for asc);
create index if not exists idx_wa_dispatches_tracking
  on public.wa_dispatches(tracking_code);
create index if not exists idx_wa_dispatches_registered_user
  on public.wa_dispatches(registered_user_id)
  where registered_user_id is not null;

-- 5. RLS estrito: acesso exclusivo Super Admin
alter table public.wa_settings enable row level security;
alter table public.wa_contacts enable row level security;
alter table public.wa_campaigns enable row level security;
alter table public.wa_dispatches enable row level security;

drop policy if exists "wa_settings_super_admin" on public.wa_settings;
create policy "wa_settings_super_admin" on public.wa_settings
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "wa_contacts_super_admin" on public.wa_contacts;
create policy "wa_contacts_super_admin" on public.wa_contacts
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "wa_campaigns_super_admin" on public.wa_campaigns;
create policy "wa_campaigns_super_admin" on public.wa_campaigns
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "wa_dispatches_super_admin" on public.wa_dispatches;
create policy "wa_dispatches_super_admin" on public.wa_dispatches
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());
