import { config } from '../config.js';
import { db, supabase } from '../supabaseClient.js';
import { getCommandCentreData } from './commandCentre.js';
import { agentStore, DEFAULT_CLIENT_ID } from './agentStore.js';
import { hasScope } from './agentAuth.js';
import {
  generateMarketingPoster,
  getStoredPosterById,
  listStoredPosters,
  sendWhatsAppImagePreview,
  sendWhatsAppMediaById,
  sendWhatsAppMediaTemplate,
  uploadWhatsAppMediaBytes,
} from './posterStudio.js';
import { sendWhatsAppText } from '../routes/whatsapp.js';
import { cancelPendingLeadFollowups, computeNextRunIso, executeScheduledJob } from './agentScheduler.js';
import {
  checkWhatsApp24hWindow,
  claimReplySlot,
  computeWhatsAppIdempotencyKey,
  fetchStoredFlightQuote,
  getIdempotentWhatsAppSend,
  getMessageDeliveryStatus,
  listRecentWebhookEvents,
  recordIdempotentWhatsAppSend,
  recordMessageDeliveryStatus,
  searchAndStoreLiveFlights,
} from './replyCoordinator.js';
import {
  createWhatsAppTemplate,
  getWhatsAppPricingAnalytics,
  getWhatsAppTemplateStatus,
  listWhatsAppTemplates,
} from './whatsappMetaService.js';
import {
  cancelScheduledPost,
  createScheduledPost,
  listScheduledPosts,
  updateScheduledPost,
} from './contentCalendarService.js';
import { getGrowthInsights } from './growthInsightsService.js';

