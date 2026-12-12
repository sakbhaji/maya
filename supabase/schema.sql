-- ============================================================
-- GURUJI TRAVEL (CANADA) - SUPABASE DATABASE SCHEMA + SEED DATA
-- Run this entire script inside your Supabase SQL Editor.
-- ============================================================

-- Enable UUID generation
create extension if not exists "pgcrypto";

-- 1. LEADS TABLE (Facebook, WhatsApp, Walk-in, Referral leads)
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  client_name text not null,
  phone text,
  email text,
  source text not null default 'WhatsApp' check (source in ('Facebook', 'WhatsApp', 'Instagram', 'Referral', 'Walk-in', 'Website')),
  service_interest text not null default 'Flight' check (service_interest in ('Flight', 'Visa', 'Hotel', 'Holiday Package')),
  route_or_destination text,
  travel_month text,
  budget_cad numeric(12, 2) default 0,
  temperature text not null default 'Warm' check (temperature in ('Hot', 'Warm', 'Cold')),
  status text not null default 'New' check (status in ('New', 'Contacted', 'Quoted', 'Converted', 'Lost')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. BOOKINGS TABLE (Flights, Visas, Hotels, Holiday Packages)
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  booking_ref text unique not null,
  client_name text not null,
  phone text,
  email text,
  service_type text not null default 'Flight' check (service_type in ('Flight', 'Visa', 'Hotel', 'Holiday Package')),
  origin_city text default 'Toronto (YYZ)',
  destination text not null,
  travel_date date,
  return_date date,
  airline_or_provider text,
  lead_source text not null default 'WhatsApp' check (lead_source in ('Facebook', 'WhatsApp', 'Instagram', 'Referral', 'Walk-in', 'Website')),
  amount_cad numeric(12, 2) not null default 0,
  profit_cad numeric(12, 2) not null default 0,
  payment_status text not null default 'Pending' check (payment_status in ('Paid', 'Partial', 'Pending', 'Refunded')),
  booking_status text not null default 'Confirmed' check (booking_status in ('Confirmed', 'In Progress', 'Pending Docs', 'Completed', 'Cancelled')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. CHAT SESSIONS TABLE (AI Chat History)
create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'New Chat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. CHAT MESSAGES TABLE
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  actions_json jsonb default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- Helpful Indexes
create index if not exists idx_bookings_created_at on public.bookings(created_at desc);
create index if not exists idx_bookings_service_type on public.bookings(service_type);
create index if not exists idx_leads_created_at on public.leads(created_at desc);
create index if not exists idx_leads_source on public.leads(source);
create index if not exists idx_chat_messages_session on public.chat_messages(session_id, created_at asc);

-- Auto-update updated_at trigger
create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_leads_updated_at on public.leads;
create trigger trg_leads_updated_at before update on public.leads
for each row execute function public.set_updated_at();

drop trigger if exists trg_bookings_updated_at on public.bookings;
create trigger trg_bookings_updated_at before update on public.bookings
for each row execute function public.set_updated_at();

drop trigger if exists trg_chat_sessions_updated_at on public.chat_sessions;
create trigger trg_chat_sessions_updated_at before update on public.chat_sessions
for each row execute function public.set_updated_at();

-- ============================================================
-- SAMPLE SEED DATA FOR GURUJI TRAVEL (CANADA -> INDIA & GLOBAL)
-- You can delete these rows anytime from Supabase or via AI Chat
-- ============================================================
insert into public.bookings (
  booking_ref, client_name, phone, email, service_type, origin_city, destination,
  travel_date, return_date, airline_or_provider, lead_source,
  amount_cad, profit_cad, payment_status, booking_status, notes, created_at
) values
  ('GT-2026-101', 'Harpreet Singh Gill', '+1 905-555-0142', 'harpreet.gill@example.ca', 'Flight', 'Toronto (YYZ)', 'New Delhi (DEL)', '2026-12-22', '2027-01-18', 'Air India Direct', 'WhatsApp', 2180.00, 240.00, 'Paid', 'Confirmed', '2 checked bags + wheelchair assistance', now() - interval '2 days'),
  ('GT-2026-102', 'Simranjeet Kaur', '+1 604-555-0198', 'simran.k@example.ca', 'Flight', 'Vancouver (YVR)', 'Amritsar (ATQ)', '2026-12-28', '2027-01-25', 'Air Canada + Vistara', 'Facebook', 2450.00, 290.00, 'Paid', 'Confirmed', 'Window seat requested', now() - interval '4 days'),
  ('GT-2026-103', 'Rajesh & Priya Sharma', '+1 416-555-0174', 'rajesh.sharma@example.ca', 'Holiday Package', 'Toronto (YYZ)', 'Dubai & Abu Dhabi (7N)', '2027-01-10', '2027-01-17', 'Emirates Holidays', 'Facebook', 5890.00, 720.00, 'Partial', 'Confirmed', '50% deposit received via Interac e-Transfer', now() - interval '6 days'),
  ('GT-2026-104', 'Gurpreet Dhillon', '+1 403-555-0133', 'g.dhillon@example.ca', 'Visa', 'Calgary (YYC)', 'Canada Super Visa (Parents)', '2027-02-01', null, 'IRCC Super Visa Filing', 'WhatsApp', 950.00, 550.00, 'Paid', 'Pending Docs', 'Waiting for medical exam receipt', now() - interval '9 days'),
  ('GT-2026-105', 'Neha Patel', '+1 647-555-0119', 'neha.patel@example.ca', 'Hotel', 'Brampton (YYZ)', 'Taj Lands End, Mumbai (5N)', '2027-01-05', '2027-01-10', 'Taj Hotels', 'Referral', 1640.00, 210.00, 'Paid', 'Confirmed', 'Sea view room with breakfast', now() - interval '14 days'),
  ('GT-2026-106', 'Amanpreet Sandhu', '+1 780-555-0165', 'aman.sandhu@example.ca', 'Flight', 'Edmonton (YEG)', 'Chandigarh (IXC)', '2026-12-19', '2027-01-12', 'KLM Royal Dutch', 'WhatsApp', 1980.00, 215.00, 'Paid', 'Confirmed', 'Vegetarian meal confirmed', now() - interval '22 days'),
  ('GT-2026-107', 'Vikramjit Malhotra', '+1 905-555-0188', 'vikram.m@example.ca', 'Holiday Package', 'Toronto (YYZ)', 'Cancun All-Inclusive (5N)', '2027-01-20', '2027-01-25', 'Sunwing / Riu Palace', 'Facebook', 3420.00, 410.00, 'Paid', 'Confirmed', 'Family of 3, airport transfer included', now() - interval '35 days'),
  ('GT-2026-108', 'Manpreet Brar', '+1 604-555-0127', 'manpreet.brar@example.ca', 'Visa', 'Surrey (YVR)', 'India e-Visa + OCI Renewal', '2027-01-15', null, 'BLS India Services', 'WhatsApp', 480.00, 220.00, 'Pending', 'In Progress', 'Application submitted, tracking active', now() - interval '48 days'),
  ('GT-2026-109', 'Ananya Verma', '+1 416-555-0155', 'ananya.v@example.ca', 'Flight', 'Toronto (YYZ)', 'Mumbai (BOM)', '2026-11-28', '2026-12-14', 'Etihad Airways', 'Facebook', 1890.00, 195.00, 'Paid', 'Completed', 'Completed trip smoothly', now() - interval '65 days'),
  ('GT-2026-110', 'Jaswinder Grewal', '+1 905-555-0191', 'jas.grewal@example.ca', 'Hotel', 'Mississauga (YYZ)', 'Atlantis The Palm, Dubai (4N)', '2026-11-15', '2026-11-19', 'Atlantis Resorts', 'Walk-in', 2760.00, 340.00, 'Paid', 'Completed', 'Honeymoon suite upgrade applied', now() - interval '82 days')
on conflict (booking_ref) do nothing;

insert into public.leads (
  client_name, phone, email, source, service_interest, route_or_destination,
  travel_month, budget_cad, status, notes, created_at
) values
  ('Karanvir Sidhu', '+1 905-555-0201', 'karan.sidhu@example.ca', 'WhatsApp', 'Flight', 'Toronto (YYZ) -> Delhi (DEL) x2', 'January 2027', 3800.00, 'Quoted', 'Sent Air India & Air Canada options on WhatsApp', now() - interval '3 hours'),
  ('Pooja Mehta', '+1 647-555-0202', 'pooja.m@example.ca', 'Facebook', 'Holiday Package', 'Bali Luxury Honeymoon (8N)', 'February 2027', 5200.00, 'New', 'Came from Facebook Winter Holiday Ad', now() - interval '6 hours'),
  ('Balwinder Kaur', '+1 604-555-0203', null, 'WhatsApp', 'Visa', 'Parents Visitor Visa (India -> Canada)', 'March 2027', 1100.00, 'Contacted', 'Needs invitation letter checklist', now() - interval '1 day'),
  ('Rohan Kapoor', '+1 416-555-0204', 'rohan.k@example.ca', 'Facebook', 'Flight', 'Vancouver (YVR) -> Mumbai (BOM)', 'January 2027', 1950.00, 'Quoted', 'Looking for 1-stop shortest layover', now() - interval '2 days'),
  ('Sukhdeep Chahal', '+1 403-555-0205', null, 'Facebook', 'Hotel', 'Banff Fairmont Springs (3N)', 'December 2026', 1800.00, 'New', 'Asked via FB Messenger for Christmas weekend', now() - interval '3 days'),
  ('Meera Krishnan', '+1 647-555-0206', 'meera.k@example.ca', 'WhatsApp', 'Flight', 'Toronto (YYZ) -> Bengaluru (BLR)', 'February 2027', 2200.00, 'Converted', 'Converted into confirmed Lufthansa ticket', now() - interval '5 days'),
  ('Navjot Singh', '+1 905-555-0207', null, 'Referral', 'Holiday Package', 'Europe 10-Day Guided Tour', 'May 2027', 6500.00, 'Contacted', 'Referred by Harpreet Singh Gill', now() - interval '8 days');
