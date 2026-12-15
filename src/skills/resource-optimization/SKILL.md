---
name: resource-optimization
description: Enforce JARVIS sleep-by-default architecture, zero-token fast-path routing, dynamic single-skill loading, duplicate event prevention, and strict AI/ad spending limits across Trigger.dev and Supabase.
license: Guruji Travel Custom (Agent Skills Open Standard)
compatibility: Trigger.dev v4, Supabase agent_execution_logs & jarvis_agent_state, Meta AI & Gemini
allowed-tools: get_business_command_summary
metadata:
  category: Governance
  agency: Guruji Travel (Canada)
  currency: CAD
  requires_approval: "false"
  max_daily_budget_cad: "50"
  max_tokens: "400"
  triggers: "cost, token, tokens, budget limit, spending limit, sleep, idle, polling, optimization, duplicate, retry, quota, api usage, expense"
---

# Resource & Token Optimization — Guruji Travel JARVIS

## Core Principle
**No Event = No Agent Execution = Zero AI Token Consumption.**

## Mandatory Cost Guardrails
1. **Sleep by Default**: All agents remain `Sleeping` until woken by a webhook (FB/IG/WhatsApp), scheduled Trigger.dev cron (6h ads sync / 6 AM daily report), or explicit client command.
2. **Zero-Token Fast Path**: Simple greetings and standard price/fare requests MUST be answered by deterministic templates (0 LLM tokens).
3. **Progressive Skill Disclosure**: Never load all 8 skills into a prompt; dynamically inject ONLY the 1–2 skills matching the active event.
4. **Cached Dashboard Reads**: Dashboard page loads read Supabase `command_centre_cache` by default; live Meta API refreshes run every 6 hours or on explicit client click.
5. **Spending & Approval Caps**:
   - Ad campaign publish or daily budget > `$50 CAD` -> Mandatory **Awaiting Approval**.
   - Bulk email/file delete or calendar cancellation -> Mandatory **Awaiting Approval**.
6. **Reliability**: Every Trigger.dev job uses an `idempotencyKey` (`event_key`) to block duplicates and bounded retries (`maxAttempts: 2–3`) with exponential backoff.
