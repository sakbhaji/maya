-- ============================================================================
-- Guruji Travel — Secure AI Agent Integration Module (MCP + JARVIS Runtime)
-- Run in Supabase SQL Editor (idempotent migration)
-- ============================================================================

-- 1. Client Profiles & Brand Guidelines (Tenant Isolation Root)
CREATE TABLE IF NOT EXISTS agent_clients (
  client_id TEXT PRIMARY KEY,
  business_name TEXT NOT NULL,
  industry TEXT DEFAULT 'Travel Agency',
  timezone TEXT NOT NULL DEFAULT 'America/Edmonton',
  currency TEXT NOT NULL DEFAULT 'CAD',
  brand_guidelines JSONB NOT NULL DEFAULT '{}'::jsonb,
  services JSONB NOT NULL DEFAULT '[]'::jsonb,
  products JSONB NOT NULL DEFAULT '[]'::jsonb,
  verified_offers JSONB NOT NULL DEFAULT '[]'::jsonb,
  owner_contacts JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'disabled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Separate AI Agent Role Credentials & OAuth Tokens (Never stores plaintext secrets)
CREATE TABLE IF NOT EXISTS agent_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id TEXT NOT NULL REFERENCES agent_clients(client_id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'ai_agent' CHECK (role IN ('ai_agent', 'jarvis_runtime', 'mcp_connector')),
  oauth_client_id TEXT UNIQUE NOT NULL,
  token_hash TEXT UNIQUE,
  refresh_token_hash TEXT,
  scopes TEXT[] NOT NULL DEFAULT ARRAY['read'],
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'revoked')),
  require_approval_for TEXT[] NOT NULL DEFAULT ARRAY['publish', 'spend', 'destructive', 'sensitive'],
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_agent_credentials_client ON agent_credentials(client_id, status);

-- 3. Client-Isolated Persistent Business Memory & Decisions
CREATE TABLE IF NOT EXISTS agent_memory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id TEXT NOT NULL REFERENCES agent_clients(client_id) ON DELETE CASCADE,
  memory_type TEXT NOT NULL CHECK (memory_type IN ('fact', 'preference', 'approved_instruction', 'decision_log', 'task')),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  source TEXT DEFAULT 'agent',
  importance INTEGER NOT NULL DEFAULT 70 CHECK (importance BETWEEN 1 AND 100),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_agent_memory_client_type ON agent_memory(client_id, memory_type, verified);

-- 4. Approvals Queue (Publishing, Spending, Destructive & Sensitive Actions)
CREATE TABLE IF NOT EXISTS agent_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id TEXT NOT NULL REFERENCES agent_clients(client_id) ON DELETE CASCADE,
  action_type TEXT NOT NULL CHECK (action_type IN ('publish', 'spend', 'destructive', 'sensitive', 'creative_publish')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  requested_by TEXT NOT NULL DEFAULT 'ai_agent',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'overridden', 'executed')),
  reviewed_by TEXT,
  review_note TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_agent_approvals_client_status ON agent_approvals(client_id, status, created_at DESC);

-- 5. Durable Scheduled Jobs (Timezone-aware, Retries, Idempotency, Webhooks)
CREATE TABLE IF NOT EXISTS agent_scheduled_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id TEXT NOT NULL REFERENCES agent_clients(client_id) ON DELETE CASCADE,
  job_key TEXT NOT NULL,
  name TEXT NOT NULL,
  job_type TEXT NOT NULL CHECK (job_type IN ('daily_branded_poster', 'lead_followup', 'analytics_digest', 'webhook_task', 'custom_agent_task')),
  timezone TEXT NOT NULL DEFAULT 'America/Edmonton',
  schedule_cron TEXT NOT NULL,
  schedule_hour INTEGER,
  schedule_minute INTEGER DEFAULT 0,
  recurring BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed', 'cancelled', 'failed')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  webhook_url TEXT,
  idempotency_key TEXT,
  last_run_at TIMESTAMPTZ,
  last_run_date_local TEXT,
  next_run_at TIMESTAMPTZ,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  last_result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (client_id, job_key)
);
CREATE INDEX IF NOT EXISTS idx_agent_jobs_due ON agent_scheduled_jobs(status, next_run_at);

