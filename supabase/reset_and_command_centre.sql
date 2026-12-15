-- ============================================================
-- GURUJI TRAVEL JARVIS — CLEAN DUMMY DATA & COMMAND CENTRE TABLES
-- Run this script in Supabase SQL Editor.
-- ============================================================

-- 1. REMOVE ALL DUMMY / SAMPLE DATA FROM EXISTING TABLES
-- (Preserves connected_apps OAuth records; uncomment connected_apps below if you want to clear those too.)
truncate table
  public.chat_messages,
  public.chat_sessions,
  public.follow_ups,
  public.whatsapp_messages,
  public.call_logs,
  public.bookings,
  public.leads
restart identity cascade;

-- Optional: uncomment to also reset connected OAuth apps
-- truncate table public.connected_apps restart identity cascade;

-- 2. CREATE REAL LOGGING TABLES FOR COMMAND CENTRE ANALYTICS
create extension if not exists "pgcrypto";

-- Meta Social Auto-Reply Logs (Facebook & Instagram comments, ad comments, DMs)
create table if not exists public.meta_reply_logs (
  id uuid primary key default gen_random_uuid(),
  event_id text not null,
  platform text not null check (platform in ('facebook', 'instagram')),
  channel text not null check (channel in ('fb_comment', 'fb_ad_comment', 'fb_dm', 'ig_comment', 'ig_ad_comment', 'ig_dm')),
  status text not null check (status in ('sent', 'pending', 'failed', 'skipped')),
  reply_id text,
  duration_ms integer default 0,
  error_message text,
  created_at timestamptz not null default now()
);

-- AI Agent Activity, Creator/Critic Reviews & Pending Client Approvals
create table if not exists public.ai_agent_tasks (
  id uuid primary key default gen_random_uuid(),
  agent_name text not null,
  agent_role text not null default 'Assistant' check (agent_role in ('Creator', 'Critic', 'AutoReply', 'Caller', 'Assistant')),
  task_title text not null,
  status text not null default 'Completed' check (status in ('Active', 'Completed', 'Failed', 'Pending Approval')),
  review_verdict text check (review_verdict in ('Approved', 'Revision Requested', 'Pending', null)),
  estimated_cost_usd numeric(10, 6) default 0,
  tokens_used integer default 0,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_meta_reply_logs_created on public.meta_reply_logs(created_at desc);
create index if not exists idx_meta_reply_logs_channel on public.meta_reply_logs(platform, channel, status);
create index if not exists idx_ai_agent_tasks_created on public.ai_agent_tasks(created_at desc);

grant usage on schema public to anon, authenticated, service_role;
grant all privileges on table
  public.meta_reply_logs,
  public.ai_agent_tasks
to anon, authenticated, service_role;

alter table public.meta_reply_logs disable row level security;
alter table public.ai_agent_tasks disable row level security;
