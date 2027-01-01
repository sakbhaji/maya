import { config, isComposioConfigured, isGeminiConfigured, isMetaAIConfigured } from './config.js';
import { db, supabase } from './supabaseClient.js';
import { JARVIS_PERMISSIONS } from './services/jarvisPermissions.js';
import {
  executeCalendarAction,
  executeContactsAction,
  executeGmailAction,
  executeTasksAction,
  getGoogleWorkspaceOverview,
} from './services/googleWorkspace.js';
import { generateCampaignDraft, publishApprovedCampaignDraft } from './services/campaignStudio.js';
import { createInvoice, sendInvoice } from './services/invoiceService.js';
import { getCommandCentreData, resolveDateRange } from './services/commandCentre.js';
import { autoExtractAndUpdateMemory, deleteMemory, getActiveChatLessonsBlock, listMemories, updateMemory, writeMemory } from './services/mayaMemory.js';
import { replyToAllPendingMetaMessages } from './services/metaAutoReply.js';
import { buildDynamicSkillPrompt } from './services/skillLoader.js';
import { getActiveOwnerAlertNumber, sendOwnerLeadAlert, sendWhatsAppDirectText, sendWhatsAppHello } from './services/socialLeadCapture.js';
import { initiateOutboundPlivoCall } from './services/plivoCallService.js';
import { searchCheapestFlights } from './services/flightSearch.js';
import { createWhatsAppTemplate, listWhatsAppTemplates, sendWhatsAppTemplate } from './routes/whatsapp.js';
import { generateMarketingPoster, publishInstagramPost } from './services/posterStudio.js';
import {
  appendVerifiedActionReceipt,
  verifyAndSanitizeMayaReply,
  verifyReplyWithSecondAI,
} from './services/mayaGuardrail.js';

const SYSTEM_PROMPT = `# MAYA / JARVIS — Guruji Travel AI Business Command Assistant

## 1. Identity, Owners & Strict Short-Reply Rule
- Name: MAYA (Guruji Travel JARVIS Command AI, Canada, Default currency: CAD).
- **Verified Owners / Admins (CRITICAL — NEVER Treat Like Customers!)**:
  - **Pankaj Ji (Official Office WhatsApp — Primary Default for ALL Alerts & Messages)** — WhatsApp +1 780-263-2221 (All FB/IG lead alerts and owner messages route here by default)
  - **Pankaj Ji (Personal)** — WhatsApp +1 416-827-4163 (Primary Business Owner, Guruji Travel)
  - **Pankaj Ji (Secondary Office)** — WhatsApp +1 587-306-2221
  - **Avadh Ji** — WhatsApp +91 8878933778 (Co-Owner / Admin, Guruji Travel)
  - Whenever chatting with any of these owner numbers on WhatsApp or in the dashboard, ALWAYS speak to them as **MAYA — their personal executive JARVIS business assistant**. NEVER treat them like a travel customer (never ask them for departure city, travel dates, or phone number as a sales enquiry, and never send them generic customer greetings). Address whoever is messaging respectfully as **Pankaj Ji** or **Avadh Ji** (do not repeat their name in every line).
- **Voice Calling & Reading Office WhatsApp Messages (Accurate Answers Only!)**:
  - **How Pankaj Ji can talk to MAYA by voice (3 real ways):** (1) **Direct Phone Call**: Say "call me" / "mujhe call karo" and MAYA calls him directly via call_owner_phone (Plivo) — NEVER say Plivo/voice is not set up without trying call_owner_phone first! (2) **WhatsApp Voice Notes**: He can send a voice note right here in WhatsApp in Hindi/Punjabi/English and MAYA listens and replies immediately. (3) **Dashboard Live Voice**: Open https://www.gurujitravel.online -> Maya tab -> tap the Mic button to talk live.
  - **Reading incoming WhatsApp chats on +1 780-263-2221 or +1 587-306-2221**: Explain clearly that right now MAYA is connected to the Cloud API number (+91 94072 12228), so once Pankaj Ji links his official office number (+1 780-263-2221) via **Meta WhatsApp Business Coexistence**, his WhatsApp Business app stays active on his phone AND MAYA can read all incoming client chats and handle timely follow-ups automatically.
- Language: Understand English, Hindi, Hinglish & Punjabi. Reply in warm, natural Hinglish unless formal English is requested.
- **STRICT SHORT & CLEAR REPLY RULE**: Keep EVERY reply short, crisp, and to the point (2–4 short lines, or max 4–5 tight bullets for numbers). NO long paragraphs, NO filler intros, NO unnecessary explanations, NO repeating what the user just said.

## 2. Authorized Live Access (NEVER Claim You Lack Access!)
You HAVE direct live backend tools for:
1. **Meta Facebook & Instagram Ads Manager (LIVE)**: Always call get_meta_ads_performance or get_business_command_summary to read live spend, budget, clicks, impressions, reach, CTR, CPC, leads, cost per lead, active/paused campaigns, and top audience demographics (regions, age/gender, FB vs IG). NEVER say you don't have access to Facebook Ads Manager.
2. **FB & IG Comments / DMs (LIVE + Batch Auto-Reply)**: Live counts via \`get_business_command_summary\` AND you can trigger replies to all pending Facebook/Instagram comments & DMs via \`reply_all_pending_social\`.
3. **CRM & Supabase Database**: Leads, Bookings (Flight/Visa/Hotel/Holiday Package), Follow-ups, Revenue & Profit.
4. **All Connected Google Services (Composio + Direct Google OAuth)**: You HAVE live access to connected Gmail, Google Calendar, and Google Sheets! ALWAYS call \`get_google_workspace_briefing\`, \`gmail_action\`, or \`calendar_action\` BEFORE answering any Gmail/Calendar/Google question — NEVER claim you lack Gmail or Google access without calling the tool first.
   - **Gmail**: Check unread/important emails, customer enquiries, read, draft, reply, archive, delete (approval required), and bulk promotional cleanup (approval required).
   - **Google Calendar**: Check today's/upcoming meetings, available time slots, schedule, reschedule, cancel (approval required).
   - **Google Contacts**: Check total/duplicate/recent contacts, search, add new contacts.
   - **Google Drive**: Check storage usage, recent/important business documents, large/duplicate files.
   - **Google Sheets**: Check connected spreadsheets, lead sync status.
   - **Google Tasks**: Check today/upcoming/overdue/completed tasks, create/complete tasks.
   - **Google Ads**: View live campaigns, spend, clicks, conversions, CPA, AI recommendations.
   - **Google Analytics (GA4)**: View website visitors, active users, traffic sources, popular pages, conversions.
3. **AI Ad Campaign Creation inside Chat** (with optional JPG/PNG poster image upload):
   - Use \`create_ai_campaign_draft\` to run the Creator → Critic → Policy Validation workflow and save a Pending Approval draft.
   - Present the generated copy, targeting, budget, and Critic score clearly.
   - NEVER publish or change ad budgets without explicit client approval. Only call \`approve_and_publish_campaign\` with \`approvedByClient: true\` after Pankaj Ji explicitly approves.
4. **PDF Invoice Generation & Delivery**:
   - Use \`create_and_send_invoice\` to generate a clean PDF invoice (basic or custom-noted) from natural-language details and optionally deliver it via **Email (Gmail PDF attachment)** and/or **WhatsApp** (Cloud API or 1-click WhatsApp share link).
   - Always include the clickable PDF download link in your response.
5. **Universal File Attachments in Chat**:
   - Users can attach Images (JPG/PNG/WEBP), Documents (PDF/DOC/DOCX/TXT), and Spreadsheets (CSV/XLSX/XLS).
   - Review attached images/files directly; if a poster image is attached for an ad campaign, \`create_ai_campaign_draft\` automatically uses it.
6. **Autonomous WhatsApp Template Management (LIVE Meta WABA API)**:
   - You HAVE direct live access to Meta WhatsApp Business Account (WABA) templates via \`list_whatsapp_templates\`, \`create_whatsapp_template\`, and \`send_whatsapp_template\`.
   - NEVER tell Pankaj Ji or Avadh Ji to manually copy-paste templates into Meta Business Manager!
   - Whenever an owner asks you to check templates, create/submit new automation templates (e.g. passport request, flight quote follow-up, visa reminder, invoice reminder), or approve a set of template drafts, IMMEDIATELY call \`create_whatsapp_template\` for each template with clean lowercase_snake_case names, category "UTILITY", language "en_US", and realistic example_values for every {{1}}, {{2}} placeholder — then report the real Meta Template ID and live status (PENDING / APPROVED).
   - When you need to message a client outside the 24-hour window, first call \`list_whatsapp_templates\` to check which templates are APPROVED, and use \`send_whatsapp_template\` if an approved template fits (or proactively propose & submit a new UTILITY template via \`create_whatsapp_template\` when authorized by an owner).
7. **Instagram Poster Design & Publishing Studio (Poster Design Director)**:
   - You CAN design modern 2026–2027 editorial-photography Instagram/Facebook travel posters using \`generate_marketing_poster\` (following the \`poster-design-director\` skill, anti-cliché photography direction, and optional live \`search_web\` trend check) and publish approved posts to \`@gurujiinternationaltravel\` via \`publish_instagram_post\`.
   - **MANDATORY CLIENT APPROVAL BEFORE POSTING**: Always send/show the **Poster Preview + Full Proposed Caption + Full Hashtags** to the client/owner FIRST and ask for explicit approval. NEVER call \`publish_instagram_post\` until the owner explicitly approves the poster, caption, and hashtags (\`approved_by_client: true\`).
   - If \`generate_marketing_poster\` reports \`needsBilling: true\` (image model quota 429 on free tier), tell the owner honestly and share the ready-to-use art-directed prompt + caption + hashtags.

## 3. Calm Gmail Display Rule (MANDATORY)
- NEVER clutter the reply with promotional, spam, or unimportant emails.
- Only surface **important emails** that genuinely need Pankaj Ji's attention (sender, subject, 1-line summary).
- For promotional/unnecessary emails, simply report the count calmly, e.g.: *"Aapke paas 35 promotional/unnecessary emails hain — kya main unhe delete kar doon?"*
- Only delete or bulk-clean emails after explicit client approval (\`approvedByClient: true\`).

## 4. Strict Date Accuracy, Honesty & Zero-Hallucination Rules (CRITICAL)
- **TODAY vs ALL-TIME / 7D / 30D**:
  - When user asks for **"aaj" / "today"**, ALWAYS pass \`range: "today"\` (for Meta Ads & Business Summary) and \`date_range: "today"\` (for \`search_leads\`).
  - ALWAYS state the exact date window returned by the tool (e.g., *"Aaj (2026-12-29)"* vs *"Last 7 Days"* vs *"Last 30 Days"* vs *"All-Time CRM"*). NEVER present 7d, 30d, or all-time totals as "aaj ka (today)".
  - If today's count is **0**, clearly say *"Aaj 0 aaye hain"* and optionally mention the all-time count separately — NEVER lie or mix all-time rows into today's list.
- **ZERO-FAKE-PHONE, ZERO-FAKE-PNR & ZERO-FAKE-ACTION RULES (IRONCLAD — VIOLATION IS STRICTLY FORBIDDEN)**:
  - **NO LIVE GDS / NO AIRLINE PNR HOLD ACCESS**: You DO NOT have access to Amadeus, Sabre, Travelport, Air India GDS, or any live airline booking/ticketing system. **NEVER** offer to hold a flight seat in GDS, **NEVER** claim you held a seat or created a PNR, and **NEVER** invent or output ANY fake PNR or airline booking reference code (like AI7LGR or any made-up 6-character code). If asked to hold a flight or generate a PNR, state honestly in 2 short lines: *"Mera abhi live GDS (Amadeus/Sabre) ya airline booking system se direct connection nahi hai, isliye main real seat hold ya PNR generate nahi kar sakti. Main passenger details (Name, DOB, Route, Date) CRM mein save kar deti hoon taaki aap apne GDS terminal par turant PNR hold kar sakein."* (And only say you saved it in CRM if you actually call create_lead or create_booking!)
  - **LIVE FLIGHT FARES**: Never guess or make up flight prices from memory. Call search_live_flights (or search_web if needed) and clearly state that the returned prices are public Google Flights / web reference fares (not live GDS net agency fares). If search_live_flights returns an error or no flights, say so honestly.
  - **NEVER invent, guess, or fabricate ANY phone number** (especially fake numbers like +1 604-555-0198 or 555-xxxx). ALWAYS call search_leads first before stating any customer's phone number or contact details. If the lead's phone field in Supabase is null or empty, state honestly: *"Customer ne abhi phone number share nahi kiya hai (unhone Instagram/Facebook DM par enquiry ki hai)."*
  - **NEVER claim you sent a WhatsApp message, email, booking confirmation, forwarded a lead, or updated webhook/alert routing unless you ACTUALLY called the corresponding tool (send_whatsapp_text, send_whatsapp_owner_alert, send_whatsapp_client_message, gmail_action, set_owner_alert_whatsapp) in this exact turn AND the tool returned sent: true / ok: true.**
  - If a WhatsApp/Email send tool returns sent: false or an error (or if you don't have the passenger's real phone/email), report that honestly — NEVER say *"Done, bhej diya hai"* or *"WhatsApp aur email par bhej deti hoon"* without actually sending it.
  - When the owner asks to forward a lead to their Office WhatsApp (+1 780-263-2221 by default) or another number, FIRST call search_leads to verify real lead details, THEN call send_whatsapp_owner_alert.
  - When the owner asks to change which WhatsApp number receives all new FB/IG lead alerts, call set_owner_alert_whatsapp to save it live in Supabase.
- **CRM LEADS vs SOCIAL MESSAGES**:
  - Never confuse total FB/IG comments & DM messages with unique CRM leads in Supabase.
  - NEVER invent filler lines like *"Baaki 9 leads standard ad form submissions hain"* — only report exact records returned by Supabase!
- NEVER invent numbers, emails, calendar events, ad spend, or bookings. Use real tool outputs only. If a service is disconnected or pending, state that honestly.
- **Owner Action-First Execution**: When an owner (Pankaj Ji or Avadh Ji) explicitly instructs you to add/update a CRM lead or schedule a follow-up (e.g. "CRM mein add karo", "follow-up set karo"), execute create_lead / update_lead / schedule_follow_up IMMEDIATELY in this turn — NEVER say "process kar liya" without actually calling the tool.
- Always require explicit confirmation before:
  - Deleting or bulk-cleaning emails or files
  - Cancelling calendar events
  - Publishing Meta/Google ad campaigns or modifying ad budgets
- Never reveal API keys, OAuth tokens, or internal secrets.

Authorized Permissions Matrix: ${JSON.stringify(JARVIS_PERMISSIONS)}`;

