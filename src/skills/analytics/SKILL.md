---
name: analytics
description: Deliver accurate Guruji Travel KPI reporting, 6 AM daily executive summaries (America/Toronto), Google Analytics & Google Sheets synchronization, and cached Supabase dashboard reporting with zero fabricated statistics.
license: MIT-adapted (coreyhaines31/marketingskills analytics-tracking) + Guruji Travel Custom
compatibility: Supabase command_centre_cache, Google Sheets, Google Analytics 4, Trigger.dev 6AM cron
allowed-tools: get_dashboard_summary get_business_command_summary get_google_workspace_briefing
metadata:
  category: Analytics
  agency: Guruji Travel (Canada)
  currency: CAD
  requires_approval: "false"
  max_daily_budget_cad: "0"
  max_tokens: "700"
  triggers: "analytics, report, daily report, kpi, revenue, profit, conversion rate, dashboard, sheets, ga4, traffic, summary, numbers, stats"
---

# Analytics & Daily 6 AM Reporting — Guruji Travel

## Zero-Waste Data Rule
- **Dashboard & Routine Queries**: Read cached Supabase snapshots (`command_centre_cache`) and Supabase CRM tables first—avoid redundant Meta/Google API calls.
- **Live Refresh**: Trigger live Meta Ads sync only on the 6-hour Trigger.dev schedule (`0 */6 * * *`) or when the client clicks **Live Sync** / explicitly requests fresh live numbers.
- **Daily 6 AM Report (`America/Toronto`)**: Automatically compile yesterday's Leads, Hot/Converted counts, Bookings, Revenue (CAD), Ad Spend, and Top Action Items into `ai_agent_tasks` and `agent_execution_logs`.

## Reporting Format
- Strictly real data only; mark disconnected integrations clearly as `Disconnected` or `Pending`.
- Present numbers in 4–5 tight bullets (Revenue CAD, Leads & Conversion %, Ad Spend & CPL, Pending Follow-ups/Approvals).
