# Guruji Travel JARVIS — Secure AI Agent Integration & Remote MCP Deployment Guide

This guide covers deploying, securing, verifying, and connecting the **JARVIS AI Agent Integration Module** to eligible ChatGPT accounts (Custom Connectors / Developer Mode) and independent OpenAI Agents SDK / Responses API runtimes.

---

## 1. Architecture Overview

Replace `<PRODUCTION_ORIGIN>` with your deployed HTTPS domain (shown live inside **Dashboard → Agent Hub → Integration Settings**).

| Component | Endpoint / Location | Purpose |
| :--- | :--- | :--- |
| **Remote MCP Server** | `<PRODUCTION_ORIGIN>/api/mcp` | Streamable HTTP (`2025-03-26`) JSON-RPC 2.0 server with 20 scoped tools (`read`, `write`, `schedule`) and MCP resources |
| **OAuth 2.0 Protected Resource Metadata** | `<PRODUCTION_ORIGIN>/.well-known/oauth-protected-resource` | RFC 9728 discovery for ChatGPT / MCP clients |
| **OAuth 2.0 Auth Server Metadata** | `<PRODUCTION_ORIGIN>/.well-known/oauth-authorization-server` | RFC 8414 discovery (Dynamic Client Registration + PKCE `S256` + Revoke) |
| **JARVIS Secured REST API** | `<PRODUCTION_ORIGIN>/api/jarvis/*` | Scoped REST API for dashboard, tool invocation, private assets, approvals, audit logs, and independent OpenAI runtime |
| **Durable Scheduler Cron** | `GET /api/jarvis/scheduler/tick` (`0 14 * * *`) | Daily Vercel Cron (14:00 UTC = 7:00 AM `America/Edmonton` MST; Hobby-plan compatible) executing timezone-aware recurring jobs |
| **Dashboard UI** | Sidebar → **Agent Hub** | 7 governance tabs: AI Memory, AI Decisions, Scheduled Tasks, Creative Studio, Approvals, Activity Logs, Integration Settings |

---

## 2. Database Migration (Supabase)

1. Open your Supabase project → **SQL Editor**.
2. Paste and run the full idempotent migration script from:
   `supabase/ai_agent_integration_migration.sql`
3. This creates 7 Row-Level-Security-enabled tables:
   - `agent_clients` (pre-seeded with `guruji_travel`, timezone `America/Edmonton`, CAD)
   - `agent_credentials` (separate `ai_agent` role, SHA-256 hashed tokens only — never plaintext)
   - `agent_memory` (client-isolated facts, preferences, approved instructions, decision logs, tasks; external agent writes default to `verified = false`)
   - `agent_approvals` (mandatory owner approval queue for publishing, spending, destructive actions, and sensitive operations)
   - `agent_scheduled_jobs` (durable timezone-aware jobs, pre-seeded with `daily_7am_branded_poster` at `07:00 America/Edmonton`)
   - `agent_content_drafts` (Creative Studio posters, captions, hashtags, website drafts, reports)
   - `agent_audit_logs` (immutable audit trail of every tool call and approval)

> **Zero-Downtime Fallback:** Before the SQL migration is applied, the backend automatically persists state inside a hidden `__JARVIS_AGENT_STORE__` session so the dashboard and MCP server continue operating without downtime. Run the SQL migration in Supabase to switch to dedicated indexed Postgres tables.

---

## 3. Environment Variables (Vercel / Production)

Configure these in **Vercel Project Settings → Environment Variables**:

- `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` — existing backend database (never exposed to AI agents)
- `PUBLIC_BASE_URL` — your production HTTPS origin (e.g., `https://www.<your-domain>`)
- `OPENAI_API_KEY` — required for the independent JARVIS runtime (`/api/jarvis/runtime/run` via OpenAI Responses API) and OpenAI image fallback
- `OPENAI_JARVIS_MODEL` — optional (defaults to `gpt-4.1-mini`)
- `META_AI_API_KEY` — primary watermark-free poster generation engine (`muse-image-2.0` / `muse-image-1.0`)
- `GEMINI_API_KEY` — fallback image & chat engine
- `CRON_SECRET` — recommended shared bearer secret so only Vercel Cron can invoke `/api/jarvis/scheduler/tick`

---

## 4. Connecting to Eligible ChatGPT Accounts (Remote MCP)

Eligible ChatGPT plans (Plus, Pro, Business, Enterprise, Edu with Custom Connectors / Developer Mode enabled) can connect directly to the Remote MCP Server:

1. In ChatGPT, go to **Settings → Apps & Connectors** (or **Workspace Settings → Connectors** for Business/Enterprise).
2. Enable **Developer Mode** if prompted, then click **Create / Add Custom Connector**.
3. Enter the connector details:
   - **Name:** `Guruji Travel JARVIS`
   - **MCP Server URL:** `<PRODUCTION_ORIGIN>/api/mcp`
   - **Authentication:** `OAuth` (ChatGPT automatically discovers `/.well-known/oauth-protected-resource`, registers dynamically via `/api/mcp/oauth/register`, and launches the PKCE consent screen at `/api/mcp/oauth/authorize`).
4. On the consent screen, select the scopes you want to grant (`read`, `write`, `schedule`) and click **Approve & Connect Agent**.
5. Once connected, you can immediately inspect, pause, adjust scopes, or revoke that agent's access at any time from **Dashboard → Agent Hub → Integration Settings**.

### Alternative: Direct Bearer Token (OpenAI Agents SDK / Custom Clients)
1. Open **Dashboard → Agent Hub → Integration Settings**.
2. Click **Create Scoped Token** with your desired scopes (`read`, `write`, `schedule`).
3. Copy the one-time token (`gt_agt_...`) and pass it as `Authorization: Bearer <token>` to `<PRODUCTION_ORIGIN>/api/mcp` or `<PRODUCTION_ORIGIN>/api/jarvis/tools/<tool_name>`.

---

## 5. Security & Governance Guarantees

- **Least-Privilege `ai_agent` Role:** Every token is scoped to explicit `read`, `write`, and/or `schedule` permissions enforced server-side on both `tools/list` and `tools/call`.
- **Client Isolation:** Every query and mutation is strictly bound to the authenticated credential's `client_id`.
- **No Sensitive Exposure:** Database passwords, `SUPABASE_SERVICE_ROLE_KEY`, raw SQL execution, and API keys are never exposed via MCP or REST.
- **Approval Gate:** Publishing to Instagram, ad spend changes, destructive deletions, and sensitive actions always create a `pending` item in **Agent Hub → Approvals** — external agents cannot self-approve.
- **Unverified Memory Protection:** Facts written by external AI agents are stored with `verified = false` until an owner verifies them in **Agent Hub → AI Memory**.
- **Consent-Checked Follow-Ups:** Lead follow-up jobs require explicit `consent_granted = true` and an approved template, and automatically cancel if the customer replies, converts/books, or opts out.
- **Instant Kill-Switch:** Pausing or revoking any agent in **Integration Settings** immediately blocks subsequent MCP and REST calls (`403`).

---

## 6. Verification Before Production Deployment

Run the automated integration test suite locally before pushing:

```bash
node scripts/test-ai-agent-integration.mjs
npm run build
```

The test suite verifies OAuth discovery, Dynamic Client Registration, PKCE token exchange, MCP `initialize`/`tools/list`/`tools/call`, read/write/schedule tools, RBAC `403` enforcement, pause/revoke kill-switches, client isolation, daily poster job duplicate prevention, lead follow-up auto-cancellation, and cleans up all synthetic test records.
