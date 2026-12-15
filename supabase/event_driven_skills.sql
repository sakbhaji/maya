-- Guruji Travel JARVIS — Event-Driven AI Architecture & Modular Skill Library
-- Safe to run multiple times (idempotent IF NOT EXISTS)

-- 1. Modular Skill Library Overrides & Admin Controls
CREATE TABLE IF NOT EXISTS public.jarvis_skills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  skill_id TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'General',
  description TEXT,
  enabled BOOLEAN DEFAULT true,
  content_md TEXT NOT NULL,
  allowed_tools TEXT[] DEFAULT '{}',
  requires_approval BOOLEAN DEFAULT false,
  max_budget_cad NUMERIC(10, 2) DEFAULT 0,
  max_tokens INTEGER DEFAULT 600,
  license TEXT DEFAULT 'Guruji Travel Custom',
  security_status TEXT DEFAULT 'verified',
  security_warnings TEXT[] DEFAULT '{}',
  updated_by TEXT DEFAULT 'Admin',
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Secure Event-Driven Execution Logs (with duplicate prevention via event_key)
CREATE TABLE IF NOT EXISTS public.agent_execution_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key TEXT UNIQUE NOT NULL,
  event_source TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  skill_id TEXT,
  status TEXT NOT NULL DEFAULT 'Completed'
    CHECK (status IN ('Sleeping', 'Processing', 'Completed', 'Failed', 'Awaiting Approval')),
  used_fast_path BOOLEAN DEFAULT false,
  tokens_saved_estimate INTEGER DEFAULT 0,
  estimated_cost_usd NUMERIC(10, 6) DEFAULT 0,
  creator_output JSONB,
  critic_verdict TEXT,
  critic_notes TEXT,
  duration_ms INTEGER DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_agent_exec_logs_created ON public.agent_execution_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_exec_logs_status ON public.agent_execution_logs (status);

-- 3. Live Event-Driven Agent State (Sleep by default -> Wake on event -> Return to Sleeping)
CREATE TABLE IF NOT EXISTS public.jarvis_agent_state (
  agent_id TEXT PRIMARY KEY,
  agent_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Sleeping'
    CHECK (status IN ('Sleeping', 'Processing', 'Completed', 'Failed', 'Awaiting Approval')),
  last_event_key TEXT,
  last_skill_id TEXT,
  last_summary TEXT,
  last_run_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Seed default sleeping agents (idempotent)
INSERT INTO public.jarvis_agent_state (agent_id, agent_name, status, last_summary)
VALUES
  ('social-reply-agent', 'Social Auto-Reply Agent (FB/IG/WA)', 'Sleeping', 'Idle — wakes only on incoming comment or DM webhook'),
  ('ads-monitor-agent', 'Meta Ads Monitor & Auditor', 'Sleeping', 'Idle — wakes every 6 hours or on client request'),
  ('followup-calling-agent', 'Follow-up & AI Calling Agent', 'Sleeping', 'Idle — wakes only on scheduled follow-up or call trigger'),
  ('creator-critic-agent', 'Creator & Critic Campaign Agent', 'Sleeping', 'Idle — wakes on client instruction; requires approval to publish'),
  ('daily-report-agent', 'Daily 6 AM Business Report Agent', 'Sleeping', 'Idle — scheduled 6:00 AM America/Toronto')
ON CONFLICT (agent_id) DO NOTHING;
