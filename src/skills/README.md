# Guruji Travel JARVIS — Modular Skill Library (`/src/skills/`)

This library implements the open **Agent Skills specification** (`agentskills.io`) with **Progressive Disclosure** (only lightweight metadata is indexed; the full `SKILL.md` body is dynamically loaded ONLY when an event triggers that specific skill).

## Open-Source Research, Licensing & Security Audit

| Source | Role | Licensing | Security & Compatibility Review |
| :--- | :--- | :--- | :--- |
| **agentskills.io** | Open `SKILL.md` specification (LF Projects / Anthropic) | Open Standard | Adopted YAML frontmatter (`name`, `description`, `license`, `compatibility`, `allowed-tools`, `metadata`) + progressive disclosure to minimize AI token usage. |
| **github.com/coreyhaines31/marketingskills** | Open-source marketing playbooks (`ads`, `ad-creative`, `analytics-tracking`, `copywriting`, `email-sequence`) | **MIT License** | Verified MIT license (commercial customization permitted). Pure Markdown playbooks with zero telemetry/hooks. Adapted concepts strictly for Guruji Travel Canada (CAD, Meta Graph API v27.0, multilingual). |
| **skills.sh** | Public Agent Skills directory & CLI (Vercel Labs) | Mixed / Community | Public directories index unvetted GitHub repos (~36% of wild skills contain security flaws). **Policy**: Zero blind third-party imports; all skills pass static security scanning (`server/services/skillLoader.js`) before activation or admin edits. |

## Security Guardrails Enforced by `skillLoader.js`
1. **No Arbitrary Shell / Code Execution**: Rejects skills containing `rm -rf`, `child_process`, `eval(`, `curl | sh`, or raw shell commands.
2. **No Secret Exfiltration**: Blocks instructions referencing `process.env`, API keys, OAuth tokens, or external data exfiltration URLs.
3. **No Approval Bypass**: Blocks prompt-injection phrases attempting to override client approval gates or spending limits.
4. **Strict Tool Allowlist**: Every skill declares `allowed-tools` scoped strictly to existing Guruji Travel APIs.

## Active Skills (8 Modules)
1. `meta-ads` — Meta Marketing API v27.0 management & PAUSED campaign drafting (Approval Required, $50 CAD/day cap)
2. `campaign-auditing` — 6-hour Ads ROI & demographic auditing (Approval Required)
3. `customer-communication` — Multilingual FB/IG/WhatsApp replies with zero-token fast path
4. `travel-sales` — Canada–India flights, visas, packages, CRM updates & PDF invoices
5. `follow-ups` — Event-driven Trigger.dev follow-up sequences
6. `analytics` — Cached Supabase KPIs, GA4/Sheets & 6 AM America/Toronto daily reports
7. `ai-calling` — Plivo & ElevenLabs voice calling scripts & Canadian calling-hour rules
8. `resource-optimization` — Sleep-by-default governance, token saving & spending caps
