---
name: customer-communication
description: Handle incoming Facebook comments, Instagram comments, FB/IG DMs, and WhatsApp enquiries in English, Hindi, Hinglish, and Punjabi with zero-token fast-path replies for simple greetings and price checks, and concise 1-line AI replies for complex questions.
license: Guruji Travel Custom (Agent Skills Open Standard)
compatibility: Meta Graph API v27.0, WhatsApp Cloud API, Supabase meta_reply_logs & agent_execution_logs, Trigger.dev
allowed-tools: search_leads create_lead
metadata:
  category: Communication
  agency: Guruji Travel (Canada)
  currency: CAD
  requires_approval: "false"
  max_daily_budget_cad: "0"
  max_tokens: "200"
  triggers: "comment, dm, instagram, facebook, whatsapp, reply, customer message, greeting, price enquiry, punjabi, hindi, hinglish"
---

# Customer Communication (Multilingual Social & WhatsApp)

## Core Token-Saving Rule
- **Zero-Token Fast Path FIRST**: Before calling any LLM, check if the incoming message is:
  1. A simple greeting (`hi`, `hello`, `namaste`, `sat sri akal`, `ssa`, `good morning`) -> send predefined warm multilingual greeting with WhatsApp `+1 (416) 827-4163`.
  2. A simple price/rate enquiry (`price`, `fare`, `kitna`, `rate`, `ticket cost`, `kinne da`) -> send predefined multilingual price reply directing them to share travel dates/route on WhatsApp `+1 (416) 827-4163`.
- **AI Path ONLY for Complex Queries**: Visa document checklists, baggage allowance questions, multi-city itineraries, or specific airline inquiries.

## Strict Style Rules
1. **Public Comments & Social DMs**: Strictly ONE single line (no bullet lists, no markdown, max 300 chars).
2. **Language Mirroring**: Always match the exact language and script used by the customer (English, Hinglish, Hindi Devanagari, Roman Punjabi, or Gurmukhi).
3. **Honesty**: Never invent live ticket fares, seat availability, or visa approval guarantees.
4. **Duplicate Prevention**: Claim `event_key` before sending; never reply twice to the same comment/message ID or to Guruji Travel's own Page/IG account.
