import { config } from '../config.js';
import { db, supabase } from '../supabaseClient.js';
import { getCommandCentreData } from './commandCentre.js';
import { agentStore, DEFAULT_CLIENT_ID } from './agentStore.js';
import { hasScope } from './agentAuth.js';
import { generateMarketingPoster, getStoredPosterById, sendWhatsAppImagePreview } from './posterStudio.js';
import { sendWhatsAppText } from '../routes/whatsapp.js';
import { cancelPendingLeadFollowups, computeNextRunIso, executeScheduledJob } from './agentScheduler.js';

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
      'Send a stored poster or uploaded image asset directly via WhatsApp Cloud API. Accepts asset_id (from upload_private_asset, generate_and_store_poster_asset, or Creative Studio draft id) or a direct HTTPS image_url.',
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
          description: 'Asset ID (ast_...), Poster ID (gtp_...), or Creative Studio draft ID',
        },
        image_url: {
          type: 'string',
          description: 'Optional direct public HTTPS image URL if not using asset_id',
        },
        caption: {
          type: 'string',
          description: 'Optional WhatsApp image caption (max 1000 chars)',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'send_whatsapp_message',
    scope: 'write',
    description:
      'Send a direct WhatsApp text message (e.g. flight price quotes, owner alerts, or daily briefings) via WhatsApp Cloud API.',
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
        const drafts = await agentStore.listDrafts(clientId, args.draft_type || 'all');
        result = { ok: true, count: drafts.length, drafts };
        break;
      }
      case 'list_approvals': {
        const approvals = await agentStore.listApprovals(clientId, args.status || 'all');
        result = { ok: true, count: approvals.length, approvals };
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
        if (!phone) {
          throw Object.assign(new Error('Recipient phone number with country code is required.'), { statusCode: 400 });
        }
        const rawBase = String(config.publicBaseUrl || '').replace(/\/+$/, '');
        let resolvedUrl = String(args.image_url || '').trim();
        let resolvedCaption = String(args.caption || '').trim();
        const assetId = String(args.asset_id || '').trim();

        if (!resolvedUrl && assetId) {
          // 1. Check private asset storage (ast_...)
          const priv = await agentStore.getPrivateAsset(assetId);
          if (priv && priv.client_id === clientId) {
            resolvedUrl = `${rawBase}/api/jarvis/assets/${priv.assetId}?token=${priv.accessToken}`;
          }
          // 2. Check Poster Studio storage (gtp_...)
          if (!resolvedUrl) {
            const poster = await getStoredPosterById(assetId);
            if (poster) {
              resolvedUrl = `${rawBase}/api/posters/${poster.posterId}.${poster.ext || 'png'}`;
              if (!resolvedCaption && poster.caption) resolvedCaption = poster.caption;
            }
          }
          // 3. Check Creative Studio drafts by draft.id or draft.asset_id
          if (!resolvedUrl) {
            const drafts = await agentStore.listDrafts(clientId, 'all');
            const match = drafts.find((d) => d.id === assetId || d.asset_id === assetId);
            if (match?.asset_url) {
              resolvedUrl = match.asset_url.startsWith('http')
                ? match.asset_url
                : `${rawBase}${match.asset_url.startsWith('/') ? '' : '/'}${match.asset_url}`;
              if (!resolvedCaption && match.body) {
                resolvedCaption = [match.body, match.hashtags].filter(Boolean).join('\n\n');
              }
            }
          }
        }

        if (!resolvedUrl || !/^https:\/\//i.test(resolvedUrl)) {
          throw Object.assign(
            new Error(
              assetId
                ? `Asset "${assetId}" could not be resolved to a public HTTPS image URL.`
                : 'Either asset_id or a public HTTPS image_url is required.'
            ),
            { statusCode: 400 }
          );
        }

        const waRes = await sendWhatsAppImagePreview({
          toPhone: phone,
          imageUrl: resolvedUrl,
          caption: resolvedCaption,
        });
        if (!waRes.sent) {
          throw Object.assign(new Error(`WhatsApp media send failed: ${waRes.reason || 'Unknown error'}`), {
            statusCode: 502,
          });
        }

        if (supabase) {
          await supabase
            .from('whatsapp_messages')
            .insert({
              wa_message_id: waRes.messageId || null,
              phone_number: waRes.toPhone || phone,
              direction: 'Outbound',
              message_text: `[Media: ${assetId || resolvedUrl}] ${resolvedCaption}`.trim().slice(0, 2000),
              replied_by_maya: true,
              delivery_status: 'Sent',
            })
            .catch(() => {});
        }

        result = {
          ok: true,
          sent: true,
          toPhone: waRes.toPhone || phone,
          messageId: waRes.messageId,
          assetId: assetId || null,
          imageUrl: resolvedUrl,
        };
        break;
      }
      case 'send_whatsapp_message': {
        const phone = String(args.phone || '').trim();
        const message = String(args.message || '').trim();
        if (!phone || !message) {
          throw Object.assign(new Error('Both phone and message are required.'), { statusCode: 400 });
        }
        const sent = await sendWhatsAppText(phone, message);
        const messageId = sent?.messages?.[0]?.id || null;
        if (supabase) {
          await supabase
            .from('whatsapp_messages')
            .insert({
              wa_message_id: messageId,
              phone_number: phone,
              direction: 'Outbound',
              message_text: message.slice(0, 4000),
              replied_by_maya: true,
              delivery_status: 'Sent',
            })
            .catch(() => {});
        }
        result = { ok: true, sent: true, toPhone: phone, messageId };
        break;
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
