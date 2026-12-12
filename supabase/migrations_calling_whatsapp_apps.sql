-- ============================================================
-- GURUJI TRAVEL MAYA — EXTENDED TABLES MIGRATION
-- Safe to run on your existing Supabase DB (keeps leads & bookings intact)
-- Adds: connected_apps, call_logs, whatsapp_messages, follow_ups
-- ============================================================

create extension if not exists "pgcrypto";

-- 1. CONNECTED APPS (Persists OAuth connections across restarts)
create table if not exists public.connected_apps (
  id uuid primary key default gen_random_uuid(),
  app_slug text unique not null,
  app_name text not null,
  provider text not null default 'composio',
  connection_id text,
  account_label text,
  status text not null default 'Connected' check (status in ('Connected', 'Disconnected', 'Expired')),
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. AI CALL LOGS (Plivo Inbound & Outbound MAYA Voice Calls)
create table if not exists public.call_logs (
  id uuid primary key default gen_random_uuid(),
  call_uuid text unique,
  direction text not null default 'Inbound' check (direction in ('Inbound', 'Outbound')),
  from_number text,
  to_number text,
  client_name text,
  lead_id uuid references public.leads(id) on delete set null,
  status text not null default 'Completed' check (status in ('Ringing', 'In Progress', 'Completed', 'Missed', 'Failed')),
  duration_seconds integer default 0,
  transcript jsonb default '[]'::jsonb,
  summary text,
  created_at timestamptz not null default now()
);

-- 3. WHATSAPP CLOUD API MESSAGES (MAYA Auto-Replies & Client Chats)
create table if not exists public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  wa_message_id text unique,
  phone_number text not null,
  client_name text,
  lead_id uuid references public.leads(id) on delete set null,
  direction text not null check (direction in ('Inbound', 'Outbound')),
  message_text text not null,
  replied_by_maya boolean not null default false,
  delivery_status text not null default 'Sent' check (delivery_status in ('Received', 'Sent', 'Delivered', 'Read', 'Failed')),
  created_at timestamptz not null default now()
);

-- 4. LEAD FOLLOW-UPS (WhatsApp / Call / Email Follow-up Scheduler)
create table if not exists public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads(id) on delete cascade,
  client_name text not null,
  phone text,
  channel text not null default 'WhatsApp' check (channel in ('WhatsApp', 'Call', 'Email')),
  scheduled_for timestamptz not null default (now() + interval '1 day'),
  message_draft text,
  status text not null default 'Pending' check (status in ('Pending', 'Sent', 'Completed', 'Cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Ensure required columns exist even if tables pre-existed with an older schema
alter table public.call_logs add column if not exists created_at timestamptz not null default now();
alter table public.whatsapp_messages add column if not exists phone_number text;
alter table public.whatsapp_messages add column if not exists created_at timestamptz not null default now();
alter table public.follow_ups add column if not exists lead_id uuid references public.leads(id) on delete cascade;
alter table public.follow_ups add column if not exists client_name text;
alter table public.follow_ups add column if not exists phone text;
alter table public.follow_ups add column if not exists channel text not null default 'WhatsApp';
alter table public.follow_ups add column if not exists scheduled_for timestamptz not null default (now() + interval '1 day');
alter table public.follow_ups add column if not exists message_draft text;
alter table public.follow_ups add column if not exists status text not null default 'Pending';
alter table public.follow_ups add column if not exists created_at timestamptz not null default now();
alter table public.follow_ups add column if not exists updated_at timestamptz not null default now();

-- Helpful Indexes
create index if not exists idx_call_logs_created_at on public.call_logs(created_at desc);
create index if not exists idx_whatsapp_phone on public.whatsapp_messages(phone_number, created_at desc);
create index if not exists idx_follow_ups_scheduled on public.follow_ups(status, scheduled_for asc);

-- Explicit API Grants (prevents permission denied errors)
grant usage on schema public to anon, authenticated, service_role;
grant all privileges on table
  public.connected_apps,
  public.call_logs,
  public.whatsapp_messages,
  public.follow_ups
to anon, authenticated, service_role;

alter table public.connected_apps disable row level security;
alter table public.call_logs disable row level security;
alter table public.whatsapp_messages disable row level security;
alter table public.follow_ups disable row level security;
