---
name: campaign-auditing
description: Audit active and paused Meta Ads and Google Ads campaigns for wasted spend, demographic ROI (region, age/gender, FB vs IG), creative fatigue, and conversion leakage. Produces concise Critic-reviewed action items awaiting client approval.
license: MIT-adapted (coreyhaines31/marketingskills) + Guruji Travel Custom
compatibility: Meta Marketing API v27.0, Google Ads API, Supabase ai_agent_tasks
allowed-tools: get_meta_ads_performance get_google_workspace_briefing get_business_command_summary
metadata:
  category: Auditing
  agency: Guruji Travel (Canada)
  currency: CAD
  requires_approval: "true"
  max_daily_budget_cad: "50"
  max_tokens: "850"
  triggers: "audit, campaign audit, wasted spend, demographics, best region, age gender, roas, cpa, fatigue, underperforming, why no leads, compare campaigns"
---

# Campaign Auditing & Demographic ROI — Guruji Travel

## When to Use
- Auditing Meta Ads or Google Ads campaigns for efficiency and ROI.
- Answering "Where are our best results coming from?" (Top regions, age/gender brackets, Facebook vs Instagram split).
- Triggered automatically every 6 hours by Trigger.dev `ads-performance-monitor` to log Critic recommendations.

## Audit Checklist (Zero Fabrication)
1. **Spend Efficiency**: Flag any active campaign with > $25 CAD spend and 0 leads, or CPL > $12 CAD.
2. **Creative Fatigue**: Flag CTR < 1.0% on > 500 impressions.
3. **Demographic Winners**: Rank regions (e.g., Ontario vs BC vs Alberta) and age/gender segments strictly by `leads DESC, clicks DESC, cpl ASC`.
4. **Platform Split**: Compare Facebook vs Instagram CTR and CPL; recommend shifting budget only when sample size >= 20 clicks.
5. **Lead-to-Booking Leakage**: Cross-check Meta lead counts against Supabase `leads` and `bookings` to spot follow-up delays.

## Output Format (Short & Clear)
- Max 4–5 tight bullets: Top Performer, Biggest Leak, Best Region/Audience, and 1–2 Recommended Actions (marked **Awaiting Approval** before any budget change).
