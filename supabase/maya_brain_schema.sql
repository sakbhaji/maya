-- MAYA Brain: Scoped Long-Term Memory, Self-Critique Lessons, Approval Queue & Audit Log
-- Safe, idempotent migration (does not touch any existing tables)

CREATE TABLE IF NOT EXISTS maya_memory (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL DEFAULT 'semantic', -- semantic | episodic | procedural | goal | decision | operational | failure
  scope TEXT NOT NULL DEFAULT 'business',    -- business | owner_rule | chat_lesson | client:<id> | system
  text TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'system',
  importance INTEGER NOT NULL DEFAULT 60,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_maya_memory_scope ON maya_memory (scope, verified, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_maya_memory_category ON maya_memory (category, updated_at DESC);

CREATE TABLE IF NOT EXISTS maya_approvals (
  id TEXT PRIMARY KEY,
  tool TEXT NOT NULL,
  args_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  objective TEXT,
  reason TEXT,
  evidence_json JSONB DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected | executed | failed
  idempotency_key TEXT UNIQUE,
  result_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_maya_approvals_status ON maya_approvals (status, created_at DESC);
