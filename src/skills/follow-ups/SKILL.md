---
name: follow-ups
description: Schedule, prioritize, and execute event-driven customer follow-ups via WhatsApp, Call, or Email for Guruji Travel leads. Eliminates overdue quotes and wakes Trigger.dev only at the exact scheduled timestamp.
license: MIT-adapted (coreyhaines31/marketingskills email-sequence) + Guruji Travel Custom
compatibility: Supabase follow_ups & leads, Trigger.dev scheduled-followup-task, Gmail & WhatsApp
allowed-tools: list_follow_ups schedule_follow_up search_leads gmail_action
metadata:
  category: Retention
  agency: Guruji Travel (Canada)
  currency: CAD
  requires_approval: "false"
  max_daily_budget_cad: "0"
  max_tokens: "500"
  triggers: "follow up, follow-up, reminder, overdue, hot lead, quoted, callback, nurture, pending lead, schedule message"
---

# Event-Driven Follow-Ups — Guruji Travel

## Event-Driven Cadence (Zero Polling)
- Wake ONLY when a lead is created/quoted or when a Trigger.dev scheduled follow-up timestamp fires.
- Recommended travel follow-up ladder:
  - **+2 hours (Hot Lead)**: Quick check-in confirming quote received & offering seat hold check.
  - **+24 hours (Quoted)**: Friendly reminder that Canada–India airfares fluctuate daily.
  - **+72 hours (Warm)**: Soft check-in offering alternate dates or nearby airports (e.g., DEL vs ATQ).

## Message Rules
- Keep follow-up drafts short (1–2 sentences), respectful, and zero-pressure.
- Respect opt-out/consent: never spam customers who declined or already booked.
- Always update `follow_ups` status (`Pending` -> `Sent` / `Completed`) in Supabase immediately after execution and return agent to `Sleeping`.
