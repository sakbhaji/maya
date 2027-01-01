-- ============================================================
-- GURUJI TRAVEL — PHASE 3 MIGRATION
-- Multi-User Team Accounts, Role Permissions & Activity Logs
-- Safe & idempotent: run inside your Supabase SQL Editor.
-- ============================================================

create extension if not exists "pgcrypto";

create table if not exists public.team_users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text unique not null,
  role text not null default 'sales_agent' check (role in ('owner', 'sales_agent', 'visa_specialist', 'marketing')),
  password_hash text not null,
  status text not null default 'active' check (status in ('active', 'paused', 'disabled')),
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_team_users_email on public.team_users(lower(email));
create index if not exists idx_team_users_role on public.team_users(role, status);

create table if not exists public.team_activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_name text not null,
  actor_email text,
  actor_role text not null default 'owner',
  action text not null,
  entity_type text,
  entity_id text,
  summary text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_team_activity_created_at on public.team_activity_logs(created_at desc);

create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_team_users_updated_at on public.team_users;
create trigger trg_team_users_updated_at before update on public.team_users
for each row execute function public.set_updated_at();

alter table public.team_users enable row level security;
drop policy if exists "Service role full access team_users" on public.team_users;
create policy "Service role full access team_users"
  on public.team_users for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

alter table public.team_activity_logs enable row level security;
drop policy if exists "Service role full access team_activity_logs" on public.team_activity_logs;
create policy "Service role full access team_activity_logs"
  on public.team_activity_logs for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

grant all on table public.team_users, public.team_activity_logs to service_role;

notify pgrst, 'reload schema';
