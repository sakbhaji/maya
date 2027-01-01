-- ============================================================
-- GURUJI TRAVEL — PHASE 1 PIPELINE MIGRATION
-- Enquiry -> Quote -> Follow-Up -> Booking + Permissions Fix
-- Safe & idempotent: run inside your Supabase SQL Editor.
-- ============================================================

create extension if not exists "pgcrypto";

-- 1. Fix service_role permissions on existing MAYA / Calendar / Agent tables
-- (Resolves HTTP/PostgREST 42501 "permission denied for table ...")
do $$
begin
  if to_regclass('public.maya_memory') is not null then
    execute 'grant all on table public.maya_memory to service_role';
  end if;
  if to_regclass('public.maya_approvals') is not null then
    execute 'grant all on table public.maya_approvals to service_role';
  end if;
  if to_regclass('public.agent_scheduled_posts') is not null then
    execute 'grant all on table public.agent_scheduled_posts to service_role';
  end if;
  if to_regclass('public.agent_clients') is not null then
    execute 'grant all on table public.agent_clients, public.agent_credentials, public.agent_memory, public.agent_approvals, public.agent_scheduled_jobs, public.agent_content_drafts, public.agent_audit_logs to service_role';
  end if;
end $$;

-- Allow 'daily_owner_report' job_type in agent_scheduled_jobs if table exists
do $$
begin
  if to_regclass('public.agent_scheduled_jobs') is not null then
    alter table public.agent_scheduled_jobs drop constraint if exists agent_scheduled_jobs_job_type_check;
    alter table public.agent_scheduled_jobs add constraint agent_scheduled_jobs_job_type_check
      check (job_type in ('daily_branded_poster', 'daily_owner_report', 'lead_followup', 'analytics_digest', 'webhook_task', 'custom_agent_task'));
  end if;
end $$;

-- 2. QUOTES TABLE (Multi-option flight/visa/package quote comparison)
create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  quote_ref text unique not null,
  lead_id uuid references public.leads(id) on delete set null,
  client_name text not null,
  phone text,
  email text,
  service_type text not null default 'Flight' check (service_type in ('Flight', 'Visa', 'Hotel', 'Holiday Package')),
  origin_city text,
  destination text not null,
  travel_date date,
  return_date date,
  passengers integer not null default 1,
  currency text not null default 'CAD',
  options_json jsonb not null default '[]'::jsonb,
  selected_option_index integer,
  valid_until timestamptz,
  status text not null default 'Draft' check (status in ('Draft', 'Sent', 'Accepted', 'Expired')),
  notes text,
  sent_at timestamptz,
  sent_via text,
  wa_message_id text,
  booking_id uuid references public.bookings(id) on delete set null,
  created_by text default 'Owner Dashboard',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_quotes_lead_id on public.quotes(lead_id);
create index if not exists idx_quotes_status on public.quotes(status);
create index if not exists idx_quotes_created_at on public.quotes(created_at desc);

-- Ensure updated_at trigger works cleanly
create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_quotes_updated_at on public.quotes;
create trigger trg_quotes_updated_at before update on public.quotes
for each row execute function public.set_updated_at();

alter table public.quotes enable row level security;
drop policy if exists "Service role full access quotes" on public.quotes;
create policy "Service role full access quotes"
  on public.quotes for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

grant all on table public.quotes to service_role;

-- 3. Additive Pipeline & Attribution Columns on `leads`
alter table public.leads
  add column if not exists campaign_id text,
  add column if not exists ad_id text,
  add column if not exists assigned_to text,
  add column if not exists last_quoted_at timestamptz;

-- 4. Additive Installment, Pipeline & Attribution Columns on `bookings`
alter table public.bookings
  add column if not exists amount_paid_cad numeric(12, 2) default 0,
  add column if not exists payment_due_date date,
  add column if not exists lead_id uuid references public.leads(id) on delete set null,
  add column if not exists quote_id uuid references public.quotes(id) on delete set null,
  add column if not exists campaign_id text,
  add column if not exists ad_id text;

create index if not exists idx_bookings_lead_id on public.bookings(lead_id);
create index if not exists idx_bookings_quote_id on public.bookings(quote_id);
create index if not exists idx_bookings_payment_due_date on public.bookings(payment_due_date);

-- Notify PostgREST to reload schema cache immediately
notify pgrst, 'reload schema';