export const AGENT_TOOL_DEFINITIONS = [
  // ===================== READ TOOLS (scope: read) =====================
  {
    name: 'get_business_profile',
    scope: 'read',
    description:
      'Retrieve the client business profile, brand guidelines, services, products, verified offers, local timezone, and owner contact metadata.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_customer_enquiries',
    scope: 'read',
    description: 'Read customer enquiries and CRM leads with optional source, status, temperature, or search filters.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        source: { type: 'string', enum: ['All', 'WhatsApp', 'Facebook', 'Instagram', 'Referral', 'Walk-in', 'Website'] },
        status: { type: 'string', enum: ['All', 'New', 'Contacted', 'Quoted', 'Converted', 'Lost'] },
        limit: { type: 'number', default: 20 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_crm_bookings',
    scope: 'read',
    description: 'Read confirmed/pending bookings and revenue KPIs from the CRM database.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string' },
        service_type: { type: 'string', enum: ['All', 'Flight', 'Visa', 'Hotel', 'Holiday Package'] },
        limit: { type: 'number', default: 20 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_conversation_summaries',
    scope: 'read',
    description: 'Retrieve recent client chat & conversation summaries (scoped and redacted).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'number', default: 15 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_campaign_analytics',
    scope: 'read',
    description: 'Read Meta Ads and business command analytics (spend, leads, CTR, CPL, top regions) for a date range.',
    inputSchema: {
      type: 'object',
      properties: {
        range: { type: 'string', enum: ['today', 'yesterday', '7d', '30d'], default: '7d' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_business_memory',
    scope: 'read',
    description:
      'Retrieve relevant client-isolated business memory: verified facts, preferences, approved instructions, decision logs, and tasks. Unverified entries are explicitly flagged verified=false.',
    inputSchema: {
      type: 'object',
      properties: {
        memory_type: {
          type: 'string',
          enum: ['all', 'fact', 'preference', 'approved_instruction', 'decision_log', 'task'],
          default: 'all',
        },
        query: { type: 'string' },
        verified_only: { type: 'boolean', default: false },
        limit: { type: 'number', default: 25 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_scheduled_jobs',
    scope: 'read',
    description: 'List durable scheduled jobs, local timezones, last run status, and retry counters for this client.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_content_history',
    scope: 'read',
    description: 'List social media drafts, generated poster assets, website content drafts, and reports.',
    inputSchema: {
      type: 'object',
      properties: {
        draft_type: {
          type: 'string',
          enum: ['all', 'social_poster', 'social_caption', 'website_content', 'report', 'ad_copy'],
          default: 'all',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_approvals',
    scope: 'read',
    description: 'List pending or resolved owner approvals for publishing, ad spend, or sensitive actions.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['all', 'pending', 'approved', 'rejected', 'overridden', 'executed'], default: 'all' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_recent_messages',
    scope: 'read',
    description:
      'Retrieve recent incoming/outgoing messages across WhatsApp, Facebook, and Instagram (including real-time webhook events).',
    inputSchema: {
      type: 'object',
      properties: {
        channel: { type: 'string', enum: ['all', 'whatsapp', 'facebook', 'instagram'], default: 'all' },
        limit: { type: 'number', default: 25 },
        since: { type: 'string', description: 'Optional ISO-8601 timestamp filter (e.g. 2027-01-01T00:00:00Z)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_facebook_comments',
    scope: 'read',
    description: 'Retrieve recent Facebook Page comments and enquiry threads from live Meta Graph API and webhook logs.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', default: 25 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_instagram_dms',
    scope: 'read',
    description: 'Retrieve recent Instagram Direct Messages from live Meta Graph API, CRM logs, and real-time webhook events.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', default: 25 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_conversation_history',
    scope: 'read',
    description:
      'Retrieve full chronological conversation history for a conversation_id (supports phone number, wa:<digits>, lead:<id>, ig:<id>, fb:<id>, or chat session ID).',
    inputSchema: {
      type: 'object',
      required: ['conversation_id'],
      properties: {
        conversation_id: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_message_delivery_status',
    scope: 'read',
    description: 'Check actual WhatsApp Cloud API delivery status (sent, delivered, read, failed) by message_id.',
    inputSchema: {
      type: 'object',
      required: ['message_id'],
      properties: {
        message_id: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_live_flights',
    scope: 'read',
    description:
      'Search live flight options via configured flight/GDS API and save a traceable quote_id. Never invents or estimates fares when live API is unavailable.',
    inputSchema: {
      type: 'object',
      required: ['origin', 'destination'],
      properties: {
        origin: { type: 'string', description: 'IATA airport code (e.g. YYZ, YEG, DEL)' },
        destination: { type: 'string', description: 'IATA airport code (e.g. DEL, ATQ, GVA)' },
        dates: {
          type: 'object',
          properties: {
            departure_date: { type: 'string', description: 'YYYY-MM-DD' },
            return_date: { type: 'string', description: 'Optional YYYY-MM-DD for round-trip' },
          },
        },
        passengers: { type: 'number', default: 1 },
        cabin: { type: 'string', enum: ['economy', 'premium_economy', 'business', 'first'], default: 'economy' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_flight_quote',
    scope: 'read',
    description: 'Retrieve a saved flight quote record by quote_id with exact timestamp, status, and verified fare rows.',
    inputSchema: {
      type: 'object',
      required: ['quote_id'],
      properties: {
        quote_id: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_ad_campaign_details',
    scope: 'read',
    description: 'Retrieve detailed Meta Ads campaign performance, status, spend, leads, CPL, and CTR by campaign_id.',
    inputSchema: {
      type: 'object',
      required: ['campaign_id'],
      properties: {
        campaign_id: { type: 'string' },
      },
      additionalProperties: false,
    },
  },

  // ===================== WRITE TOOLS (scope: write) =====================
  {
    name: 'upsert_crm_lead',
    scope: 'write',
    description: 'Create a new CRM lead or update an existing lead by id.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Provide existing lead UUID to update; omit to create new lead' },
        client_name: { type: 'string' },
        phone: { type: 'string' },
        email: { type: 'string' },
        source: { type: 'string', enum: ['WhatsApp', 'Facebook', 'Instagram', 'Referral', 'Walk-in', 'Website'] },
        service_interest: { type: 'string', enum: ['Flight', 'Visa', 'Hotel', 'Holiday Package'] },
        route_or_destination: { type: 'string' },
        travel_month: { type: 'string' },
        budget_cad: { type: 'number' },
        temperature: { type: 'string', enum: ['Hot', 'Warm', 'Cold'] },
        status: { type: 'string', enum: ['New', 'Contacted', 'Quoted', 'Converted', 'Lost'] },
        notes: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'add_crm_note',
    scope: 'write',
    description: 'Append a timestamped note to an existing CRM lead.',
    inputSchema: {
      type: 'object',
      required: ['lead_id', 'note'],
      properties: {
        lead_id: { type: 'string' },
        note: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'save_business_memory',
    scope: 'write',
    description:
      'Store a client-isolated memory item (fact, preference, approved_instruction, decision_log, or task). Agent-created facts default to verified=false until owner-verified.',
    inputSchema: {
      type: 'object',
      required: ['memory_type', 'title', 'content'],
      properties: {
        memory_type: { type: 'string', enum: ['fact', 'preference', 'approved_instruction', 'decision_log', 'task'] },
        title: { type: 'string' },
        content: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        importance: { type: 'number', default: 70 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_content_draft',
    scope: 'write',
    description:
      'Create a social media draft, website content draft, ad copy draft, or executive report. Always saved as draft/pending_approval (never published without approval).',
    inputSchema: {
      type: 'object',
      required: ['draft_type', 'title', 'body'],
      properties: {
        draft_type: { type: 'string', enum: ['social_poster', 'social_caption', 'website_content', 'report', 'ad_copy'] },
        title: { type: 'string' },
        body: { type: 'string' },
        hashtags: { type: 'string' },
        request_approval: { type: 'boolean', default: true },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'generate_and_store_poster_asset',
    scope: 'write',
    description:
      'Generate a branded marketing poster with caption & hashtags, store the asset, save to Creative Studio, and queue for mandatory owner approval (never auto-publishes).',
    inputSchema: {
      type: 'object',
      required: ['topic', 'headline', 'caption'],
      properties: {
        topic: { type: 'string' },
        headline: { type: 'string' },
        subheadline: { type: 'string' },
        caption: { type: 'string' },
        hashtags: { type: 'string' },
        aspect_ratio: { type: 'string', enum: ['4:5', '1:1', '9:16'], default: '4:5' },
        style_preset: { type: 'string', enum: ['luxury-editorial', 'festive-warm', 'minimal-modern', 'bold-promo'], default: 'luxury-editorial' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'upload_private_asset',
    scope: 'write',
    description: 'Upload a base64-encoded image asset into client-isolated private asset storage.',
    inputSchema: {
      type: 'object',
      required: ['filename', 'base64_data'],
      properties: {
        filename: { type: 'string' },
        mime_type: { type: 'string', default: 'image/png' },
        base64_data: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'request_sensitive_approval',
    scope: 'write',
    description:
      'Queue any publishing, ad spend, destructive, or sensitive operation for mandatory human owner approval. Never executes directly.',
    inputSchema: {
      type: 'object',
      required: ['action_type', 'title', 'summary'],
      properties: {
        action_type: { type: 'string', enum: ['publish', 'spend', 'destructive', 'sensitive', 'creative_publish'] },
        title: { type: 'string' },
        summary: { type: 'string' },
        payload: { type: 'object' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'send_whatsapp_media',
    scope: 'write',
    description:
      'Upload private poster/asset bytes directly to Meta WhatsApp Cloud API (/media) and send the resulting media_id with caption. Respects the 24-hour messaging window (supports approved media templates via template_name), prevents duplicates via idempotency_key, separates provider acceptance from DB logging errors, and never reports delivered until confirmed by Meta webhook.',
    inputSchema: {
      type: 'object',
      required: ['phone'],
      properties: {
        phone: {
          type: 'string',
          description: 'Recipient phone number with country code, e.g. +91 8878933778 or +1 780-263-2221',
        },
        asset_id: {
          type: 'string',
          description: 'Private Asset ID (ast_...), Poster ID (gtp_...), or Creative Studio draft ID (resolved to image bytes and uploaded to Meta)',
        },
        image_url: {
          type: 'string',
          description: 'Optional direct public HTTPS image URL if not using asset_id',
        },
        caption: {
          type: 'string',
          description: 'Optional WhatsApp image caption (max 1024 chars)',
        },
        idempotency_key: {
          type: 'string',
          description: 'Optional caller-supplied idempotency key to guarantee retries never send duplicate WhatsApp messages',
        },
        template_name: {
          type: 'string',
          description: 'Optional approved Meta WhatsApp media template name (required when sending outside the 24-hour customer service window)',
        },
        language: {
          type: 'string',
          default: 'en_US',
          description: 'Language code for approved media template (default en_US)',
        },
        template_params: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional body text parameters when sending an approved media template',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'send_whatsapp_text',
    scope: 'write',
    description:
      'Send a direct WhatsApp text message (e.g. flight quotes, owner alerts, or replies) via WhatsApp Cloud API. Checks cross-agent reply lock and idempotency_key to prevent duplicate sends, separates provider acceptance from DB logging errors, and returns message_id + delivery_status.',
    inputSchema: {
      type: 'object',
      required: ['phone', 'message'],
      properties: {
        phone: {
          type: 'string',
          description: 'Recipient phone number with country code, e.g. +91 8878933778 or +1 780-263-2221',
        },
        message: {
          type: 'string',
          description: 'Text message body (max 4000 chars)',
        },
        idempotency_key: {
          type: 'string',
          description: 'Optional idempotency key to prevent duplicate sends on retry',
        },
        force_send: {
          type: 'boolean',
          default: false,
          description: 'Set true only for owner alerts/explicit manual sends to bypass the 45s Gemini/Dot duplicate reply lock',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'send_whatsapp_message',
    scope: 'write',
    description:
      'Alias for send_whatsapp_text — sends a direct WhatsApp text message via WhatsApp Cloud API and returns structured delivery metadata.',
    inputSchema: {
      type: 'object',
      required: ['phone', 'message'],
      properties: {
        phone: {
          type: 'string',
          description: 'Recipient phone number with country code, e.g. +91 8878933778 or +1 780-263-2221',
        },
        message: {
          type: 'string',
          description: 'Text message body (max 4000 chars)',
        },
        idempotency_key: {
          type: 'string',
        },
        force_send: {
          type: 'boolean',
          default: false,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'request_ad_campaign_change',
    scope: 'write',
    description:
      'Request a Meta Ads campaign budget, status, targeting, or creative change. Always queues a mandatory Owner Approval item and never mutates live ad spend autonomously.',
    inputSchema: {
      type: 'object',
      required: ['campaign_id', 'changes'],
      properties: {
        campaign_id: { type: 'string' },
        changes: {
          type: 'object',
          description: 'Proposed changes such as { status: "PAUSED", daily_budget_cad: 25, reason: "..." }',
        },
      },
      additionalProperties: false,
    },
  },

  // ===================== SCHEDULE TOOLS (scope: schedule) =====================
  {
    name: 'schedule_job',
    scope: 'schedule',
    description:
      'Create or update a durable scheduled job with client local timezone, duplicate prevention, retries, and optional webhook.',
    inputSchema: {
      type: 'object',
      required: ['job_key', 'name', 'job_type'],
      properties: {
        job_key: { type: 'string' },
        name: { type: 'string' },
        job_type: { type: 'string', enum: ['daily_branded_poster', 'lead_followup', 'analytics_digest', 'webhook_task', 'custom_agent_task'] },
        timezone: { type: 'string', default: 'America/Edmonton' },
        schedule_cron: { type: 'string', default: '0 7 * * *' },
        schedule_hour: { type: 'number', default: 7 },
        schedule_minute: { type: 'number', default: 0 },
        recurring: { type: 'boolean', default: true },
        webhook_url: { type: 'string' },
        payload: { type: 'object' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'manage_scheduled_job',
    scope: 'schedule',
    description: 'Pause, resume, cancel, or manually trigger an existing scheduled job.',
    inputSchema: {
      type: 'object',
      required: ['job_id', 'action'],
      properties: {
        job_id: { type: 'string' },
        action: { type: 'string', enum: ['pause', 'resume', 'cancel', 'run_now'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'schedule_lead_followup',
    scope: 'schedule',
    description:
      'Schedule an automated lead follow-up using an approved WhatsApp template. Requires explicit consent_verified=true and auto-cancels if the customer replies, books, or opts out.',
    inputSchema: {
      type: 'object',
      required: ['client_name', 'phone', 'template_name', 'consent_verified'],
      properties: {
        lead_id: { type: 'string' },
        client_name: { type: 'string' },
        phone: { type: 'string' },
        template_name: { type: 'string' },
        template_params: { type: 'array', items: { type: 'string' } },
        consent_verified: { type: 'boolean' },
        delay_hours: { type: 'number', default: 24 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'cancel_lead_followups',
    scope: 'schedule',
    description: 'Cancel pending follow-ups for a customer when they reply, book, or opt out.',
    inputSchema: {
      type: 'object',
      properties: {
        phone: { type: 'string' },
        lead_id: { type: 'string' },
        reason: { type: 'string', enum: ['customer_replied', 'customer_booked', 'customer_opted_out', 'manual_override'], default: 'customer_replied' },
      },
      additionalProperties: false,
    },
  },

  // ===================== WHATSAPP TEMPLATES & EXPENSES + CONTENT CALENDAR =====================
  {
    name: 'list_whatsapp_templates',
    scope: 'read',
    description: 'List all Meta WhatsApp Cloud API templates grouped by Approved, Pending, Rejected, Paused, and Disabled with real Meta statuses and rejection reasons.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['all', 'APPROVED', 'PENDING', 'REJECTED', 'PAUSED', 'DISABLED'], default: 'all' },
        limit: { type: 'number', default: 100 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_whatsapp_template',
    scope: 'write',
    description: 'Create and submit a new WhatsApp Cloud API template to Meta for real review/approval. Never simulates approval.',
    inputSchema: {
      type: 'object',
      required: ['name', 'body'],
      properties: {
        name: { type: 'string', description: 'lowercase_snake_case template name' },
        language: { type: 'string', default: 'en_US' },
        category: { type: 'string', enum: ['UTILITY', 'MARKETING', 'AUTHENTICATION'], default: 'UTILITY' },
        body: { type: 'string', description: 'Template body text (supports {{1}}, {{2}} placeholders)' },
        variables: { type: 'array', items: { type: 'string' }, description: 'Example values for {{1}}, {{2}} placeholders' },
        examples: { type: 'array', items: { type: 'string' } },
        header: {
          type: 'object',
          properties: {
            format: { type: 'string', enum: ['TEXT', 'IMAGE', 'VIDEO', 'DOCUMENT'] },
            text: { type: 'string' },
            example: { type: 'string' },
            example_handle: { type: 'string' },
          },
        },
        footer: { type: 'string' },
        buttons: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['QUICK_REPLY', 'URL', 'PHONE_NUMBER'] },
              text: { type: 'string' },
              url: { type: 'string' },
              phone_number: { type: 'string' },
            },
          },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_whatsapp_template_status',
    scope: 'read',
    description: 'Retrieve the real Meta approval status, quality score, and rejection reason for a WhatsApp template by template_id or name.',
    inputSchema: {
      type: 'object',
      required: ['template_id'],
      properties: {
        template_id: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_whatsapp_pricing_analytics',
    scope: 'read',
    description: 'Retrieve WhatsApp Business Account message volume and billable spend from Meta WABA pricing_analytics API (strictly separated from Meta Ads spend).',
    inputSchema: {
      type: 'object',
      properties: {
        start_date: { type: 'string', description: 'YYYY-MM-DD' },
        end_date: { type: 'string', description: 'YYYY-MM-DD' },
        granularity: { type: 'string', enum: ['DAILY', 'MONTHLY'], default: 'DAILY' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_scheduled_post',
    scope: 'write',
    description: 'Create a Facebook/Instagram Content Calendar post linked to Creative Studio & Approvals. External agents always create posts in draft/pending_approval and never auto-publish.',
    inputSchema: {
      type: 'object',
      required: ['caption', 'platforms', 'scheduled_at'],
      properties: {
        asset_id: { type: 'string', description: 'Optional Creative Studio poster ID (gtp_...), private asset ID (ast_...), or draft ID' },
        media_url: { type: 'string' },
        media_type: { type: 'string', enum: ['image', 'video'], default: 'image' },
        title: { type: 'string' },
        caption: { type: 'string' },
        hashtags: { type: 'string' },
        platforms: { type: 'array', items: { type: 'string', enum: ['facebook', 'instagram'] } },
        scheduled_at: { type: 'string', description: 'ISO-8601 scheduled timestamp (America/Edmonton local time)' },
        timezone: { type: 'string', default: 'America/Edmonton' },
        status: { type: 'string', enum: ['draft', 'pending_approval'], default: 'pending_approval' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_scheduled_posts',
    scope: 'read',
    description: 'List upcoming and past Content Calendar posts with optional date_range and status filter.',
    inputSchema: {
      type: 'object',
      properties: {
        date_range: {
          type: 'object',
          properties: {
            start_date: { type: 'string' },
            end_date: { type: 'string' },
          },
        },
        status: {
          type: 'string',
          enum: ['all', 'draft', 'pending_approval', 'approved', 'scheduled', 'published', 'failed', 'rejected', 'cancelled'],
          default: 'all',
        },
        platform: { type: 'string', enum: ['all', 'facebook', 'instagram'], default: 'all' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'update_scheduled_post',
    scope: 'write',
    description: 'Edit or reschedule an unpublished Content Calendar post. External AI agents cannot self-approve or publish posts.',
    inputSchema: {
      type: 'object',
      required: ['post_id', 'changes'],
      properties: {
        post_id: { type: 'string' },
        changes: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            caption: { type: 'string' },
            hashtags: { type: 'string' },
            asset_id: { type: 'string' },
            media_url: { type: 'string' },
            platforms: { type: 'array', items: { type: 'string', enum: ['facebook', 'instagram'] } },
            scheduled_at: { type: 'string' },
            status: { type: 'string', enum: ['draft', 'pending_approval', 'cancelled'] },
          },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'cancel_scheduled_post',
    scope: 'schedule',
    description: 'Cancel an unpublished Content Calendar post so it will not be published.',
    inputSchema: {
      type: 'object',
      required: ['post_id'],
      properties: {
        post_id: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_growth_insights',
    scope: 'read',
    description:
      'Analyze real Guruji Travel CRM & 30d Meta Ads data to return stale hot leads waiting for quotes, unanswered/expiring quotes, pending/overdue booking balances, wasted ad-spend alerts, scaling candidates, and prioritized revenue actions.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
];

const TOOL_BY_NAME = new Map(AGENT_TOOL_DEFINITIONS.map((t) => [t.name, t]));

export async function invokeAgentTool({
  toolName,
  args = {},
  principal,
  channel = 'mcp',
}) {
  const def = TOOL_BY_NAME.get(toolName);
  const clientId = principal?.client_id || DEFAULT_CLIENT_ID;
  const actor = principal?.name || 'ai_agent';
  const actorRole = principal?.role || 'ai_agent';

  if (!def) {
    await agentStore.appendAuditLog({
      clientId,
      actor,
      actorRole,
      channel,
      toolName,
      scopeRequired: 'unknown',
      status: 'denied',
      summary: `Blocked unknown tool call: ${toolName}`,
    });
    throw Object.assign(new Error(`Unknown tool: ${toolName}`), { statusCode: 404 });
  }

  // Server-side scope enforcement
  if (!hasScope(principal, def.scope)) {
    await agentStore.appendAuditLog({
      clientId,
      actor,
      actorRole,
      channel,
      toolName,
      scopeRequired: def.scope,
      status: 'denied',
      summary: `Permission denied: "${def.scope}" scope required`,
      requestMeta: args,
    });
    throw Object.assign(
      new Error(`Forbidden: AI Agent role lacks "${def.scope}" permission for tool "${toolName}".`),
      { statusCode: 403 }
    );
  }

  try {
    let result = null;
    switch (toolName) {
      case 'get_business_profile': {
        const profile = await agentStore.getClient(clientId);
        result = { ok: true, profile };
        break;
      }
      case 'list_customer_enquiries': {
        const leads = await db.listLeads({
          search: args.search,
          source: args.source,
          status: args.status,
          limit: Math.min(50, Number(args.limit) || 20),
        });
        result = { ok: true, count: leads.length, enquiries: leads };
        break;
      }
      case 'list_crm_bookings': {
        const [bookings, summary] = await Promise.all([
          db.listBookings({
            search: args.search,
            service_type: args.service_type,
            limit: Math.min(50, Number(args.limit) || 20),
          }),
          db.getDashboardSummary(),
        ]);
        result = { ok: true, kpis: summary.kpis, count: bookings.length, bookings };
        break;
      }
      case 'get_conversation_summaries': {
        const messages = await db.searchPastChatMessages(args.query || '', Math.min(30, Number(args.limit) || 15));
        result = { ok: true, count: messages.length, summaries: messages };
        break;
      }
      case 'get_campaign_analytics': {
        const range = args.range || '7d';
        const cc = await getCommandCentreData({ range, mode: 'cached' });
        result = {
          ok: true,
          dateRange: cc.dateRange?.label || range,
          adsSummary: cc.ads?.summary || null,
          campaigns: (cc.ads?.campaigns || []).slice(0, 10),
          topRegions: (cc.ads?.demographics?.regions || []).slice(0, 5),
        };
        break;
      }
      case 'get_business_memory': {
        const items = await agentStore.listMemory(clientId, {
          memoryType: args.memory_type || 'all',
          query: args.query || '',
          verifiedOnly: Boolean(args.verified_only),
          limit: Math.min(50, Number(args.limit) || 25),
        });
        result = {
          ok: true,
          clientId,
          count: items.length,
          note: 'Items with verified=false are unverified agent notes and must not be treated as confirmed facts.',
          items,
        };
        break;
      }
      case 'list_scheduled_jobs': {
        const jobs = await agentStore.listJobs(clientId);
        result = { ok: true, count: jobs.length, jobs };
        break;
      }
      case 'list_content_history': {
        const draftType = args.draft_type || 'all';
        const drafts = await agentStore.listDrafts(clientId, draftType);
        const includePosters = !draftType || draftType === 'all' || draftType === 'social_poster';
        const unified = drafts.map((d) => ({
          ...d,
          asset_url: d.asset_url && String(d.asset_url).includes('token=') ? null : d.asset_url || null,
          source: d.source || 'creative_draft',
        }));

        if (includePosters) {
          const seenAssetIds = new Set(unified.map((d) => d.asset_id).filter(Boolean));
          const [posters, privateAssets] = await Promise.all([
            listStoredPosters(30).catch(() => []),
            agentStore.listPrivateAssets(clientId, 30).catch(() => []),
          ]);

          for (const p of posters) {
            if (!p?.posterId || seenAssetIds.has(p.posterId)) continue;
            seenAssetIds.add(p.posterId);
            unified.push({
              id: p.posterId,
              client_id: clientId,
              draft_type: 'social_poster',
              title: p.headline || p.topic || `Poster ${p.posterId}`,
              body: p.caption || '',
              hashtags: '',
              asset_id: p.posterId,
              asset_url: p.publicUrl || null,
              status: 'ready',
              source: 'poster_studio',
              created_at: p.createdAt || new Date().toISOString(),
            });
          }

          for (const a of privateAssets) {
            if (!a?.assetId || seenAssetIds.has(a.assetId)) continue;
            seenAssetIds.add(a.assetId);
            unified.push({
              id: a.assetId,
              client_id: clientId,
              draft_type: 'social_poster',
              title: a.filename || `Uploaded Asset ${a.assetId}`,
              body: '',
              hashtags: '',
              asset_id: a.assetId,
              asset_url: null,
              status: 'uploaded',
              source: 'private_asset',
              created_at: a.created_at || a.createdAt || new Date().toISOString(),
            });
          }
        }

        unified.sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));
        result = { ok: true, count: unified.length, drafts: unified };
        break;
      }
      case 'list_approvals': {
        const approvals = await agentStore.listApprovals(clientId, args.status || 'all');
        result = { ok: true, count: approvals.length, approvals, timestamp: new Date().toISOString() };
        break;
      }
      case 'get_recent_messages': {
        const channel = String(args.channel || 'all').toLowerCase();
        const limit = Math.min(80, Math.max(1, Number(args.limit) || 25));
        const since = String(args.since || '').trim();
        const sinceMs = since ? Date.parse(since) : NaN;
        const combined = [];

        // 1. Live in-memory real-time webhook buffer
        for (const ev of listRecentWebhookEvents({ channel, since, limit })) {
          combined.push({
            id: ev.id,
            channel: ev.channel,
            direction: 'inbound',
            conversation_id: ev.conversation_id,
            sender_name: ev.sender_name || ev.phone || ev.sender_id || 'Contact',
            phone: ev.phone || null,
            text: ev.text,
            handled_by: ev.handled_by,
            delivery_status: 'received',
            timestamp: ev.timestamp,
          });
        }

        // 2. Supabase whatsapp_messages
        if (supabase && (channel === 'all' || channel === 'whatsapp')) {
          let q = supabase
            .from('whatsapp_messages')
            .select('id, wa_message_id, phone_number, client_name, direction, message_text, replied_by_maya, delivery_status, created_at')
            .order('created_at', { ascending: false })
            .limit(limit);
          if (since && !Number.isNaN(sinceMs)) q = q.gte('created_at', new Date(sinceMs).toISOString());
          const { data: waRows } = await q;
          for (const m of waRows || []) {
            combined.push({
              id: m.wa_message_id || m.id,
              record_id: m.id,
              channel: 'whatsapp',
              direction: String(m.direction || '').toLowerCase() === 'outbound' ? 'outbound' : 'inbound',
              conversation_id: `wa:${String(m.phone_number || '').replace(/\D/g, '').slice(-10)}`,
              sender_name: m.client_name || m.phone_number,
              phone: m.phone_number,
              text: m.message_text,
              handled_by: m.replied_by_maya ? 'gemini' : 'human',
              delivery_status: String(m.delivery_status || 'sent').toLowerCase(),
              timestamp: m.created_at,
            });
          }
        }

        // 3. Social messages logged in CRM leads (Facebook / Instagram)
        if (supabase && (channel === 'all' || channel === 'facebook' || channel === 'instagram')) {
          const { data: leadRows } = await supabase
            .from('leads')
            .select('id, client_name, source, phone, notes, created_at')
            .in('source', channel === 'all' ? ['Facebook', 'Instagram'] : [channel === 'facebook' ? 'Facebook' : 'Instagram'])
            .order('created_at', { ascending: false })
            .limit(limit);
          for (const l of leadRows || []) {
            const ts = l.created_at;
            if (!Number.isNaN(sinceMs) && Date.parse(ts) < sinceMs) continue;
            combined.push({
              id: `lead_${l.id}`,
              record_id: l.id,
              channel: String(l.source || '').toLowerCase(),
              direction: 'inbound',
              conversation_id: `lead:${l.id}`,
              sender_name: l.client_name,
              phone: l.phone || null,
              text: String(l.notes || '').slice(-400),
              delivery_status: 'received',
              timestamp: ts,
            });
          }
        }

        const dedup = new Map();
        for (const item of combined) dedup.set(String(item.id), item);
        const sorted = Array.from(dedup.values())
          .sort((a, b) => Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0))
          .slice(0, limit);

        result = {
          ok: true,
          channel,
          count: sorted.length,
          messages: sorted,
          timestamp: new Date().toISOString(),
        };
        break;
      }
      case 'get_facebook_comments': {
        const limit = Math.min(50, Math.max(1, Number(args.limit) || 25));
        const comments = [];

        for (const ev of listRecentWebhookEvents({ channel: 'facebook', limit })) {
          if (ev.event_type.includes('comment') || ev.event_type === 'feed') {
            comments.push({
              id: ev.id,
              source: 'webhook_realtime',
              sender_name: ev.sender_name || ev.sender_id || 'Facebook User',
              text: ev.text,
              handled_by: ev.handled_by,
              timestamp: ev.timestamp,
            });
          }
        }

        // Live Meta Graph API fetch for recent Page posts & comments if configured
        if (config.metaFacebookPageId && config.metaPageAccessToken) {
          try {
            const ver = config.metaGraphApiVersion || 'v27.0';
            const url = `https://graph.facebook.com/${ver}/${encodeURIComponent(config.metaFacebookPageId)}/posts?fields=id,message,created_time,comments.limit(10){id,from,message,created_time}&limit=5`;
            const resp = await fetch(url, { headers: { Authorization: `Bearer ${config.metaPageAccessToken}` } });
            const data = await resp.json().catch(() => ({}));
            if (resp.ok && Array.isArray(data?.data)) {
              for (const post of data.data) {
                for (const c of post.comments?.data || []) {
                  comments.push({
                    id: c.id,
                    post_id: post.id,
                    source: 'meta_graph_live',
                    sender_name: c.from?.name || 'Facebook User',
                    sender_id: c.from?.id || null,
                    text: c.message || '',
                    timestamp: c.created_time,
                  });
                }
              }
            }
          } catch {
            // non-blocking
          }
        }

        const unique = Array.from(new Map(comments.map((c) => [c.id, c])).values())
          .sort((a, b) => Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0))
          .slice(0, limit);

        result = {
          ok: true,
          count: unique.length,
          comments: unique,
          timestamp: new Date().toISOString(),
        };
        break;
      }
      case 'get_instagram_dms': {
        const limit = Math.min(50, Math.max(1, Number(args.limit) || 25));
        const dms = [];

        for (const ev of listRecentWebhookEvents({ channel: 'instagram', limit })) {
          dms.push({
            id: ev.id,
            conversation_id: ev.conversation_id,
            source: 'webhook_realtime',
            sender_name: ev.sender_name || ev.sender_id || 'Instagram User',
            sender_id: ev.sender_id || null,
            text: ev.text,
            handled_by: ev.handled_by,
            timestamp: ev.timestamp,
          });
        }

        if (config.metaFacebookPageId && (config.metaPageAccessToken || config.instagramAccessToken)) {
          try {
            const ver = config.metaGraphApiVersion || 'v27.0';
            const token = config.metaPageAccessToken || config.instagramAccessToken;
            const url = `https://graph.facebook.com/${ver}/${encodeURIComponent(config.metaFacebookPageId)}/conversations?platform=instagram&fields=id,updated_time,participants{id,name,username},messages.limit(5){id,from,message,created_time}&limit=10`;
            const resp = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
            const data = await resp.json().catch(() => ({}));
            if (resp.ok && Array.isArray(data?.data)) {
              for (const conv of data.data) {
                for (const m of conv.messages?.data || []) {
                  dms.push({
                    id: m.id,
                    conversation_id: `ig:${conv.id}`,
                    source: 'meta_graph_live',
                    sender_name: m.from?.username || m.from?.name || 'Instagram User',
                    sender_id: m.from?.id || null,
                    text: m.message || '',
                    timestamp: m.created_time,
                  });
                }
              }
            }
          } catch {
            // non-blocking
          }
        }

        if (supabase && dms.length < limit) {
          const { data: igLeads } = await supabase
            .from('leads')
            .select('id, client_name, notes, created_at')
            .eq('source', 'Instagram')
            .order('created_at', { ascending: false })
            .limit(limit);
          for (const l of igLeads || []) {
            dms.push({
              id: `lead_${l.id}`,
              conversation_id: `lead:${l.id}`,
              source: 'crm_lead',
              sender_name: l.client_name,
              text: String(l.notes || '').slice(-400),
              timestamp: l.created_at,
            });
          }
        }

        const unique = Array.from(new Map(dms.map((d) => [d.id, d])).values())
          .sort((a, b) => Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0))
          .slice(0, limit);

        result = {
          ok: true,
          count: unique.length,
          dms: unique,
          timestamp: new Date().toISOString(),
        };
        break;
      }
      case 'get_conversation_history': {
        const cidRaw = String(args.conversation_id || '').trim();
        if (!cidRaw) throw Object.assign(new Error('conversation_id is required.'), { statusCode: 400 });
        const messages = [];
        const digits = cidRaw.replace(/\D/g, '');

        if (supabase && (cidRaw.startsWith('wa:') || digits.length >= 10)) {
          const tail = digits.slice(-10);
          const { data } = await supabase
            .from('whatsapp_messages')
            .select('id, wa_message_id, phone_number, client_name, direction, message_text, replied_by_maya, delivery_status, created_at')
            .ilike('phone_number', `%${tail}%`)
            .order('created_at', { ascending: true })
            .limit(60);
          for (const m of data || []) {
            messages.push({
              id: m.wa_message_id || m.id,
              channel: 'whatsapp',
              direction: String(m.direction || '').toLowerCase() === 'outbound' ? 'outbound' : 'inbound',
              sender: m.direction === 'Outbound' ? (m.replied_by_maya ? 'MAYA AI' : 'Team') : m.client_name || m.phone_number,
              text: m.message_text,
              delivery_status: String(m.delivery_status || 'sent').toLowerCase(),
              timestamp: m.created_at,
            });
          }
        }

        if (supabase && cidRaw.startsWith('lead:')) {
          const lid = cidRaw.slice(5);
          const { data: lead } = await supabase.from('leads').select('*').eq('id', lid).maybeSingle();
          if (lead) {
            messages.push({
              id: `lead_notes_${lead.id}`,
              channel: String(lead.source || 'crm').toLowerCase(),
              direction: 'inbound',
              sender: lead.client_name,
              text: lead.notes || '',
              timestamp: lead.created_at,
            });
          }
        }

        if (messages.length === 0) {
          for (const ev of listRecentWebhookEvents({ channel: 'all', limit: 60 })) {
            const evDigits = String(ev.phone || ev.conversation_id || '').replace(/\D/g, '').slice(-10);
            if (
              ev.conversation_id === cidRaw ||
              (digits.length >= 10 && evDigits === digits.slice(-10))
            ) {
              messages.push({
                id: ev.id,
                channel: ev.channel,
                direction: 'inbound',
                sender: ev.sender_name || ev.phone || ev.sender_id || 'Contact',
                text: ev.text,
                handled_by: ev.handled_by,
                delivery_status: 'received',
                timestamp: ev.timestamp,
              });
            }
          }
        }

        if (messages.length === 0) {
          const chatMsgs = await db.getChatMessages(cidRaw).catch(() => []);
          for (const m of chatMsgs || []) {
            messages.push({
              id: m.id,
              channel: 'dashboard_chat',
              direction: m.role === 'assistant' ? 'outbound' : 'inbound',
              sender: m.role === 'assistant' ? 'MAYA AI' : 'Owner',
              text: m.content,
              timestamp: m.created_at,
            });
          }
        }

        result = {
          ok: true,
          conversation_id: cidRaw,
          count: messages.length,
          messages,
          timestamp: new Date().toISOString(),
        };
        break;
      }
      case 'get_message_delivery_status': {
        result = await getMessageDeliveryStatus(args.message_id);
        break;
      }
      case 'search_live_flights': {
        result = await searchAndStoreLiveFlights({
          clientId,
          origin: args.origin,
          destination: args.destination,
          dates: args.dates || {},
          passengers: args.passengers || 1,
          cabin: args.cabin || 'economy',
        });
        break;
      }
      case 'get_flight_quote': {
        result = await fetchStoredFlightQuote(clientId, args.quote_id);
        break;
      }
      case 'get_ad_campaign_details': {
        const campaignId = String(args.campaign_id || '').trim();
        if (!campaignId) throw Object.assign(new Error('campaign_id is required.'), { statusCode: 400 });
        const cc = await getCommandCentreData({ range: '30d', mode: 'cached' });
        const found = (cc.ads?.campaigns || []).find(
          (c) => String(c.id) === campaignId || String(c.name || '').toLowerCase() === campaignId.toLowerCase()
        );
        if (!found) {
          result = {
            ok: false,
            found: false,
            campaign_id: campaignId,
            error: `Campaign "${campaignId}" not found in active Meta Ads snapshot.`,
            timestamp: new Date().toISOString(),
          };
        } else {
          result = {
            ok: true,
            found: true,
            campaign_id: found.id,
            campaign: found,
            timestamp: new Date().toISOString(),
          };
        }
        break;
      }
      case 'upsert_crm_lead': {
        const record = args.id ? await db.updateLead(args.id, args) : await db.createLead(args);
        result = { ok: true, action: args.id ? 'updated' : 'created', lead: record };
        break;
      }
      case 'add_crm_note': {
        const all = await db.listLeads({ limit: 100 });
        const existing = all.find((l) => l.id === args.lead_id);
        if (!existing) throw new Error(`Lead ${args.lead_id} not found`);
        const mergedNote = [existing.notes, `[${new Date().toISOString().slice(0, 10)} Agent] ${args.note}`]
          .filter(Boolean)
          .join('\n');
        const updated = await db.updateLead(args.lead_id, { notes: mergedNote });
        result = { ok: true, lead: updated };
        break;
      }
      case 'save_business_memory': {
        // Security rule: agent-created facts start as verified=false; only owner can mark verified=true
        const saved = await agentStore.saveMemory(clientId, {
          memory_type: args.memory_type,
          title: args.title,
          content: args.content,
          tags: args.tags || [],
          verified: false,
          source: `${channel}:${actor}`,
          importance: args.importance || 70,
        });
        result = { ok: true, memory: saved };
        break;
      }
      case 'create_content_draft': {
        let approval = null;
        if (args.request_approval !== false) {
          approval = await agentStore.createApproval(clientId, {
            action_type: 'publish',
            title: `Approve ${args.draft_type}: ${args.title}`,
            summary: String(args.body || '').slice(0, 300),
            payload: { draft_type: args.draft_type, title: args.title, body: args.body, hashtags: args.hashtags || '' },
            requested_by: actor,
          });
        }
        const draft = await agentStore.saveDraft(clientId, {
          draft_type: args.draft_type,
          title: args.title,
          body: args.body,
          hashtags: args.hashtags || '',
          status: approval ? 'pending_approval' : 'draft',
          approval_id: approval?.id || null,
          created_by: actor,
        });
        result = { ok: true, draft, approval };
        break;
      }
      case 'generate_and_store_poster_asset': {
        const poster = await generateMarketingPoster({
          topic: args.topic,
          headline: args.headline,
          subheadline: args.subheadline || '',
          aspectRatio: args.aspect_ratio || '4:5',
          stylePreset: args.style_preset || 'luxury-editorial',
          instagramCaption: `${args.caption}\n\n${args.hashtags || ''}`.trim(),
          sendPreviewToWhatsApp: false,
        });
        const approval = await agentStore.createApproval(clientId, {
          action_type: 'creative_publish',
          title: `Poster & Caption Approval: ${args.headline}`,
          summary: poster.ok
            ? `Poster ready (${poster.modelUsed}). Review poster, caption, and hashtags before publishing.`
            : `Poster draft queued (image provider note: ${poster.error}).`,
          payload: {
            posterId: poster.posterId || null,
            imageUrl: poster.publicUrl || null,
            caption: args.caption,
            hashtags: args.hashtags || '',
          },
          requested_by: actor,
        });
        const draft = await agentStore.saveDraft(clientId, {
          draft_type: 'social_poster',
          title: args.headline,
          body: args.caption,
          hashtags: args.hashtags || '',
          asset_id: poster.posterId || null,
          asset_url: poster.publicUrl || null,
          status: 'pending_approval',
          approval_id: approval.id,
          created_by: actor,
        });
        result = { ok: true, posterGenerated: Boolean(poster.ok), poster, draft, approval };
        break;
      }
      case 'upload_private_asset': {
        const stored = await agentStore.savePrivateAsset(clientId, {
          filename: args.filename,
          mimeType: args.mime_type || 'image/png',
          base64Data: args.base64_data,
        });
        result = { ok: true, asset: stored };
        break;
      }
      case 'request_sensitive_approval': {
        const approval = await agentStore.createApproval(clientId, {
          action_type: args.action_type,
          title: args.title,
          summary: args.summary,
          payload: args.payload || {},
          requested_by: actor,
        });
        await agentStore.appendAuditLog({
          clientId,
          actor,
          actorRole,
          channel,
          toolName,
          scopeRequired: def.scope,
          status: 'queued_for_approval',
          summary: `Queued ${args.action_type} approval: ${args.title}`,
          requestMeta: { approvalId: approval.id },
        });
        return { ok: true, queuedForApproval: true, approval };
      }
      case 'send_whatsapp_media': {
        const phone = String(args.phone || '').trim();
        const cleanDigits = phone.replace(/[^\d]/g, '');
        if (!cleanDigits || cleanDigits.length < 10) {
          throw Object.assign(new Error('Recipient phone number with country code is required.'), { statusCode: 400 });
        }
        const cleanRecipient = `+${cleanDigits}`;
        const assetId = String(args.asset_id || '').trim();
        const templateName = String(args.template_name || '').trim();
        const templateLang = String(args.language || 'en_US').trim();
        const templateParams = Array.isArray(args.template_params) ? args.template_params : [];
        let resolvedCaption = String(args.caption || '').trim();
        let resolvedExternalUrl = String(args.image_url || '').trim();

        const idempotencyKey = computeWhatsAppIdempotencyKey({
          clientId,
          phone: cleanRecipient,
          assetId,
          imageUrl: resolvedExternalUrl,
          caption: resolvedCaption,
          templateName,
          explicitKey: args.idempotency_key,
        });

        // 1. Idempotency check: prevent duplicate WhatsApp sends on retries
        const priorSend = getIdempotentWhatsAppSend(idempotencyKey);
        if (priorSend) {
          let currentStatus = priorSend.delivery_status || 'sent';
          if (priorSend.message_id) {
            const reconciled = await getMessageDeliveryStatus(priorSend.message_id).catch(() => null);
            if (reconciled?.ok && reconciled.delivery_status) {
              currentStatus = reconciled.delivery_status;
            }
          }
          result = {
            ...priorSend,
            delivery_status: currentStatus,
            delivery_confirmed: ['delivered', 'read'].includes(currentStatus),
            duplicate_prevented: true,
            idempotent_replay: true,
            timestamp: new Date().toISOString(),
          };
          break;
        }

        // 2. Respect WhatsApp 24-hour customer service window (never bypass API restrictions)
        const windowCheck = await checkWhatsApp24hWindow(cleanRecipient);
        if (!templateName && windowCheck.known && !windowCheck.window_open) {
          result = {
            ok: false,
            sent: false,
            provider_accepted: false,
            code: 'WHATSAPP_WINDOW_CLOSED',
            error:
              'WhatsApp 24-hour customer service window is closed for this recipient. Provide an approved media template_name (with image header) or wait for the recipient to message first.',
            recipient: cleanRecipient,
            toPhone: cleanRecipient,
            asset_id: assetId || null,
            delivery_status: 'blocked_window_closed',
            delivery_confirmed: false,
            window_status: windowCheck,
            db_logged: false,
            db_error: null,
            idempotency_key: idempotencyKey,
            duplicate_prevented: false,
            timestamp: new Date().toISOString(),
          };
          break;
        }

        // 3. Resolve private asset_id / poster_id / draft_id to raw image bytes (never exposing private URLs or tokens)
        let imageBuffer = null;
        let imageMime = 'image/png';
        let imageFilename = 'poster.png';
        let uploadMethod = 'external_https_link';

        const tryResolveBytesById = async (candidateId) => {
          const cid = String(candidateId || '').trim();
          if (!cid) return false;
          const priv = await agentStore.getPrivateAsset(cid);
          if (priv && priv.client_id === clientId && priv.base64Data) {
            imageBuffer = Buffer.from(priv.base64Data, 'base64');
            imageMime = priv.mimeType || 'image/png';
            imageFilename = priv.filename || `${priv.assetId}.png`;
            return true;
          }
          const poster = await getStoredPosterById(cid);
          if (poster?.base64Data) {
            imageBuffer = Buffer.from(poster.base64Data, 'base64');
            imageMime = poster.mimeType || 'image/png';
            imageFilename = `${poster.posterId}.${poster.ext || 'png'}`;
            if (!resolvedCaption && poster.caption) resolvedCaption = poster.caption;
            return true;
          }
          return false;
        };

        if (assetId) {
          const resolvedDirect = await tryResolveBytesById(assetId);
          if (!resolvedDirect) {
            const drafts = await agentStore.listDrafts(clientId, 'all');
            const match = drafts.find((d) => d.id === assetId || d.asset_id === assetId);
            if (match) {
              if (!resolvedCaption && match.body) {
                resolvedCaption = [match.body, match.hashtags].filter(Boolean).join('\n\n');
              }
              const resolvedDraftBytes = match.asset_id ? await tryResolveBytesById(match.asset_id) : false;
              if (!resolvedDraftBytes && match.asset_url && /^https:\/\//i.test(match.asset_url) && !match.asset_url.includes('token=')) {
                resolvedExternalUrl = match.asset_url;
              }
            }
          }
        }

        if (!imageBuffer && (!resolvedExternalUrl || !/^https:\/\//i.test(resolvedExternalUrl))) {
          result = {
            ok: false,
            sent: false,
            provider_accepted: false,
            code: 'ASSET_NOT_FOUND',
            error: assetId
              ? `Asset "${assetId}" could not be resolved to valid image bytes for this client.`
              : 'Either a valid asset_id or a public HTTPS image_url is required.',
            recipient: cleanRecipient,
            asset_id: assetId || null,
            delivery_status: 'failed',
            delivery_confirmed: false,
            db_logged: false,
            db_error: null,
            idempotency_key: idempotencyKey,
            duplicate_prevented: false,
            timestamp: new Date().toISOString(),
          };
          break;
        }

        // 4. Upload raw bytes to Meta WhatsApp Cloud API (/media) whenever asset bytes are available
        let uploadedMediaId = null;
        if (imageBuffer) {
          uploadMethod = 'meta_media_upload';
          const uploadRes = await uploadWhatsAppMediaBytes({
            buffer: imageBuffer,
            mimeType: imageMime,
            filename: imageFilename,
          });
          if (!uploadRes.ok) {
            result = {
              ok: false,
              sent: false,
              provider_accepted: false,
              code: 'MEDIA_UPLOAD_FAILED',
              error: `WhatsApp media upload failed: ${uploadRes.error}`,
              error_code: uploadRes.errorCode || null,
              http_status: uploadRes.httpStatus || 502,
              recipient: cleanRecipient,
              asset_id: assetId || null,
              delivery_status: 'failed',
              delivery_confirmed: false,
              db_logged: false,
              db_error: null,
              idempotency_key: idempotencyKey,
              duplicate_prevented: false,
              timestamp: new Date().toISOString(),
            };
            break;
          }
          uploadedMediaId = uploadRes.mediaId;
        }

        // 5. Send via Meta WhatsApp Cloud API (media_id or approved media template)
        let waRes;
        if (templateName) {
          waRes = await sendWhatsAppMediaTemplate({
            toPhone: cleanRecipient,
            templateName,
            languageCode: templateLang,
            mediaId: uploadedMediaId || '',
            imageUrl: uploadedMediaId ? '' : resolvedExternalUrl,
            bodyParams: templateParams,
          });
        } else if (uploadedMediaId) {
          waRes = await sendWhatsAppMediaById({
            toPhone: cleanRecipient,
            mediaId: uploadedMediaId,
            caption: resolvedCaption,
          });
        } else {
          waRes = await sendWhatsAppImagePreview({
            toPhone: cleanRecipient,
            imageUrl: resolvedExternalUrl,
            caption: resolvedCaption,
          });
        }

        if (!waRes.sent) {
          result = {
            ok: false,
            sent: false,
            provider_accepted: false,
            code: 'PROVIDER_REJECTED',
            error: `WhatsApp media send failed: ${waRes.reason || 'Unknown error'}`,
            error_code: waRes.errorCode || null,
            http_status: waRes.httpStatus || 502,
            recipient: cleanRecipient,
            media_id: uploadedMediaId,
            asset_id: assetId || null,
            delivery_status: 'failed',
            delivery_confirmed: false,
            db_logged: false,
            db_error: null,
            idempotency_key: idempotencyKey,
            duplicate_prevented: false,
            timestamp: new Date().toISOString(),
          };
          break;
        }

        // 6. Provider ACCEPTED — record 'sent' (never 'delivered' until Meta webhook confirms) and log to Supabase safely
        const messageId = waRes.messageId || null;
        const recipientPhone = waRes.toPhone || cleanRecipient;
        if (messageId) {
          await recordMessageDeliveryStatus({
            messageId,
            status: 'sent',
            phone: recipientPhone,
          });
        }

        let dbLogged = false;
        let dbRecordId = null;
        let dbError = null;
        if (supabase) {
          try {
            const { data: insertedRow, error: insertError } = await supabase
              .from('whatsapp_messages')
              .insert({
                wa_message_id: messageId,
                phone_number: recipientPhone,
                direction: 'Outbound',
                message_text: `[Media: ${assetId || uploadedMediaId || 'image'}] ${resolvedCaption}`.trim().slice(0, 2000),
                replied_by_maya: true,
                delivery_status: 'Sent',
              })
              .select('id')
              .maybeSingle();
            if (insertError) {
              dbError = insertError.message || 'Supabase insert returned an error';
              console.error('[send_whatsapp_media] Provider accepted message, but DB log failed:', dbError);
            } else {
              dbLogged = true;
              dbRecordId = insertedRow?.id || null;
            }
          } catch (err) {
            dbError = err?.message || String(err);
            console.error('[send_whatsapp_media] Provider accepted message, but DB log threw:', dbError);
          }
        }

        result = {
          ok: true,
          sent: true,
          provider_accepted: true,
          record_id: messageId || dbRecordId || assetId || null,
          message_id: messageId,
          media_id: uploadedMediaId,
          recipient: recipientPhone,
          toPhone: recipientPhone,
          delivery_status: 'sent',
          delivery_confirmed: false,
          template_name: templateName || null,
          upload_method: uploadMethod,
          window_status: windowCheck,
          db_logged: dbLogged,
          db_record_id: dbRecordId,
          db_error: dbError,
          idempotency_key: idempotencyKey,
          duplicate_prevented: false,
          asset_id: assetId || null,
          timestamp: new Date().toISOString(),
        };
        recordIdempotentWhatsAppSend(idempotencyKey, result);
        break;
      }
      case 'send_whatsapp_text':
      case 'send_whatsapp_message': {
        const phone = String(args.phone || '').trim();
        const message = String(args.message || '').trim();
        if (!phone || !message) {
          throw Object.assign(new Error('Both phone and message are required.'), { statusCode: 400 });
        }
        const cleanDigits = phone.replace(/\D/g, '');
        const cleanRecipient = cleanDigits ? `+${cleanDigits}` : phone;
        const idempotencyKey = computeWhatsAppIdempotencyKey({
          clientId,
          phone: cleanRecipient,
          message,
          explicitKey: args.idempotency_key,
        });
        const priorSend = getIdempotentWhatsAppSend(idempotencyKey);
        if (priorSend) {
          result = {
            ...priorSend,
            duplicate_prevented: true,
            idempotent_replay: true,
            timestamp: new Date().toISOString(),
          };
          break;
        }

        const digits = cleanDigits.slice(-10);
        if (!args.force_send) {
          const slot = claimReplySlot({
            channel: 'whatsapp',
            conversationKey: digits,
            responder: actorRole === 'owner' ? 'owner' : 'dot',
          });
          if (!slot.allowed) {
            result = {
              ok: false,
              sent: false,
              provider_accepted: false,
              skipped: true,
              reason: slot.reason,
              locked_by: slot.lockedBy,
              locked_at: slot.lockedAt,
              message: `Skipped to prevent duplicate reply: ${slot.lockedBy} already replied to this conversation at ${slot.lockedAt}. Pass force_send=true only for explicit owner alerts.`,
              timestamp: new Date().toISOString(),
            };
            break;
          }
        }
        const sent = await sendWhatsAppText(cleanRecipient, message);
        const messageId = sent?.messages?.[0]?.id || null;
        if (messageId) {
          await recordMessageDeliveryStatus({
            messageId,
            status: 'sent',
            phone: cleanRecipient,
          });
        }

        let dbLogged = false;
        let dbRecordId = null;
        let dbError = null;
        if (supabase) {
          try {
            const { data: insertedRow, error: insertError } = await supabase
              .from('whatsapp_messages')
              .insert({
                wa_message_id: messageId,
                phone_number: cleanRecipient,
                direction: 'Outbound',
                message_text: message.slice(0, 4000),
                replied_by_maya: true,
                delivery_status: 'Sent',
              })
              .select('id')
              .maybeSingle();
            if (insertError) {
              dbError = insertError.message || 'Supabase insert returned an error';
              console.error('[send_whatsapp_text] Provider accepted message, but DB log failed:', dbError);
            } else {
              dbLogged = true;
              dbRecordId = insertedRow?.id || null;
            }
          } catch (err) {
            dbError = err?.message || String(err);
            console.error('[send_whatsapp_text] Provider accepted message, but DB log threw:', dbError);
          }
        }

        result = {
          ok: true,
          sent: true,
          provider_accepted: true,
          record_id: messageId || dbRecordId,
          message_id: messageId,
          recipient: cleanRecipient,
          phone: cleanRecipient,
          delivery_status: 'sent',
          delivery_confirmed: false,
          db_logged: dbLogged,
          db_record_id: dbRecordId,
          db_error: dbError,
          idempotency_key: idempotencyKey,
          duplicate_prevented: false,
          timestamp: new Date().toISOString(),
        };
        recordIdempotentWhatsAppSend(idempotencyKey, result);
        break;
      }
      case 'request_ad_campaign_change': {
        const campaignId = String(args.campaign_id || '').trim();
        if (!campaignId || !args.changes || typeof args.changes !== 'object') {
          throw Object.assign(new Error('campaign_id and changes object are required.'), { statusCode: 400 });
        }
        const approval = await agentStore.createApproval(clientId, {
          action_type: 'spend',
          title: `Ad Campaign Change Approval (${campaignId})`,
          summary: `Requested changes to Meta campaign ${campaignId}: ${JSON.stringify(args.changes).slice(0, 400)}`,
          payload: { campaign_id: campaignId, changes: args.changes },
          requested_by: actor,
        });
        await agentStore.appendAuditLog({
          clientId,
          actor,
          actorRole,
          channel,
          toolName,
          scopeRequired: def.scope,
          status: 'queued_for_approval',
          summary: `Queued ad campaign change approval for ${campaignId}`,
          requestMeta: { approvalId: approval.id, campaignId },
        });
        return {
          ok: true,
          queued_for_approval: true,
          approval_id: approval.id,
          record_id: approval.id,
          campaign_id: campaignId,
          requested_changes: args.changes,
          status: approval.status,
          timestamp: approval.created_at,
        };
      }
      case 'schedule_job': {
        const job = await agentStore.saveJob(clientId, {
          job_key: args.job_key,
          name: args.name,
          job_type: args.job_type,
          timezone: args.timezone || 'America/Edmonton',
          schedule_cron: args.schedule_cron || '0 7 * * *',
          schedule_hour: args.schedule_hour ?? 7,
          schedule_minute: args.schedule_minute ?? 0,
          recurring: args.recurring !== false,
          webhook_url: args.webhook_url || null,
          payload: args.payload || {},
          next_run_at: computeNextRunIso(args),
        });
        result = { ok: true, job };
        break;
      }
      case 'manage_scheduled_job': {
        const jobs = await agentStore.listJobs(clientId);
        const target = jobs.find((j) => j.id === args.job_id || j.job_key === args.job_id);
        if (!target) throw new Error(`Scheduled job ${args.job_id} not found`);
        if (args.action === 'run_now') {
          result = await executeScheduledJob(clientId, target, { force: true });
        } else {
          const nextStatus = args.action === 'pause' ? 'paused' : args.action === 'resume' ? 'active' : 'cancelled';
          const updated = await agentStore.updateJob(clientId, target.id, { status: nextStatus });
          result = { ok: true, job: updated };
        }
        break;
      }
      case 'schedule_lead_followup': {
        if (args.consent_verified !== true) {
          throw Object.assign(
            new Error('Consent required: cannot schedule automated lead follow-up without consent_verified=true.'),
            { statusCode: 400 }
          );
        }
        const delayMs = Math.max(1, Number(args.delay_hours || 24)) * 3600000;
        const jobKey = `followup_${String(args.phone).replace(/\D/g, '').slice(-10)}_${Date.now().toString(36)}`;
        const job = await agentStore.saveJob(clientId, {
          job_key: jobKey,
          name: `Lead Follow-up: ${args.client_name}`,
          job_type: 'lead_followup',
          timezone: 'America/Edmonton',
          schedule_cron: 'once',
          schedule_hour: null,
          recurring: false,
          next_run_at: new Date(Date.now() + delayMs).toISOString(),
          payload: {
            lead_id: args.lead_id || null,
            client_name: args.client_name,
            phone: args.phone,
            template_name: args.template_name,
            template_params: args.template_params || [args.client_name],
            consent_verified: true,
            scheduled_at: new Date().toISOString(),
          },
        });
        result = {
          ok: true,
          job,
          autoCancelPolicy: 'Automatically cancels if customer replies, books, or opts out before send time.',
        };
        break;
      }
      case 'cancel_lead_followups': {
        result = await cancelPendingLeadFollowups({
          clientId,
          phone: args.phone || '',
          leadId: args.lead_id || '',
          reason: args.reason || 'customer_replied',
        });
        break;
      }
      case 'list_whatsapp_templates': {
        result = await listWhatsAppTemplates({
          status: args.status || 'all',
          limit: args.limit || 100,
        });
        break;
      }
      case 'create_whatsapp_template': {
        result = await createWhatsAppTemplate(args);
        break;
      }
      case 'get_whatsapp_template_status': {
        result = await getWhatsAppTemplateStatus(args.template_id);
        break;
      }
      case 'get_whatsapp_pricing_analytics': {
        result = await getWhatsAppPricingAnalytics({
          startDate: args.start_date || '',
          endDate: args.end_date || '',
          granularity: args.granularity || 'DAILY',
        });
        break;
      }
      case 'create_scheduled_post': {
        result = await createScheduledPost({
          clientId,
          title: args.title || '',
          assetId: args.asset_id || null,
          mediaUrl: args.media_url || '',
          mediaType: args.media_type || 'image',
          caption: args.caption || '',
          hashtags: args.hashtags || '',
          platforms: args.platforms || ['instagram'],
          scheduledAt: args.scheduled_at,
          timezone: args.timezone || 'America/Edmonton',
          status: args.status || 'pending_approval',
          actor,
          isExternalAgent: actorRole !== 'owner',
        });
        break;
      }
      case 'list_scheduled_posts': {
        result = await listScheduledPosts({
          clientId,
          dateRange: args.date_range || {},
          status: args.status || 'all',
          platform: args.platform || 'all',
        });
        break;
      }
      case 'update_scheduled_post': {
        result = await updateScheduledPost({
          clientId,
          postId: args.post_id,
          changes: args.changes || {},
          actor,
          isExternalAgent: actorRole !== 'owner',
        });
        break;
      }
      case 'cancel_scheduled_post': {
        result = await cancelScheduledPost({
          clientId,
          postId: args.post_id,
          actor,
          isExternalAgent: actorRole !== 'owner',
        });
        break;
      }
      case 'get_growth_insights': {
        result = await getGrowthInsights();
        break;
      }
      default:
        throw new Error(`Unhandled tool: ${toolName}`);
    }

    await agentStore.appendAuditLog({
      clientId,
      actor,
      actorRole,
      channel,
      toolName,
      scopeRequired: def.scope,
      status: 'executed',
      summary: `Executed ${toolName} (${def.scope})`,
      requestMeta: args,
    });

    return result;
  } catch (err) {
    await agentStore.appendAuditLog({
      clientId,
      actor,
      actorRole,
      channel,
      toolName,
      scopeRequired: def.scope,
      status: 'error',
      summary: `${toolName} failed: ${err.message}`,
      requestMeta: args,
    });
    throw err;
  }
}