-- 6. Creative Studio Drafts, Poster Assets, Website Drafts & Reports
CREATE TABLE IF NOT EXISTS agent_content_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id TEXT NOT NULL REFERENCES agent_clients(client_id) ON DELETE CASCADE,
  draft_type TEXT NOT NULL CHECK (draft_type IN ('social_poster', 'social_caption', 'website_content', 'report', 'ad_copy')),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  hashtags TEXT DEFAULT '',
  asset_id TEXT,
  asset_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('draft', 'pending_approval', 'approved', 'published', 'rejected')),
  approval_id UUID REFERENCES agent_approvals(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT NOT NULL DEFAULT 'ai_agent',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_agent_drafts_client ON agent_content_drafts(client_id, draft_type, created_at DESC);

-- 7. Immutable Audit Log of Every Agent Action
CREATE TABLE IF NOT EXISTS agent_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  actor_role TEXT NOT NULL DEFAULT 'ai_agent',
  channel TEXT NOT NULL DEFAULT 'mcp' CHECK (channel IN ('mcp', 'rest', 'scheduler', 'dashboard', 'jarvis_runtime')),
  tool_name TEXT NOT NULL,
  scope_required TEXT NOT NULL DEFAULT 'read',
  status TEXT NOT NULL CHECK (status IN ('allowed', 'denied', 'queued_for_approval', 'error', 'executed')),
  summary TEXT NOT NULL DEFAULT '',
  request_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_agent_audit_client_time ON agent_audit_logs(client_id, created_at DESC);

-- 8. Row Level Security (Strict Isolation — Service Role / Scoped Backend Only)
ALTER TABLE agent_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_scheduled_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_content_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_audit_logs ENABLE ROW LEVEL SECURITY;

-- 9. Seed Default Client: Guruji Travel (Canada) + Daily 7 AM Canada Poster Job
INSERT INTO agent_clients (
  client_id, business_name, industry, timezone, currency, brand_guidelines, services, products, verified_offers, owner_contacts
) VALUES (
  'guruji_travel',
  'Guruji Travel',
  'International Travel Agency (Canada–India Specialist)',
  'America/Edmonton',
  'CAD',
  '{
    "palette": {"primary": "#0B1D3A", "accent": "#C8A24A", "canvas": "#FAF7F2"},
    "typography": "Condé Nast editorial serif headlines + clean light sans-serif",
    "styleRule": "Authentic 35mm luxury editorial travel photography; strictly no generic AI clipart or cartoon fireworks.",
    "footer": "+1 780-263-2221 | @gurujiinternationaltravel",
    "instagram": "@gurujiinternationaltravel",
    "approvalRule": "Always require owner approval for poster, caption, and hashtags before publishing."
  }'::jsonb,
  '["Canada-India Flights (YYZ/YVR/YEG/YYC to DEL/ATQ/BOM/AMD)", "Visitor & Super Visa Assistance", "International Holiday Packages", "Hotel Bookings & Travel Insurance"]'::jsonb,
  '["Round-trip & One-way Airfares", "Family & Student Travel Desk", "Custom Dubai/Europe/Asia Holiday Packages"]'::jsonb,
  '[{"title": "Canada-India Consolidator Fares", "verified": true, "note": "Live quotes confirmed by Pankaj Ji desk; never fabricate unverified fares."}]'::jsonb,
  '{"officeWhatsApp": "+1 780-263-2221", "primaryOwner": "Pankaj Ji", "coOwner": "Avadh Ji", "email": "info@gurujitravel.ca", "address": "Unit 103, 9271 34 Avenue NW, Edmonton, Alberta, Canada"}'::jsonb
) ON CONFLICT (client_id) DO NOTHING;

INSERT INTO agent_scheduled_jobs (
  client_id, job_key, name, job_type, timezone, schedule_cron, schedule_hour, schedule_minute, recurring, status, payload
) VALUES (
  'guruji_travel',
  'daily_7am_branded_poster',
  'Daily 7:00 AM Canada Branded Poster & Caption',
  'daily_branded_poster',
  'America/Edmonton',
  '0 7 * * *',
  7,
  0,
  TRUE,
  'active',
  '{"aspectRatio": "4:5", "stylePreset": "luxury-editorial", "notifyOwnerWhatsApp": true, "requireApproval": true}'::jsonb
) ON CONFLICT (client_id, job_key) DO NOTHING;