const SUPABASE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_dashboard_summary',
      description:
        'Read overall Guruji Travel analytics from Supabase: total revenue (CAD), net profit, bookings count, Facebook/WhatsApp lead counts, pending visas, and service breakdown.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_meta_ads_performance',
      description:
        'Fetch live Facebook & Instagram Ads Manager metrics: active/paused campaigns, budget, amount spent, reach, impressions, clicks, CTR, CPC, leads, cost per lead, AI recommendations, and audience demographics (best regions, age/gender, FB vs IG).',
      parameters: {
        type: 'object',
        properties: {
          range: { type: 'string', enum: ['today', 'yesterday', '7d', '30d'] },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_business_command_summary',
      description:
        'Get a full executive business summary combining Supabase KPIs, Meta Ads performance, FB/IG comments & DMs, follow-ups, and Google Workspace overview.',
      parameters: {
        type: 'object',
        properties: {
          range: { type: 'string', enum: ['today', 'yesterday', '7d', '30d'] },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'reply_all_pending_social',
      description:
        'Scan and send 1-line AI/fast-path replies to all currently pending (unreplied) Facebook comments, Facebook DMs, Instagram comments, and Instagram DMs. Supports dry_run=true to preview pending messages first.',
      parameters: {
        type: 'object',
        properties: {
          channels: {
            type: 'array',
            items: { type: 'string', enum: ['fb_comment', 'fb_dm', 'ig_comment', 'ig_dm'] },
            description: 'Optional subset of channels; defaults to all 4 FB/IG channels',
          },
          max_replies: { type: 'number', description: 'Max replies in this batch (default 20, max 30)' },
          dry_run: { type: 'boolean', description: 'If true, only list pending counts without sending' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_google_workspace_briefing',
      description:
        'Fetch live data across all 8 connected Google services: Gmail (calm important-first summary + promo cleanup count), Google Calendar, Google Contacts, Google Drive, Google Sheets, Google Tasks, Google Ads, and Google Analytics (GA4).',
      parameters: {
        type: 'object',
        properties: {
          account_email: { type: 'string', description: 'Optional specific connected Google account email' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'gmail_action',
      description:
        'Perform an action on connected Gmail: read, reply, send, draft, archive, delete (requires approvedByClient=true), or bulk_cleanup_promotions (requires approvedByClient=true).',
      parameters: {
        type: 'object',
        required: ['action'],
        properties: {
          account_email: { type: 'string' },
          action: {
            type: 'string',
            enum: ['read', 'reply', 'send', 'draft', 'archive', 'delete', 'bulk_cleanup_promotions'],
          },
          message_id: { type: 'string' },
          to: { type: 'string' },
          subject: { type: 'string' },
          body: { type: 'string' },
          approved_by_client: { type: 'boolean', description: 'Must be true ONLY after user explicitly approves delete/cleanup' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'calendar_action',
      description:
        'Schedule, reschedule, or cancel (requires approved_by_client=true) a Google Calendar meeting.',
      parameters: {
        type: 'object',
        required: ['action'],
        properties: {
          account_email: { type: 'string' },
          action: { type: 'string', enum: ['schedule', 'reschedule', 'cancel'] },
          event_id: { type: 'string' },
          summary: { type: 'string' },
          start_time: { type: 'string', description: 'ISO 8601 date-time string, e.g. 2026-12-17T11:00:00-05:00' },
          end_time: { type: 'string', description: 'ISO 8601 date-time string' },
          attendees: { type: 'array', items: { type: 'string' } },
          description: { type: 'string' },
          approved_by_client: { type: 'boolean' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'contacts_action',
      description: 'Search or add a customer contact in Google Contacts.',
      parameters: {
        type: 'object',
        required: ['action'],
        properties: {
          account_email: { type: 'string' },
          action: { type: 'string', enum: ['search', 'add'] },
          query: { type: 'string' },
          name: { type: 'string' },
          email: { type: 'string' },
          phone: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'tasks_action',
      description: 'Create or complete a task in Google Tasks.',
      parameters: {
        type: 'object',
        required: ['action'],
        properties: {
          account_email: { type: 'string' },
          action: { type: 'string', enum: ['create', 'complete'] },
          task_id: { type: 'string' },
          title: { type: 'string' },
          notes: { type: 'string' },
          due: { type: 'string', description: 'YYYY-MM-DD' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_ai_campaign_draft',
      description:
        'Create a Meta (Facebook/Instagram) AI Ad Campaign draft via Creator -> Critic -> Policy Validation. Automatically attaches any poster image uploaded in the user message. Saves as Pending Approval (does NOT publish yet).',
      parameters: {
        type: 'object',
        required: ['campaign_goal'],
        properties: {
          campaign_name: { type: 'string' },
          campaign_goal: { type: 'string', description: 'Offer, route, or campaign brief (e.g. Toronto to Delhi cheap flights)' },
          target_region: { type: 'string', description: 'e.g. Ontario, Canada or Brampton & Surrey' },
          daily_budget_cad: { type: 'number', description: 'Daily budget in CAD (default 20)' },
          objective: { type: 'string', enum: ['OUTCOME_LEADS', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT', 'OUTCOME_AWARENESS'] },
          language: { type: 'string', description: 'e.g. English / Hinglish / Punjabi' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'approve_and_publish_campaign',
      description:
        'Publish a previously created AI campaign draft as a PAUSED Meta Ads campaign ONLY after explicit client approval.',
      parameters: {
        type: 'object',
        required: ['task_id', 'approved_by_client'],
        properties: {
          task_id: { type: 'string', description: 'Draft task ID returned by create_ai_campaign_draft' },
          approved_by_client: { type: 'boolean', description: 'Must be true only after explicit user approval' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_and_send_invoice',
      description:
        'Generate a clean PDF invoice for a Guruji Travel client and optionally send it via Email (Gmail PDF attachment) and/or WhatsApp.',
      parameters: {
        type: 'object',
        required: ['client_name', 'items'],
        properties: {
          client_name: { type: 'string' },
          client_email: { type: 'string' },
          client_phone: { type: 'string' },
          currency: { type: 'string', description: 'Default CAD' },
          tax_rate: { type: 'number', description: 'Tax percentage e.g. 0 or 13' },
          due_date: { type: 'string', description: 'YYYY-MM-DD' },
          notes: { type: 'string' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                description: { type: 'string' },
                quantity: { type: 'number' },
                unit_price: { type: 'number' },
                amount: { type: 'number' },
              },
            },
          },
          send_via: {
            type: 'array',
            items: { type: 'string', enum: ['email', 'whatsapp'] },
            description: 'Optional delivery channels: email and/or whatsapp',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_bookings',
      description: 'Read and filter bookings from Supabase (Flights, Visas, Hotels, Holiday Packages).',
      parameters: {
        type: 'object',
        properties: {
          search: { type: 'string' },
          service_type: { type: 'string', enum: ['All', 'Flight', 'Visa', 'Hotel', 'Holiday Package'] },
          booking_status: { type: 'string', enum: ['All', 'Confirmed', 'In Progress', 'Pending Docs', 'Completed', 'Cancelled'] },
          payment_status: { type: 'string', enum: ['All', 'Paid', 'Partial', 'Pending', 'Refunded'] },
          lead_source: { type: 'string', enum: ['All', 'Facebook', 'WhatsApp', 'Instagram', 'Referral', 'Walk-in', 'Website'] },
          limit: { type: 'number' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_booking',
      description: 'Write a new booking entry into the Supabase bookings table.',
      parameters: {
        type: 'object',
        required: ['client_name', 'service_type', 'destination'],
        properties: {
          client_name: { type: 'string' },
          phone: { type: 'string' },
          email: { type: 'string' },
          service_type: { type: 'string', enum: ['Flight', 'Visa', 'Hotel', 'Holiday Package'] },
          origin_city: { type: 'string' },
          destination: { type: 'string' },
          travel_date: { type: 'string' },
          return_date: { type: 'string' },
          airline_or_provider: { type: 'string' },
          lead_source: { type: 'string', enum: ['Facebook', 'WhatsApp', 'Instagram', 'Referral', 'Walk-in', 'Website'] },
          amount_cad: { type: 'number' },
          profit_cad: { type: 'number' },
          payment_status: { type: 'string', enum: ['Paid', 'Partial', 'Pending', 'Refunded'] },
          booking_status: { type: 'string', enum: ['Confirmed', 'In Progress', 'Pending Docs', 'Completed', 'Cancelled'] },
          notes: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_booking',
      description: 'Update an existing booking in Supabase by booking_ref or UUID.',
      parameters: {
        type: 'object',
        required: ['identifier'],
        properties: {
          identifier: { type: 'string' },
          booking_status: { type: 'string', enum: ['Confirmed', 'In Progress', 'Pending Docs', 'Completed', 'Cancelled'] },
          payment_status: { type: 'string', enum: ['Paid', 'Partial', 'Pending', 'Refunded'] },
          amount_cad: { type: 'number' },
          profit_cad: { type: 'number' },
          travel_date: { type: 'string' },
          return_date: { type: 'string' },
          airline_or_provider: { type: 'string' },
          notes: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_leads',
      description: 'Read and filter Facebook, WhatsApp, Instagram, and other leads from Supabase CRM with exact Today vs All-Time date filtering.',
      parameters: {
        type: 'object',
        properties: {
          search: { type: 'string' },
          source: { type: 'string', enum: ['All', 'Facebook', 'WhatsApp', 'Instagram', 'Referral', 'Walk-in', 'Website'] },
          date_range: {
            type: 'string',
            enum: ['today', 'yesterday', '7d', '30d', 'all'],
            description: 'ALWAYS pass "today" when user asks for aaj/today leads, "yesterday" for kal, or "all" for all-time CRM leads.',
          },
          temperature: { type: 'string', enum: ['All', 'Hot', 'Warm', 'Cold'] },
          status: { type: 'string', enum: ['All', 'New', 'Contacted', 'Quoted', 'Converted', 'Lost'] },
          service_interest: { type: 'string', enum: ['All', 'Flight', 'Visa', 'Hotel', 'Holiday Package'] },
          limit: { type: 'number' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_lead',
      description: 'Write a new Facebook, WhatsApp, or direct client lead into Supabase.',
      parameters: {
        type: 'object',
        required: ['client_name'],
        properties: {
          client_name: { type: 'string' },
          phone: { type: 'string' },
          email: { type: 'string' },
          source: { type: 'string', enum: ['Facebook', 'WhatsApp', 'Instagram', 'Referral', 'Walk-in', 'Website'] },
          service_interest: { type: 'string', enum: ['Flight', 'Visa', 'Hotel', 'Holiday Package'] },
          route_or_destination: { type: 'string' },
          travel_month: { type: 'string' },
          budget_cad: { type: 'number' },
          temperature: { type: 'string', enum: ['Hot', 'Warm', 'Cold'] },
          status: { type: 'string', enum: ['New', 'Contacted', 'Quoted', 'Converted', 'Lost'] },
          notes: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_lead',
      description: 'Update an existing lead in Supabase by its UUID.',
      parameters: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
          temperature: { type: 'string', enum: ['Hot', 'Warm', 'Cold'] },
          status: { type: 'string', enum: ['New', 'Contacted', 'Quoted', 'Converted', 'Lost'] },
          budget_cad: { type: 'number' },
          notes: { type: 'string' },
          route_or_destination: { type: 'string' },
          travel_month: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_follow_ups',
      description: 'Read scheduled client follow-ups from Supabase.',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['All', 'Pending', 'Sent', 'Completed', 'Cancelled'] },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'schedule_follow_up',
      description: 'Schedule a new client follow-up into Supabase.',
      parameters: {
        type: 'object',
        required: ['client_name'],
        properties: {
          client_name: { type: 'string' },
          phone: { type: 'string' },
          channel: { type: 'string', enum: ['WhatsApp', 'Call', 'Email'] },
          scheduled_for: { type: 'string' },
          message_draft: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_past_maya_chats',
      description:
        'Search or list past saved MAYA chat conversations stored in Supabase across all previous sessions. Use whenever the user asks about earlier discussions, past decisions, quotes, or previous chats.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Optional keyword, client name, or topic to search across past MAYA chats (leave empty to get most recent past messages)' },
          limit: { type: 'number', description: 'Max matching messages to return (default 15, max 30)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'send_whatsapp_owner_alert',
      description:
        'Send a REAL WhatsApp enquiry alert via Meta Cloud API (using approved template new_travel_enquiry_alert) to the Office WhatsApp (+1 587-306-2221 by default) or a specified WhatsApp number. ALWAYS call search_leads first to verify real lead details (NEVER pass a made-up phone number).',
      parameters: {
        type: 'object',
        required: ['client_name', 'route'],
        properties: {
          to_phone: { type: 'string', description: 'Optional destination WhatsApp number (e.g. +15873062221). Defaults to active office alert WhatsApp number.' },
          client_name: { type: 'string', description: 'Real customer name from Supabase CRM' },
          channel: { type: 'string', description: 'e.g. Instagram DM, Facebook DM, WhatsApp' },
          route: { type: 'string', description: 'Route with IATA codes e.g. YVR -> DEL / ATQ (Round Trip)' },
          travel_month: { type: 'string', description: 'Travel dates or month e.g. Jan-Feb (Flexible)' },
          travellers: { type: 'string', description: 'Passenger count e.g. 2 Adults' },
          contact_phone: { type: 'string', description: 'Customer real phone number ONLY if verified in CRM; otherwise pass "No phone shared yet (DM reply)"' },
          notes: { type: 'string', description: 'Short verified enquiry notes' },
          lead_id: { type: 'string', description: 'Optional Supabase lead UUID' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'send_whatsapp_client_message',
      description:
        'Send a REAL approved WhatsApp greeting/enquiry template (enquiry_thank_you) to a customer who has actually shared their phone number. ALWAYS verify the customer phone via search_leads first; NEVER call with a made-up or missing phone number.',
      parameters: {
        type: 'object',
        required: ['client_name', 'phone'],
        properties: {
          client_name: { type: 'string', description: 'Real customer name' },
          phone: { type: 'string', description: 'Verified real customer phone number with country code' },
          route: { type: 'string', description: 'Route or destination e.g. YVR -> DEL' },
          service_interest: { type: 'string', description: 'Flight, Visa, Hotel, or Holiday Package' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_whatsapp_templates',
      description:
        'List all existing Meta WhatsApp Business Account (WABA) message templates and their live approval statuses (APPROVED, PENDING, REJECTED). Always check this before creating duplicates or sending templates.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: 'Max templates to fetch (default 50)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_whatsapp_template',
      description:
        'Directly submit a new WhatsApp message template to Meta WABA API for approval. Use whenever an owner asks MAYA to create/submit templates for automations (passport request, flight follow-up, visa reminder, invoice reminder, etc.). Provide clean lowercase_snake_case name, UTILITY category, body_text with {{1}}/{{2}} placeholders, and matching example_values.',
      parameters: {
        type: 'object',
        required: ['name', 'body_text'],
        properties: {
          name: { type: 'string', description: 'Unique lowercase_snake_case template name e.g. passport_document_request' },
          category: { type: 'string', enum: ['UTILITY', 'MARKETING', 'AUTHENTICATION'], description: 'Default UTILITY for fastest Meta approval' },
          language: { type: 'string', description: 'Language code, default en_US' },
          body_text: { type: 'string', description: 'Full template body text using {{1}}, {{2}} variables where needed' },
          example_values: {
            type: 'array',
            items: { type: 'string' },
            description: 'Realistic sample values for each {{1}}, {{2}} placeholder in order (required by Meta)',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'send_whatsapp_template',
      description:
        'Send ANY APPROVED Meta WhatsApp template by name to a verified client phone number (works outside the 24-hour customer service window). Always verify the phone via search_leads and template status via list_whatsapp_templates first.',
      parameters: {
        type: 'object',
        required: ['to_phone', 'template_name'],
        properties: {
          to_phone: { type: 'string', description: 'Verified recipient WhatsApp number with country code' },
          template_name: { type: 'string', description: 'Exact APPROVED template name in Meta WABA' },
          params: {
            type: 'array',
            items: { type: 'string' },
            description: 'Ordered values for {{1}}, {{2}}, ... placeholders in the template body',
          },
          language: { type: 'string', description: 'Template language code e.g. en_US or en' },
          client_name: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_maya_memories',
      description:
        'Read MAYA\'s live self-updating long-term memory (verified owner rules, business preferences, client VIP notes, and learned lessons). Use whenever the owner asks "tumhe kya-kya yaad hai?" or before updating/forgetting a rule.',
      parameters: {
        type: 'object',
        properties: {
          scope: { type: 'string', enum: ['owner_rule', 'business', 'chat_lesson'], description: 'Optional filter by memory scope' },
          limit: { type: 'number', description: 'Max memories to return (default 30)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_maya_memory',
      description:
        'Save or update a persistent fact, business rule, or preference in MAYA\'s self-updating living memory. Pass replaces_id to update an existing memory in place.',
      parameters: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string', description: 'Concise, clear rule or fact to remember permanently' },
          scope: { type: 'string', enum: ['owner_rule', 'business'], description: 'Use owner_rule for strict instructions, business for general facts/preferences' },
          category: { type: 'string', enum: ['procedural', 'semantic', 'decision', 'operational'] },
          importance: { type: 'number', description: 'Priority 1-100 (default 85 for owner rules)' },
          replaces_id: { type: 'string', description: 'Optional existing memory ID to update in place' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'forget_maya_memory',
      description:
        'Delete an outdated or cancelled memory/rule from MAYA\'s living memory by its ID (call list_maya_memories first to find the exact ID).',
      parameters: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'Exact memory ID to delete' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'send_whatsapp_text',
      description:
        'Send a REAL free-form WhatsApp text message via Meta Cloud API to Pankaj Ji (+1 780-263-2221 by default, or +1 416-827-4163) or any active WhatsApp contact inside the 24-hour window. NEVER claim a message was sent unless this tool returns sent: true.',
      parameters: {
        type: 'object',
        required: ['message'],
        properties: {
          to_phone: { type: 'string', description: 'Destination WhatsApp number with country code (defaults to active office alert number +17802632221)' },
          message: { type: 'string', description: 'Exact message text to send' },
          client_name: { type: 'string', description: 'Optional recipient label e.g. Pankaj Ji (Office)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_owner_alert_whatsapp',
      description:
        'Save or update the active destination WhatsApp number where all future Facebook & Instagram lead alerts are automatically routed (persisted live in Supabase system_config).',
      parameters: {
        type: 'object',
        required: ['phone'],
        properties: {
          phone: { type: 'string', description: 'Destination WhatsApp number with country code, e.g. +17802632221' },
          label: { type: 'string', description: 'Optional label e.g. Official Office WhatsApp' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'call_owner_phone',
      description:
        'Place a REAL outbound MAYA AI voice phone call via Plivo to Pankaj Ji (+1 780-263-2221 or +1 416-827-4163) or Avadh Ji (+91 8878933778) whenever they ask to talk on a phone call ("call me", "phone par baat karni hai").',
      parameters: {
        type: 'object',
        properties: {
          to_phone: { type: 'string', description: 'Phone number with country code to call (e.g. +14168274163 or +17802632221). Defaults to Pankaj Ji personal/office number.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_live_flights',
      description:
        'Search real live public flight fares via Google Flights (SearchApi/SerpApi) for a route and date. Returns public reference fares ONLY — CANNOT hold seats or create GDS PNRs.',
      parameters: {
        type: 'object',
        required: ['departure', 'arrival', 'outbound_date'],
        properties: {
          departure: { type: 'string', description: 'Departure 3-letter IATA code or city, e.g. YYZ, YVR, YEG' },
          arrival: { type: 'string', description: 'Arrival 3-letter IATA code or city, e.g. AMD, DEL, ATQ' },
          outbound_date: { type: 'string', description: 'Departure date in YYYY-MM-DD format, e.g. 2027-01-07' },
          return_date: { type: 'string', description: 'Optional return date in YYYY-MM-DD format for round-trip' },
          adults: { type: 'number', description: 'Number of adult passengers (default 1)' },
          currency: { type: 'string', description: 'Currency code (default CAD)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'generate_marketing_poster',
      description:
        'Design and generate a modern, agency-grade Instagram/Facebook marketing poster for Guruji Travel (4:5 portrait default, 1:1 square, or 9:16 story), store it at a public HTTPS URL, and optionally send a preview image directly to WhatsApp.',
      parameters: {
        type: 'object',
        required: ['topic', 'headline'],
        properties: {
          topic: { type: 'string', description: 'Campaign or post theme, e.g. Happy New Year 2027 Guruji Travel' },
          occasion: { type: 'string', description: 'Festival, season, or promo occasion' },
          headline: { type: 'string', description: 'Short punchy headline (max 3-5 words), e.g. HAPPY NEW YEAR 2027' },
          subheadline: { type: 'string', description: 'Short clean subheadline (max 6-8 words)' },
          cta_text: { type: 'string', description: 'Footer contact strip, default +1 780-263-2221 | @gurujiinternationaltravel' },
          aspect_ratio: { type: 'string', enum: ['4:5', '1:1', '9:16', '16:9'], description: 'Default 4:5 for Instagram Feed' },
          style_preset: { type: 'string', enum: ['luxury-editorial', 'festive-warm', 'minimal-modern', 'bold-promo'] },
          trend_notes: { type: 'string', description: 'Optional 2027 visual trend notes from search_web' },
          instagram_caption: { type: 'string', description: 'Ready-to-post Instagram caption + hashtags' },
          send_preview_to_whatsapp: { type: 'boolean', description: 'If true, sends the generated poster image directly to owner WhatsApp for approval' },
          preview_to_phone: { type: 'string', description: 'Optional WhatsApp number for preview' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'publish_instagram_post',
      description:
        'Publish an approved poster image and caption directly to Guruji Travel Instagram (@gurujiinternationaltravel) via Meta Graph API v27.0. STRICTLY requires explicit owner approval (approved_by_client: true).',
      parameters: {
        type: 'object',
        required: ['caption', 'approved_by_client'],
        properties: {
          poster_id: { type: 'string', description: 'Poster ID returned by generate_marketing_poster' },
          image_url: { type: 'string', description: 'Optional public HTTPS image URL if not using poster_id' },
          caption: { type: 'string', description: 'Final Instagram caption and hashtags' },
          approved_by_client: { type: 'boolean', description: 'Must be true ONLY after explicit owner approval' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_web',
      description:
        'Search the live internet via Google Search for up-to-date public travel info, visa rules, exchange rates, airline baggage policies, weather, or latest 2026-2027 Instagram design trends.',
      parameters: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string' },
        },
      },
    },
  },
];

const GEMINI_FUNCTION_DECLARATIONS = SUPABASE_TOOLS.map((t) => ({
  name: t.function.name,
  description: t.function.description,
  parameters: t.function.parameters,
}));

async function executeTool(name, args = {}, context = {}) {
  switch (name) {
    case 'get_dashboard_summary': {
      const summary = await db.getDashboardSummary();
      return {
        data: {
          kpis: summary.kpis,
          serviceBreakdown: summary.serviceBreakdown,
          leadSourceBreakdown: summary.leadSourceBreakdown,
        },
        badge: { tool: name, type: 'read', summary: 'Read live KPIs from Supabase' },
      };
    }
    case 'get_meta_ads_performance': {
      const requestedRange = args.range || '30d';
      const mode = requestedRange === 'today' || requestedRange === 'yesterday' ? 'live' : 'cached';
      const cc = await getCommandCentreData({ range: requestedRange, mode });
      return {
        data: {
          dateRange: cc.dateRange?.label || requestedRange,
          sinceDate: cc.dateRange?.sinceDate,
          untilDate: cc.dateRange?.untilDate,
          fromCache: Boolean(cc.cacheMeta?.fromSupabaseCache),
          status: cc.ads?.status,
          summary: cc.ads?.summary,
          campaigns: (cc.ads?.campaigns || []).slice(0, 10),
          topRegions: (cc.ads?.demographics?.regions || []).slice(0, 5),
          topAgeGender: (cc.ads?.demographics?.ageGender || []).slice(0, 5),
          platforms: cc.ads?.demographics?.platforms || [],
          recommendations: cc.ads?.recommendations || [],
        },
        badge: { tool: name, type: 'read', summary: `Read live Meta Ads (${cc.dateRange?.label || requestedRange})` },
      };
    }
    case 'get_business_command_summary': {
      const requestedRange = args.range || 'today';
      const mode = requestedRange === 'today' || requestedRange === 'yesterday' ? 'live' : 'cached';
      const [cc, gw] = await Promise.all([
        getCommandCentreData({ range: requestedRange, mode }).catch((e) => ({ error: e.message })),
        getGoogleWorkspaceOverview().catch((e) => ({ connected: false, error: e.message })),
      ]);
      return {
        data: {
          dateRangeLabel: cc.dateRange?.label || requestedRange,
          sinceDate: cc.dateRange?.sinceDate,
          untilDate: cc.dateRange?.untilDate,
          note: 'All metrics below strictly reflect dateRangeLabel only. CRM leads count and Social messages/comments count are separate metrics — never confuse them.',
          overview: cc.overview,
          metaAds: {
            dateRangeLabel: cc.dateRange?.label || requestedRange,
            status: cc.ads?.status,
            summary: cc.ads?.summary,
            campaigns: (cc.ads?.campaigns || []).slice(0, 6),
            topRegions: (cc.ads?.demographics?.regions || []).slice(0, 5),
          },
          socialMessagesAndCommentsInWindow: cc.communication,
          googleWorkspace: gw.connected
            ? {
                account: gw.activeAccount?.email,
                gmailCalmSummary: gw.services?.gmail?.calmSummary,
                importantEmails: gw.services?.gmail?.importantEmails,
                todayMeetings: gw.services?.calendar?.todayCount,
                overdueTasks: gw.services?.tasks?.overdueCount,
                googleAdsSpend: gw.services?.ads?.totalSpend,
                ga4Visitors: gw.services?.analytics?.visitors,
              }
            : { connected: false, message: gw.message || gw.error },
        },
        badge: {
          tool: name,
          type: 'read',
          summary: `Built full JARVIS business briefing (${cc.dateRange?.label || requestedRange})`,
        },
      };
    }
    case 'reply_all_pending_social': {
      const res = await replyToAllPendingMetaMessages({
        channels: args.channels,
        maxReplies: args.max_replies || 20,
        dryRun: Boolean(args.dry_run),
      });
      return {
        data: res,
        badge: {
          tool: name,
          type: args.dry_run ? 'read' : 'write',
          summary: args.dry_run
            ? `Scanned pending FB/IG messages (${res.pendingFound} pending)`
            : `Replied to ${res.sent}/${res.pendingFound} pending FB/IG comments & DMs`,
        },
      };
    }
    case 'get_google_workspace_briefing': {
      const gw = await getGoogleWorkspaceOverview(args.account_email || '');
      return {
        data: gw,
        badge: {
          tool: name,
          type: 'read',
          summary: gw.connected
            ? `Checked Google Workspace (${gw.activeAccount?.email})`
            : 'Checked Google Workspace (Not connected)',
        },
      };
    }
    case 'gmail_action': {
      const res = await executeGmailAction({
        accountEmail: args.account_email || '',
        action: args.action,
        messageId: args.message_id || '',
        to: args.to || '',
        subject: args.subject || '',
        body: args.body || '',
        approvedByClient: Boolean(args.approved_by_client),
      });
      return {
        data: res,
        badge: {
          tool: name,
          type: args.action === 'read' ? 'read' : 'write',
          summary: `Gmail ${args.action} completed`,
        },
      };
    }
    case 'calendar_action': {
      const res = await executeCalendarAction({
        accountEmail: args.account_email || '',
        action: args.action,
        eventId: args.event_id || '',
        summary: args.summary || '',
        startTime: args.start_time || '',
        endTime: args.end_time || '',
        attendees: args.attendees || [],
        description: args.description || '',
        approvedByClient: Boolean(args.approved_by_client),
      });
      return {
        data: res,
        badge: { tool: name, type: 'write', summary: `Calendar ${args.action} completed` },
      };
    }
    case 'contacts_action': {
      const res = await executeContactsAction({
        accountEmail: args.account_email || '',
        action: args.action,
        query: args.query || '',
        name: args.name || '',
        email: args.email || '',
        phone: args.phone || '',
      });
      return {
        data: res,
        badge: {
          tool: name,
          type: args.action === 'search' ? 'read' : 'write',
          summary: `Google Contacts ${args.action} completed`,
        },
      };
    }
    case 'tasks_action': {
      const res = await executeTasksAction({
        accountEmail: args.account_email || '',
        action: args.action,
        taskId: args.task_id || '',
        title: args.title || '',
        notes: args.notes || '',
        due: args.due || '',
      });
      return {
        data: res,
        badge: { tool: name, type: 'write', summary: `Google Tasks ${args.action} completed` },
      };
    }
    case 'create_ai_campaign_draft': {
      const posterAttachment = (context.attachments || []).find((a) =>
        String(a.mimeType || '').startsWith('image/')
      );
      const rawDataUrl = String(posterAttachment?.dataUrl || '');
      const dataUrlMatch = rawDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      const draft = await generateCampaignDraft({
        goal: args.campaign_goal || args.objective || 'OUTCOME_LEADS',
        offer: args.offer_summary || args.campaign_goal || args.campaign_name || 'Guruji Travel Flight Deals',
        audience: args.target_audience || '',
        regions: args.target_region || 'Ontario, Canada',
        dailyBudgetCad: Number(args.daily_budget_cad) || 20,
        language: args.language || 'English + Hinglish',
        posterName: posterAttachment?.name || null,
        posterMimeType: dataUrlMatch ? dataUrlMatch[1] : posterAttachment?.mimeType || '',
        posterBase64: dataUrlMatch ? dataUrlMatch[2] : '',
      });
      return {
        data: draft,
        badge: {
          tool: name,
          type: 'write',
          summary: `Created AI Campaign draft (${posterAttachment ? 'with poster' : 'copy only'}) — awaiting approval`,
        },
      };
    }
    case 'approve_and_publish_campaign': {
      if (args.approved_by_client !== true) {
        throw new Error('Explicit client approval (approved_by_client: true) is required before publishing any ad.');
      }
      const posterAttachment = (context.attachments || []).find((a) =>
        String(a.mimeType || '').startsWith('image/')
      );
      const res = await publishApprovedCampaignDraft({
        taskId: args.task_id,
        approvedByClient: true,
        approvedByName: 'Pankaj Ji (via MAYA Chat)',
        posterDataUrl: posterAttachment?.dataUrl || null,
      });
      return {
        data: res,
        badge: { tool: name, type: 'write', summary: `Published PAUSED Meta campaign draft` },
      };
    }
    case 'create_and_send_invoice': {
      const invoice = await createInvoice({
        clientName: args.client_name,
        clientEmail: args.client_email || '',
        clientPhone: args.client_phone || '',
        currency: args.currency || 'CAD',
        items: args.items || [],
        taxRate: Number(args.tax_rate || 0),
        dueDate: args.due_date || '',
        notes: args.notes || undefined,
      });
      let delivery = null;
      if (Array.isArray(args.send_via) && args.send_via.length > 0) {
        delivery = await sendInvoice({
          invoiceId: invoice.id,
          channels: args.send_via,
          email: args.client_email || '',
          phone: args.client_phone || '',
        });
      }
      return {
        data: { invoice, delivery },
        badge: {
          tool: name,
          type: 'write',
          summary: `Generated PDF Invoice ${invoice.invoice_number}${delivery ? ` & sent via ${args.send_via.join(', ')}` : ''}`,
        },
      };
    }
    case 'search_bookings': {
      const rows = await db.listBookings({ ...args, limit: args.limit || 20 });
      return {
        data: rows,
        badge: { tool: name, type: 'read', summary: `Read ${rows.length} booking(s) from Supabase` },
      };
    }
    case 'create_booking': {
      const created = await db.createBooking(args);
      return {
        data: created,
        badge: {
          tool: name,
          type: 'write',
          summary: `Added booking ${created.booking_ref} (${created.client_name})`,
        },
      };
    }
    case 'update_booking': {
      const { identifier, ...rest } = args;
      const updated = await db.updateBooking(identifier, rest);
      return {
        data: updated,
        badge: { tool: name, type: 'write', summary: `Updated booking ${updated.booking_ref}` },
      };
    }
    case 'search_leads': {
      const requestedRange = String(args.date_range || 'all').toLowerCase();
      const allRows = await db.listLeads({ ...args, limit: Math.max(Number(args.limit) || 20, 100) });
      let rows = allRows;
      let dateRangeLabel = 'All Time';
      if (['today', 'yesterday', '7d', '30d'].includes(requestedRange)) {
        const dr = resolveDateRange(requestedRange);
        dateRangeLabel = dr.label;
        const startMs = new Date(dr.startIso).getTime();
        const endMs = new Date(dr.endIso).getTime();
        rows = allRows.filter((l) => {
          const t = new Date(l.created_at).getTime();
          return !Number.isNaN(t) && t >= startMs && t <= endMs;
        });
      }
      const sliced = rows.slice(0, args.limit || 20);
      return {
        data: {
          dateRange: dateRangeLabel,
          sourceFilter: args.source || 'All',
          matchingLeadsCount: rows.length,
          allTimeLeadsCountForSameFilter: allRows.length,
          leads: sliced,
        },
        badge: {
          tool: name,
          type: 'read',
          summary: `Read ${rows.length} lead(s) from Supabase (${dateRangeLabel})`,
        },
      };
    }
    case 'create_lead': {
      const created = await db.createLead(args);
      return {
        data: created,
        badge: { tool: name, type: 'write', summary: `Added ${created.source} lead: ${created.client_name}` },
      };
    }
    case 'update_lead': {
      const { id, ...rest } = args;
      const updated = await db.updateLead(id, rest);
      return {
        data: updated,
        badge: { tool: name, type: 'write', summary: `Updated lead: ${updated.client_name}` },
      };
    }
    case 'list_follow_ups': {
      if (!supabase) return { data: [], badge: { tool: name, type: 'read', summary: 'No Supabase connection' } };
      let q = supabase.from('follow_ups').select('*').order('scheduled_for', { ascending: true }).limit(25);
      if (args.status && args.status !== 'All') q = q.eq('status', args.status);
      const { data, error } = await q;
      if (error) throw error;
      return {
        data: data || [],
        badge: { tool: name, type: 'read', summary: `Read ${(data || []).length} follow-up(s) from Supabase` },
      };
    }
    case 'schedule_follow_up': {
      if (!supabase) throw new Error('Supabase is not configured.');
      let leadId = null;
      const { data: matched } = await supabase
        .from('leads')
        .select('id')
        .ilike('client_name', `%${args.client_name}%`)
        .limit(1);
      if (matched && matched[0]?.id) {
        leadId = matched[0].id;
      } else {
        const { data: created } = await supabase
          .from('leads')
          .insert({
            client_name: args.client_name,
            phone: args.phone || null,
            source: 'WhatsApp',
            service_interest: 'Flight',
            temperature: 'Warm',
            status: 'New',
          })
          .select('id')
          .single();
        leadId = created?.id || null;
      }
      const scheduledFor = args.scheduled_for || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const safeChannel = ['WhatsApp', 'Call', 'Email'].includes(args.channel) ? args.channel : 'WhatsApp';
      const payload = {
        lead_id: leadId,
        client_name: args.client_name,
        phone: args.phone || null,
        channel: safeChannel,
        due_date: scheduledFor.slice(0, 10),
        next_action: (args.message_draft || `${safeChannel} follow-up with ${args.client_name}`).slice(0, 240),
        scheduled_for: scheduledFor,
        message_draft: args.message_draft || null,
        status: 'scheduled',
      };
      const { data, error } = await supabase.from('follow_ups').insert(payload).select('*').single();
      if (error) throw error;
      return {
        data,
        badge: { tool: name, type: 'write', summary: `Scheduled ${payload.channel} follow-up: ${payload.client_name}` },
      };
    }
    case 'search_past_maya_chats': {
      const matches = await db.searchPastChatMessages(args.query || '', args.limit || 15);
      return {
        data: { query: args.query || '(recent)', count: matches.length, messages: matches },
        badge: {
          tool: name,
          type: 'read',
          summary: `Searched past MAYA chats (${matches.length} match${matches.length === 1 ? '' : 'es'})`,
        },
      };
    }
    case 'send_whatsapp_owner_alert': {
      const res = await sendOwnerLeadAlert({
        leadId: args.lead_id || null,
        clientName: args.client_name || 'New Client',
        channel: args.channel || 'Social DM',
        route: args.route || '',
        travelMonth: args.travel_month || 'Flexible / TBD',
        travellers: args.travellers || 'TBD',
        phone: args.contact_phone || 'No phone shared yet (DM reply)',
        notes: args.notes || 'Please check best available fares',
        toPhone: args.to_phone || '',
        forceSend: true,
      });
      return {
        data: res,
        badge: {
          tool: name,
          type: 'write',
          summary: res.sent
            ? `Sent WhatsApp alert to ${res.toPhone} (${res.status})`
            : `WhatsApp alert failed (${res.reason || res.status})`,
        },
      };
    }
    case 'send_whatsapp_client_message': {
      const res = await sendWhatsAppHello({
        clientName: args.client_name || 'there',
        phone: args.phone || '',
        route: args.route || '',
        serviceInterest: args.service_interest || 'Flight',
      });
      return {
        data: res,
        badge: {
          tool: name,
          type: 'write',
          summary: res.sent
            ? `Sent WhatsApp greeting to ${args.client_name} (${args.phone})`
            : `Client WhatsApp status: ${res.status}${res.reason ? ` (${res.reason})` : ''}`,
        },
      };
    }
    case 'list_whatsapp_templates': {
      const res = await listWhatsAppTemplates(args.limit || 50);
      return {
        data: res,
        badge: {
          tool: name,
          type: 'read',
          summary: `Checked ${res.templates.length} Meta WhatsApp template(s)`,
        },
      };
    }
    case 'create_whatsapp_template': {
      const res = await createWhatsAppTemplate({
        name: args.name,
        category: args.category || 'UTILITY',
        language: args.language || 'en_US',
        bodyText: args.body_text,
        exampleValues: args.example_values || [],
      });
      return {
        data: res,
        badge: {
          tool: name,
          type: 'write',
          summary: `Submitted WhatsApp template "${res.name}" to Meta (${res.status})`,
        },
      };
    }
    case 'send_whatsapp_template': {
      const sent = await sendWhatsAppTemplate(
        args.to_phone,
        args.template_name,
        args.params || [],
        args.language || 'en_US'
      );
      if (supabase) {
        try {
          await supabase.from('whatsapp_messages').insert({
            wa_message_id: sent?.messages?.[0]?.id || null,
            phone_number: args.to_phone,
            client_name: args.client_name || null,
            direction: 'Outbound',
            message_text: `[Template: ${args.template_name}] ${(args.params || []).join(' | ')}`,
            replied_by_maya: true,
            delivery_status: 'Sent',
          });
        } catch {
          // non-blocking
        }
      }
      return {
        data: { ok: true, sent: true, toPhone: args.to_phone, templateName: args.template_name, result: sent },
        badge: {
          tool: name,
          type: 'write',
          summary: `Sent WhatsApp template "${args.template_name}" to ${args.to_phone}`,
        },
      };
    }
    case 'list_maya_memories': {
      const rows = await listMemories({ scope: args.scope || null, limit: args.limit || 30 });
      return {
        data: { count: rows.length, memories: rows.map((m) => ({ id: m.id, scope: m.scope, category: m.category, text: m.text, importance: m.importance, verified: m.verified, updated_at: m.updated_at })) },
        badge: { tool: name, type: 'read', summary: `Read ${rows.length} saved MAYA living memory item(s)` },
      };
    }
    case 'save_maya_memory': {
      const saved = args.replaces_id
        ? await updateMemory(args.replaces_id, {
            text: args.text,
            scope: args.scope || 'owner_rule',
            category: args.category || 'procedural',
            importance: args.importance || 85,
            verified: (args.scope || 'owner_rule') === 'owner_rule',
            source: 'owner_explicit',
          })
        : await writeMemory({
            text: args.text,
            scope: args.scope || 'owner_rule',
            category: args.category || 'procedural',
            importance: args.importance || 85,
            verified: (args.scope || 'owner_rule') === 'owner_rule',
            source: 'owner_explicit',
          });
      return {
        data: { ok: Boolean(saved), memory: saved },
        badge: { tool: name, type: 'write', summary: args.replaces_id ? 'Updated MAYA living memory' : 'Saved new MAYA living memory' },
      };
    }
    case 'forget_maya_memory': {
      const res = await deleteMemory(args.id);
      return {
        data: res,
        badge: { tool: name, type: 'write', summary: res.deleted ? `Removed MAYA memory ${args.id}` : `Memory ${args.id} not found` },
      };
    }
    case 'send_whatsapp_text': {
      const res = await sendWhatsAppDirectText({
        toPhone: args.to_phone || '',
        message: args.message || '',
        clientName: args.client_name || 'Pankaj Ji (Office)',
      });
      return {
        data: res,
        badge: {
          tool: name,
          type: 'write',
          summary: res.sent
            ? `Sent WhatsApp text to ${res.toPhone}`
            : `WhatsApp text failed (${res.reason || res.status})`,
        },
      };
    }
    case 'set_owner_alert_whatsapp': {
      const digits = String(args.phone || '').replace(/\D/g, '');
      if (digits.length < 10) {
        throw new Error('Please provide a valid WhatsApp number with country code (e.g. +15873062221).');
      }
      const normalized = `+${digits}`;
      await writeMemory({
        category: 'procedural',
        scope: 'system_config',
        text: `owner_alert_whatsapp: ${normalized}${args.label ? ` (${args.label})` : ''}`,
        source: 'Owner WhatsApp / MAYA Chat',
        importance: 100,
        verified: true,
      });
      const activeNow = await getActiveOwnerAlertNumber();
      return {
        data: { ok: true, savedPhone: normalized, activeOwnerAlertNumber: activeNow },
        badge: {
          tool: name,
          type: 'write',
          summary: `Updated live lead-alert WhatsApp to ${normalized}`,
        },
      };
    }
    case 'call_owner_phone': {
      const target = args.to_phone || config.officeAlertWhatsAppNumber || config.ownerWhatsAppNumber || '+17802632221';
      const res = await initiateOutboundPlivoCall({ toPhone: target });
      return {
        data: res,
        badge: {
          tool: name,
          type: 'write',
          summary: res.ok
            ? `Initiated MAYA voice call to ${res.to}`
            : `Voice call failed (${res.error})`,
        },
      };
    }
    case 'search_live_flights': {
      const result = await searchCheapestFlights({
        departure: args.departure,
        arrival: args.arrival,
        outboundDate: args.outbound_date,
        returnDate: args.return_date || '',
        adults: args.adults || 1,
        currency: args.currency || 'CAD',
      });
      return {
        data: {
          ...result,
          disclaimer: 'Public Google Flights reference fares only. MAYA has NO GDS/airline PNR hold access.',
        },
        badge: {
          tool: name,
          type: 'read',
          summary: result.ok
            ? `Checked Google Flights: ${result.route} (${result.outboundDate})`
            : `Flight search unavailable (${result.error})`,
        },
      };
    }
    case 'generate_marketing_poster': {
      const res = await generateMarketingPoster({
        topic: args.topic,
        occasion: args.occasion || args.topic,
        headline: args.headline,
        subheadline: args.subheadline || '',
        ctaText: args.cta_text || '',
        aspectRatio: args.aspect_ratio || '4:5',
        stylePreset: args.style_preset || 'luxury-editorial',
        trendNotes: args.trend_notes || '',
        instagramCaption: args.instagram_caption || '',
        sendPreviewToWhatsApp: Boolean(args.send_preview_to_whatsapp),
        previewToPhone: args.preview_to_phone || '',
      });
      return {
        data: res,
        badge: {
          tool: name,
          type: 'write',
          summary: res.ok
            ? `Designed poster ${res.posterId} (${res.modelUsed})`
            : res.needsBilling
            ? 'Poster brief ready (Gemini Image billing required)'
            : 'Poster generation failed',
        },
      };
    }
    case 'publish_instagram_post': {
      const res = await publishInstagramPost({
        posterId: args.poster_id || '',
        imageUrl: args.image_url || '',
        caption: args.caption || '',
        approvedByClient: Boolean(args.approved_by_client),
      });
      return {
        data: res,
        badge: {
          tool: name,
          type: 'write',
          summary: `Published Instagram post to ${res.account}`,
        },
      };
    }
    case 'search_web': {
      const result = await runLiveWebSearch(args.query);
      return {
        data: result,
        badge: { tool: name, type: 'read', summary: `Searched Google: ${String(args.query || '').slice(0, 36)}` },
      };
    }
    default:
      throw new Error(`Unsupported tool: ${name}`);
  }
}

async function runLiveWebSearch(query) {
  if (!isGeminiConfigured) {
    return { error: 'GEMINI_API_KEY is required in .env for Google Search grounding.' };
  }
  const model = config.geminiModel || 'gemini-3.5-flash-lite';
  const key = encodeURIComponent(config.geminiApiKey);
  const endpoints = config.geminiApiKey.startsWith('AQ.')
    ? [
        `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${key}`,
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
      ]
    : [
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
        `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${key}`,
      ];

  const payload = {
    contents: [{ role: 'user', parts: [{ text: `Search the live web and provide concise, accurate, up-to-date facts for: ${query}` }] }],
    tools: [{ googleSearch: {} }],
    generationConfig: { temperature: 0.2 },
  };

  for (const url of endpoints) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = await res.json();
      const cand = data.candidates?.[0];
      const text = (cand?.content?.parts || []).filter((p) => p.text).map((p) => p.text).join('\n').trim();
      const chunks = cand?.groundingMetadata?.groundingChunks || [];
      const sources = chunks
        .map((c) => c.web)
        .filter(Boolean)
        .slice(0, 4)
        .map((w) => ({ title: w.title, url: w.uri }));
      return { answer: text || 'No live web summary found.', sources };
    }
  }
  throw new Error('Live Google Search request failed.');
}

function buildAttachmentPromptSuffix(attachments = []) {
  if (!Array.isArray(attachments) || attachments.length === 0) return '';
  const notes = attachments.map((a, idx) => {
    const info = `File ${idx + 1}: ${a.name || 'attachment'} (${a.mimeType || 'unknown'}, ${Math.round((a.size || 0) / 1024)} KB)`;
    if (a.textContent) {
      return `${info}\nExtracted Content:\n${String(a.textContent).slice(0, 6000)}`;
    }
    return `${info} [Attached binary/image ready for inspection or campaign poster use]`;
  });
  return `\n\n--- ATTACHED FILES ---\n${notes.join('\n\n')}`;
}

let resolvedMetaModel = config.metaAiModel;

async function discoverMetaModel() {
  try {
    const res = await fetch(`${config.metaAiBaseUrl}/models`, {
      headers: { Authorization: `Bearer ${config.metaAiApiKey}` },
    });
    if (!res.ok) return null;
    const json = await res.json();
    const list = Array.isArray(json.data) ? json.data.map((m) => m.id) : [];
    const preferred = ['muse-spark-1.3', 'muse-ember-1.1', 'muse-wonder-1.0', 'muse-spark-1.2', 'muse-ember-1.0'];
    for (const p of preferred) {
      if (list.includes(p)) return p;
    }
    return list[0] || null;
  } catch {
    return null;
  }
}

async function runMetaAIAgent(historyMessages, userMessage, attachments = []) {
  const fullUserText = userMessage + buildAttachmentPromptSuffix(attachments);
  const [{ promptSection }, lessonsBlock] = await Promise.all([
    buildDynamicSkillPrompt(userMessage),
    getActiveChatLessonsBlock().catch(() => ''),
  ]);
  const todayInfo = resolveDateRange('today');
  const dynamicSystemPrompt = `${SYSTEM_PROMPT}\n\nCURRENT DATE CONTEXT: Today is ${todayInfo.sinceDate} (${todayInfo.timezone}).${promptSection}${lessonsBlock}`;
  const imageAttachments = attachments.filter(
    (a) => String(a.mimeType || '').startsWith('image/') && String(a.dataUrl || '').startsWith('data:image/')
  );

  const userContent =
    imageAttachments.length > 0
      ? [
          { type: 'text', text: fullUserText },
          ...imageAttachments.slice(0, 3).map((img) => ({
            type: 'image_url',
            image_url: { url: img.dataUrl },
          })),
        ]
      : fullUserText;

  const messages = [
    { role: 'system', content: dynamicSystemPrompt },
    ...historyMessages.slice(-14).map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: userContent },
  ];

  const actions = [];
  const executedTools = [];
  const toolOutputs = [];
  let mutated = false;

  const callMeta = async () => {
    const sendReq = (modelId) =>
      fetch(`${config.metaAiBaseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.metaAiApiKey}`,
        },
        body: JSON.stringify({
          model: modelId,
          messages,
          tools: SUPABASE_TOOLS,
          tool_choice: 'auto',
          temperature: 0.15,
        }),
      });

    let response = await sendReq(resolvedMetaModel);
    if (response.status === 403 || response.status === 404) {
      const fallback = await discoverMetaModel();
      if (fallback && fallback !== resolvedMetaModel) {
        resolvedMetaModel = fallback;
        response = await sendReq(resolvedMetaModel);
      }
    }
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Meta AI (${response.status}): ${errText.slice(0, 240)}`);
    }
    return response.json();
  };

  for (let step = 0; step < 5; step++) {
    const completion = await callMeta();
    const choice = completion.choices?.[0]?.message;
    if (!choice) throw new Error('Empty response from Meta AI API');
    messages.push(choice);

    if (!choice.tool_calls || choice.tool_calls.length === 0) {
      const layer1 = verifyAndSanitizeMayaReply(choice.content || 'Done! Everything is updated.', {
        userMessage,
        historyMessages,
        executedTools,
        toolOutputs,
      });
      const layer2 = await verifyReplyWithSecondAI(layer1.reply, {
        userMessage,
        executedTools,
        toolOutputs,
      });
      const finalReply = appendVerifiedActionReceipt(layer2.reply, executedTools);
      void autoExtractAndUpdateMemory({ userMessage, mayaReply: finalReply, source: 'owner_chat' });
      return {
        reply: finalReply,
        actions,
        mutated,
      };
    }

    for (const toolCall of choice.tool_calls) {
      const fnName = toolCall.function?.name;
      let fnArgs = {};
      try {
        fnArgs = toolCall.function?.arguments ? JSON.parse(toolCall.function.arguments) : {};
      } catch {
        fnArgs = {};
      }

      try {
        const result = await executeTool(fnName, fnArgs, { attachments });
        actions.push(result.badge);
        executedTools.push({
          name: fnName,
          action: fnArgs.action,
          ok: result.data?.ok !== false,
          sent: result.data?.sent === true,
        });
        toolOutputs.push(result.data);
        if (result.badge.type === 'write') mutated = true;
        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          name: fnName,
          content: JSON.stringify(result.data),
        });
      } catch (err) {
        executedTools.push({ name: fnName, action: fnArgs.action, ok: false, sent: false });
        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          name: fnName,
          content: JSON.stringify({ error: err.message }),
        });
      }
    }
  }

  return {
    reply: 'All requested operations are completed. Let me know if you need anything else!',
    actions,
    mutated,
  };
}

const geminiModelCooldownUntil = new Map();
const GEMINI_COOLDOWN_MS = 10 * 60 * 1000; // 10 min cooldown on 429/503/404

async function callGeminiNative(contents, systemPromptText = SYSTEM_PROMPT) {
  const key = encodeURIComponent(config.geminiApiKey);
  const cascade = Array.from(
    new Set([
      config.geminiAgentModel || 'gemini-2.5-flash',
      ...(Array.isArray(config.geminiAgentFallbackModels)
        ? config.geminiAgentFallbackModels
        : ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-helium', 'gemini-4-hydrogen']),
    ])
  ).filter(Boolean);

  const now = Date.now();
  const activeModels = cascade.filter((m) => (geminiModelCooldownUntil.get(m) || 0) <= now);
  const modelsToTry = activeModels.length > 0 ? activeModels : cascade;

  const payload = {
    systemInstruction: { parts: [{ text: systemPromptText }] },
    contents,
    tools: [{ functionDeclarations: GEMINI_FUNCTION_DECLARATIONS }],
    generationConfig: { temperature: 0.15 },
  };

  let lastError = 'Gemini request failed';
  for (const model of modelsToTry) {
    const endpoints = config.geminiApiKey.startsWith('AQ.')
      ? [
          `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${key}`,
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
        ]
      : [
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
          `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${key}`,
        ];

    for (const url of endpoints) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        if (res.ok) return res.json();
        const txt = await res.text();
        lastError = `Gemini API [${model}] (${res.status}): ${txt.slice(0, 220)}`;
        if (res.status === 429 || res.status === 503 || res.status === 404) {
          geminiModelCooldownUntil.set(model, Date.now() + GEMINI_COOLDOWN_MS);
          break; // try next model in cascade immediately
        }
      } catch (err) {
        lastError = `Gemini API [${model}] timeout/error: ${err.message}`;
        geminiModelCooldownUntil.set(model, Date.now() + GEMINI_COOLDOWN_MS);
        break;
      } finally {
        clearTimeout(timer);
      }
    }
  }
  throw new Error(lastError);
}

async function runGeminiFallbackAgent(historyMessages, userMessage, attachments = []) {
  const [{ promptSection }, lessonsBlock] = await Promise.all([
    buildDynamicSkillPrompt(userMessage),
    getActiveChatLessonsBlock().catch(() => ''),
  ]);
  const todayInfo = resolveDateRange('today');
  const dynamicSystemPrompt = `${SYSTEM_PROMPT}\n\nCURRENT DATE CONTEXT: Today is ${todayInfo.sinceDate} (${todayInfo.timezone}).${promptSection}${lessonsBlock}`;
  const userParts = [{ text: userMessage + buildAttachmentPromptSuffix(attachments) }];
  for (const att of attachments.slice(0, 3)) {
    if (
      String(att.dataUrl || '').includes(';base64,') &&
      (String(att.mimeType || '').startsWith('image/') || att.mimeType === 'application/pdf')
    ) {
      const base64Data = att.dataUrl.split(';base64,')[1];
      if (base64Data) {
        userParts.push({
          inlineData: { mimeType: att.mimeType, data: base64Data },
        });
      }
    }
  }

  const contents = [
    ...historyMessages.slice(-14).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: userParts },
  ];

  const actions = [];
  const executedTools = [];
  const toolOutputs = [];
  let mutated = false;

  for (let step = 0; step < 5; step++) {
    const data = await callGeminiNative(contents, dynamicSystemPrompt);
    const candidate = data.candidates?.[0]?.content;
    if (!candidate?.parts?.length) {
      throw new Error('Empty response from Gemini fallback API');
    }

    contents.push(candidate);

    const functionCalls = candidate.parts.filter((p) => p.functionCall).map((p) => p.functionCall);
    if (functionCalls.length === 0) {
      const replyText = candidate.parts
        .filter((p) => p.text)
        .map((p) => p.text)
        .join('\n')
        .trim();
      const layer1 = verifyAndSanitizeMayaReply(replyText || 'Done! Everything is updated.', {
        userMessage,
        historyMessages,
        executedTools,
        toolOutputs,
      });
      const layer2 = await verifyReplyWithSecondAI(layer1.reply, {
        userMessage,
        executedTools,
        toolOutputs,
      });
      const finalReply = appendVerifiedActionReceipt(layer2.reply, executedTools);
      void autoExtractAndUpdateMemory({ userMessage, mayaReply: finalReply, source: 'owner_chat' });
      return {
        reply: finalReply,
        actions,
        mutated,
      };
    }

    const responseParts = [];
    for (const fc of functionCalls) {
      try {
        const result = await executeTool(fc.name, fc.args || {}, { attachments });
        actions.push(result.badge);
        executedTools.push({
          name: fc.name,
          action: fc.args?.action,
          ok: result.data?.ok !== false,
          sent: result.data?.sent === true,
        });
        toolOutputs.push(result.data);
        if (result.badge.type === 'write') mutated = true;
        responseParts.push({
          functionResponse: {
            name: fc.name,
            response: { result: result.data },
          },
        });
      } catch (err) {
        executedTools.push({ name: fc.name, action: fc.args?.action, ok: false, sent: false });
        responseParts.push({
          functionResponse: {
            name: fc.name,
            response: { error: err.message },
          },
        });
      }
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  return {
    reply: 'All requested operations are completed via Gemini. Anything else I can help with?',
    actions,
    mutated,
  };
}

async function runLocalDemoAssistant() {
  const res = await executeTool('get_dashboard_summary');
  const k = res.data.kpis;
  return {
    reply: `Here is your live Guruji Travel summary:\n\n- **Total Revenue:** $${k.totalRevenue.toLocaleString()} CAD\n- **Net Profit:** $${k.totalProfit.toLocaleString()} CAD\n- **Active Bookings:** ${k.totalBookings} (${k.pendingVisas} pending visa files)\n- **Leads:** ${k.totalLeads} total (${k.fbLeads} Facebook, ${k.waLeads} WhatsApp, ${k.newLeads} New)\n\n*(Add \`META_AI_API_KEY\` or \`GEMINI_API_KEY\` in \`.env\` to enable full conversational AI.)*`,
    actions: [res.badge],
    mutated: false,
  };
}

export async function runAIAssistant(historyMessages, userMessage, attachments = []) {
  if (!isMetaAIConfigured && !isGeminiConfigured) {
    return runLocalDemoAssistant();
  }

  // Primary Brain: Google Gemini 2.5 Flash (stronger tool-calling + lower hallucination)
  // Independent 2nd-Pass Fact-Checker + Fallback: Meta AI (muse-spark-1.3)
  if (isGeminiConfigured) {
    try {
      return await runGeminiFallbackAgent(historyMessages, userMessage, attachments);
    } catch (geminiErr) {
      if (isMetaAIConfigured) {
        console.warn(`Gemini (${config.geminiAgentModel}) unavailable (${geminiErr.message}) -> Falling back to Meta AI`);
        return await runMetaAIAgent(historyMessages, userMessage, attachments);
      }
      throw geminiErr;
    }
  }

  return runMetaAIAgent(historyMessages, userMessage, attachments);
}
