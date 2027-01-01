-- ============================================================
-- GURUJI TRAVEL — PHASE 2 MIGRATION
-- Visa Application Tracker + Payment / Journey / Visa Reminders
-- Safe & idempotent: run inside your Supabase SQL Editor.
-- ============================================================

create extension if not exists "pgcrypto";

create table if not exists public.visa_applications (
  id uuid primary key default gen_random_uuid(),
  visa_ref text unique not null,
  lead_id uuid references public.leads(id) on delete set null,
  booking_id uuid references public.bookings(id) on delete set null,
  client_name text not null,
  phone text,
  email text,
  visa_type text not null default 'Visitor Visa' check (visa_type in ('Visitor Visa', 'Super Visa', 'Study Permit', 'Work Permit', 'PR / Spousal', 'India e-Visa', 'Other')),
  applying_from text default 'India',
  destination_country text default 'Canada',
  stage text not null default 'Docs Pending' check (stage in ('Docs Pending', 'Docs Collected', 'Biometrics Scheduled', 'Medical Scheduled', 'Submitted', 'Approved', 'Passport Stamped', 'Refused')),
  appointment_type text,
  appointment_date date,
  submission_date date,
  decision_date date,
  fee_cad numeric(12, 2) not null default 0,
  amount_paid_cad numeric(12, 2) not null default 0,
  payment_status text not null default 'Pending' check (payment_status in ('Pending', 'Partial', 'Paid', 'Refunded')),
  checklist_json jsonb not null default '[]'::jsonb,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_visas_stage on public.visa_applications(stage);
create index if not exists idx_visas_appointment_date on public.visa_applications(appointment_date);
create index if not exists idx_visas_lead_id on public.visa_applications(lead_id);

create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_visas_updated_at on public.visa_applications;
create trigger trg_visas_updated_at before update on public.visa_applications
for each row execute function public.set_updated_at();

alter table public.visa_applications enable row level security;
drop policy if exists "Service role full access visa_applications" on public.visa_applications;
create policy "Service role full access visa_applications"
  on public.visa_applications for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

grant all on table public.visa_applications to service_role;

notify pgrst, 'reload schema';
