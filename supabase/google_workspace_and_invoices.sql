-- ============================================================
-- GURUJI TRAVEL JARVIS — GOOGLE WORKSPACE, COMMAND CENTRE CACHE & INVOICES
-- Run this in Supabase SQL Editor (safe to re-run, non-destructive)
-- ============================================================

-- 1. Authorized Google Accounts (supports multiple Google accounts with AES-256-GCM encrypted refresh tokens)
CREATE TABLE IF NOT EXISTS public.google_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  display_name TEXT,
  avatar_url TEXT,
  scopes TEXT[],
  refresh_token_encrypted TEXT NOT NULL DEFAULT '',
  access_token_encrypted TEXT,
  token_expires_at TIMESTAMPTZ,
  is_primary BOOLEAN DEFAULT FALSE,
  status TEXT DEFAULT 'connected',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Cached Google Workspace Snapshots (minimizes API calls and preserves last real data)
CREATE TABLE IF NOT EXISTS public.google_workspace_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_email TEXT UNIQUE NOT NULL,
  snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  synced_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Command Centre Snapshot Cache (saves live Meta Ads, FB/IG social counts & KPIs so old real data always shows on API hiccups)
CREATE TABLE IF NOT EXISTS public.command_centre_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cache_key TEXT UNIQUE NOT NULL,
  snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  synced_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Invoices (PDF generation + Email & WhatsApp delivery history)
CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT UNIQUE NOT NULL,
  client_name TEXT NOT NULL,
  client_email TEXT,
  client_phone TEXT,
  currency TEXT DEFAULT 'CAD',
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(12, 2) DEFAULT 0,
  tax_rate NUMERIC(5, 2) DEFAULT 0,
  tax_amount NUMERIC(12, 2) DEFAULT 0,
  total_amount NUMERIC(12, 2) DEFAULT 0,
  due_date DATE,
  notes TEXT,
  template_name TEXT DEFAULT 'basic',
  status TEXT DEFAULT 'Issued',
  sent_via JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_google_accounts_email ON public.google_accounts(email);
CREATE INDEX IF NOT EXISTS idx_google_cache_email ON public.google_workspace_cache(account_email);
CREATE INDEX IF NOT EXISTS idx_command_centre_cache_key ON public.command_centre_cache(cache_key);
CREATE INDEX IF NOT EXISTS idx_invoices_created_at ON public.invoices(created_at DESC);
