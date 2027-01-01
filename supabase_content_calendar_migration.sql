-- Content Calendar persistent scheduled posts table (client-isolated)
CREATE TABLE IF NOT EXISTS public.agent_scheduled_posts (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL DEFAULT 'guruji_travel',
  title TEXT NOT NULL DEFAULT '',
  asset_id TEXT,
  media_url TEXT,
  media_type TEXT NOT NULL DEFAULT 'image',
  caption TEXT NOT NULL DEFAULT '',
  hashtags TEXT NOT NULL DEFAULT '',
  platforms JSONB NOT NULL DEFAULT '["instagram"]'::jsonb,
  scheduled_at TIMESTAMPTZ NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'America/Edmonton',
  status TEXT NOT NULL DEFAULT 'pending_approval',
  approval_id TEXT,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  platform_responses JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_error TEXT,
  created_by TEXT NOT NULL DEFAULT 'owner_dashboard',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_scheduled_posts_client_sched
  ON public.agent_scheduled_posts (client_id, status, scheduled_at);
