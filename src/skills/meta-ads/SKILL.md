---
name: meta-ads
description: Plan, manage, monitor, and optimize Guruji Travel Meta (Facebook & Instagram) ad campaigns for Canadian travel audiences using Graph API v27.0. Use for ad spend analysis, creative angles, audience targeting (Canada-India corridors), budget pacing, and PAUSED campaign draft creation.
license: MIT-adapted (coreyhaines31/marketingskills) + Guruji Travel Custom
compatibility: Meta Marketing API v27.0 (act_9568449809871484), Supabase command_centre_cache, Trigger.dev 6h scheduler
allowed-tools: get_meta_ads_performance create_ai_campaign_draft approve_and_publish_campaign
metadata:
  category: Advertising
  agency: Guruji Travel (Canada)
  currency: CAD
  requires_approval: "true"
  max_daily_budget_cad: "50"
  max_tokens: "900"
  triggers: "meta ads, facebook ads, instagram ads, ad spend, cpc, ctr, cpl, campaign, ad budget, poster, creative, boost, lead ad"
---

# Meta Ads Management — Guruji Travel (Canada)

## When to Use
- Reviewing Meta Ads Manager performance (spend, impressions, clicks, CTR, CPC, leads, cost per lead).
- Creating a new Facebook or Instagram ad campaign draft (with or without an attached JPG/PNG poster).
- Auditing ad pacing, recommending pauses/scales, or preparing a 6-hour scheduled ads snapshot.

## When NOT to Use
- Do NOT run continuous polling; read from Supabase `command_centre_cache` unless the client explicitly asks for a live refresh or the 6-hour Trigger.dev job wakes this skill.
- Do NOT handle organic customer DMs or comments (use `customer-communication`).

## Guruji Travel Market Context
- **Primary Audience**: Indo-Canadian travelers in Ontario (Brampton, Mississauga, Toronto), British Columbia (Surrey, Vancouver), and Alberta (Calgary, Edmonton).
- **Top Corridors**: YYZ / YVR / YYC to DEL / ATQ / BOM / AMD (Air India, Air Canada, Lufthansa, Emirates, Qatar Airways).
- **Currency**: CAD (always display budgets and CPL in CAD).
- **Languages**: English, Hinglish, and Roman/Gurmukhi Punjabi hooks perform best for family & seasonal flight campaigns.

## Execution Workflow
1. **Read Real Data First**: Call `get_meta_ads_performance` (never invent spend, clicks, or CPL).
2. **Benchmark Thresholds**:
   - Healthy CPL: under $8 CAD/lead for WhatsApp/Lead Ads.
   - Warning CTR: under 1.0% with 500+ impressions -> recommend fresh creative hook.
   - Waste Alert: $25+ CAD spent with 0 leads -> recommend pausing ad set for client approval.
3. **Creator → Critic Draft Flow**:
   - Creator drafts primary text, headline, CTA, and Canadian geo-targeting.
   - Critic verifies zero fabricated fare guarantees, no prohibited claims, and budget <= $50 CAD/day cap.
4. **Mandatory Approval Gate**:
   - NEVER publish ads, resume paused campaigns, or increase budgets without explicit client approval (`approved_by_client: true`).
   - All newly published Meta campaigns MUST be created in `PAUSED` status.
