import crypto from 'crypto';
import { config } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { agentStore, DEFAULT_CLIENT_ID } from './agentStore.js';

// In-memory coordination locks & caches (mirrored to Supabase/agentStore where applicable)
const REPLY_LOCK_TTL_MS = 90 * 1000; // 90s cross-agent duplicate reply guard
const IDEMPOTENCY_TTL_MS = 15 * 60 * 1000; // 15m duplicate send prevention window
const WA_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000; // Meta WhatsApp 24-hour customer service window
const replyLocks = new Map();
const idempotentWhatsAppSends = new Map();
const deliveryStatusCache = new Map();
const incomingEventsBuffer = [];
const flightQuotesStore = new Map();

function pruneIdempotentSends() {
  const now = Date.now();
  for (const [k, v] of idempotentWhatsAppSends.entries()) {
    if (now - v.ts > IDEMPOTENCY_TTL_MS) idempotentWhatsAppSends.delete(k);
  }
}

export function computeWhatsAppIdempotencyKey({
  clientId = DEFAULT_CLIENT_ID,
  phone = '',
  assetId = '',
  imageUrl = '',
  caption = '',
  templateName = '',
  message = '',
  explicitKey = '',
} = {}) {
  const cleanExplicit = String(explicitKey || '').trim();
  const cleanDigits = String(phone || '').replace(/\D/g, '');
  if (cleanExplicit) {
    return `idem:${clientId}:${cleanDigits}:${cleanExplicit.slice(0, 120)}`;
  }
  const digest = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        clientId,
        phone: cleanDigits,
        assetId: String(assetId || '').trim(),
        imageUrl: String(imageUrl || '').trim(),
        caption: String(caption || '').trim(),
        templateName: String(templateName || '').trim(),
        message: String(message || '').trim(),
      })
    )
    .digest('hex')
    .slice(0, 24);
  return `idem:${clientId}:${cleanDigits}:${digest}`;
}

export function getIdempotentWhatsAppSend(key) {
  if (!key) return null;
  pruneIdempotentSends();
  const existing = idempotentWhatsAppSends.get(key);
  if (!existing) return null;
  return existing.result;
}

export function recordIdempotentWhatsAppSend(key, result) {
  if (!key || !result) return;
  pruneIdempotentSends();
  idempotentWhatsAppSends.set(key, { ts: Date.now(), result });
  if (idempotentWhatsAppSends.size > 1000) {
    const oldest = idempotentWhatsAppSends.keys().next().value;
    idempotentWhatsAppSends.delete(oldest);
  }
}

/**
 * Checks whether a WhatsApp recipient is currently inside Meta's 24-hour customer service window
 * based on the most recent inbound WhatsApp message from that recipient.
 */
export async function checkWhatsApp24hWindow(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  const tail10 = digits.slice(-10);
  if (!tail10 || tail10.length < 7) {
    return {
      known: false,
      window_open: false,
      last_inbound_at: null,
      hours_since_last_inbound: null,
      source: 'invalid_phone',
    };
  }

  let latestInboundMs = null;
  let source = 'none';

  // 1. Check real-time in-memory incoming webhook buffer first
  for (const ev of incomingEventsBuffer) {
    if (ev.channel !== 'whatsapp') continue;
    const evTail = String(ev.phone || ev.conversation_id || '').replace(/\D/g, '').slice(-10);
    if (evTail !== tail10) continue;
    const ts = Date.parse(ev.timestamp || '');
    if (!Number.isNaN(ts) && (latestInboundMs === null || ts > latestInboundMs)) {
      latestInboundMs = ts;
      source = 'webhook_buffer';
    }
  }

  // 2. Check Supabase whatsapp_messages for latest Inbound message
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('whatsapp_messages')
        .select('created_at')
        .eq('direction', 'Inbound')
        .ilike('phone_number', `%${tail10}%`)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!error && data?.created_at) {
        const dbTs = Date.parse(data.created_at);
        if (!Number.isNaN(dbTs) && (latestInboundMs === null || dbTs > latestInboundMs)) {
          latestInboundMs = dbTs;
          source = 'supabase';
        }
      } else if (!error && latestInboundMs === null) {
        source = 'supabase';
      }
    } catch {
      // non-blocking
    }
  }

  if (latestInboundMs === null) {
    if (source === 'supabase') {
      return {
        known: true,
        window_open: false,
        last_inbound_at: null,
        hours_since_last_inbound: null,
        source: 'supabase',
      };
    }
    return {
      known: false,
      window_open: true,
      last_inbound_at: null,
      hours_since_last_inbound: null,
      source: 'unverified',
    };
  }

  const diffMs = Math.max(0, Date.now() - latestInboundMs);
  const hours = Number((diffMs / 3600000).toFixed(2));
  return {
    known: true,
    window_open: diffMs <= WA_SERVICE_WINDOW_MS,
    last_inbound_at: new Date(latestInboundMs).toISOString(),
    hours_since_last_inbound: hours,
    source,
  };
}

function pruneReplyLocks() {
  const now = Date.now();
  for (const [k, v] of replyLocks.entries()) {
    if (now - v.ts > REPLY_LOCK_TTL_MS) replyLocks.delete(k);
  }
}

/**
 * Atomic single-reply coordination lock between Gemini (MAYA frontline) and Dot (JARVIS supervisor).
 * Returns { allowed: true } if this responder claimed the slot, or { allowed: false, lockedBy, lockedAt } if another agent already replied.
 */
export function claimReplySlot({
  channel = 'whatsapp',
  eventId = '',
  conversationKey = '',
  responder = 'gemini',
  cooldownMs = 45000,
} = {}) {
  pruneReplyLocks();
  const now = Date.now();
  const cleanChannel = String(channel || 'whatsapp').toLowerCase();
  const cleanConv = String(conversationKey || '').replace(/[^\w+:-]/g, '').toLowerCase();
  const eventKey = eventId ? `evt:${cleanChannel}:${eventId}` : '';
  const convKey = cleanConv ? `conv:${cleanChannel}:${cleanConv}` : '';

  if (eventKey && replyLocks.has(eventKey)) {
    const existing = replyLocks.get(eventKey);
    return {
      allowed: false,
      reason: 'duplicate_event_already_claimed',
      lockedBy: existing.responder,
      lockedAt: existing.iso,
    };
  }

  if (convKey && replyLocks.has(convKey)) {
    const existing = replyLocks.get(convKey);
    if (existing.responder !== responder && now - existing.ts < cooldownMs) {
      return {
        allowed: false,
        reason: 'cross_agent_cooldown_active',
        lockedBy: existing.responder,
        lockedAt: existing.iso,
      };
    }
  }

  const entry = { responder, ts: now, iso: new Date(now).toISOString() };
  if (eventKey) replyLocks.set(eventKey, entry);
  if (convKey) replyLocks.set(convKey, entry);
  return { allowed: true, claimedBy: responder, claimedAt: entry.iso };
}

/**
 * Record real-time incoming WhatsApp / Facebook / Instagram webhook events so Dot & JARVIS can inspect them immediately.
 */
export async function recordIncomingWebhookEvent({
  clientId = DEFAULT_CLIENT_ID,
  channel = 'whatsapp',
  eventType = 'message',
  eventId = '',
  conversationId = '',
  senderName = '',
  senderId = '',
  phone = '',
  text = '',
  handledBy = 'gemini',
  timestamp = new Date().toISOString(),
} = {}) {
  const record = {
    id: eventId || `evt_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    client_id: clientId,
    channel: String(channel || 'whatsapp').toLowerCase(),
    event_type: eventType,
    conversation_id: conversationId || phone || senderId || '',
    sender_name: senderName || '',
    sender_id: senderId || '',
    phone: phone || '',
    text: String(text || '').slice(0, 1000),
    handled_by: handledBy,
    timestamp,
  };

  incomingEventsBuffer.unshift(record);
  if (incomingEventsBuffer.length > 200) incomingEventsBuffer.length = 200;

  await agentStore
    .appendAuditLog({
      clientId,
      actor: `${handledBy}_webhook`,
      actorRole: 'jarvis_runtime',
      channel: record.channel,
      toolName: `webhook:${record.channel}:${eventType}`,
      scopeRequired: 'read',
      status: 'received',
      summary: `Incoming ${record.channel} ${eventType} from ${senderName || phone || senderId || 'contact'}`,
      requestMeta: { eventId: record.id, conversationId: record.conversation_id },
    })
    .catch(() => {});

  return record;
}

export function listRecentWebhookEvents({ channel = 'all', since = '', limit = 30 } = {}) {
  const ch = String(channel || 'all').toLowerCase();
  const sinceMs = since ? Date.parse(since) : NaN;
  return incomingEventsBuffer
    .filter((e) => {
      if (ch !== 'all' && e.channel !== ch) return false;
      if (!Number.isNaN(sinceMs) && Date.parse(e.timestamp) < sinceMs) return false;
      return true;
    })
    .slice(0, Math.min(100, Math.max(1, Number(limit) || 30)));
}

/**
 * Sync real-time Meta WhatsApp Cloud API delivery statuses (sent / delivered / read / failed).
 */
export async function recordMessageDeliveryStatus({
  messageId,
  status = 'sent',
  phone = '',
  error = null,
  timestamp = new Date().toISOString(),
} = {}) {
  const id = String(messageId || '').trim();
  if (!id) return null;

  const normalized = String(status || 'sent').toLowerCase();
  const record = {
    message_id: id,
    delivery_status: normalized,
    phone: phone || null,
    error: error ? String(error).slice(0, 400) : null,
    updated_at: timestamp,
  };
  deliveryStatusCache.set(id, record);
  if (deliveryStatusCache.size > 1000) {
    const oldest = deliveryStatusCache.keys().next().value;
    deliveryStatusCache.delete(oldest);
  }

  if (supabase) {
    try {
      const label = normalized.charAt(0).toUpperCase() + normalized.slice(1);
      await supabase
        .from('whatsapp_messages')
        .update({ delivery_status: label })
        .eq('wa_message_id', id);
    } catch {
      // non-blocking
    }
  }
  return record;
}

export async function getMessageDeliveryStatus(messageId) {
  const id = String(messageId || '').trim();
  if (!id) {
    return { ok: false, error: 'message_id is required.', timestamp: new Date().toISOString() };
  }

  const cached = deliveryStatusCache.get(id);
  let dbRow = null;
  if (supabase) {
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      const q = supabase
        .from('whatsapp_messages')
        .select('id, wa_message_id, phone_number, client_name, direction, delivery_status, created_at');
      const { data } = await (isUuid ? q.or(`wa_message_id.eq.${id},id.eq.${id}`) : q.eq('wa_message_id', id))
        .limit(1)
        .maybeSingle();
      if (data) dbRow = data;
    } catch {
      // continue with cache
    }
  }

  if (!cached && !dbRow) {
    return {
      ok: false,
      found: false,
      message_id: id,
      delivery_status: 'unknown',
      error: 'No message record found for this message_id.',
      timestamp: new Date().toISOString(),
    };
  }

  return {
    ok: true,
    found: true,
    record_id: dbRow?.id || id,
    message_id: dbRow?.wa_message_id || cached?.message_id || id,
    phone: dbRow?.phone_number || cached?.phone || null,
    client_name: dbRow?.client_name || null,
    direction: dbRow?.direction || 'Outbound',
    delivery_status: cached?.delivery_status || String(dbRow?.delivery_status || 'sent').toLowerCase(),
    error: cached?.error || null,
    created_at: dbRow?.created_at || null,
    updated_at: cached?.updated_at || dbRow?.created_at || new Date().toISOString(),
    timestamp: new Date().toISOString(),
  };
}

/**
 * Live Flight Search + Quote Store.
 * Strictly NEVER invents or estimates fares. Uses SerpApi Google Flights if SERPAPI_API_KEY is configured,
 * otherwise stores a structured GDS lookup quote request for Pankaj Ji's travel desk.
 */
export async function searchAndStoreLiveFlights({
  clientId = DEFAULT_CLIENT_ID,
  origin,
  destination,
  dates = {},
  passengers = 1,
  cabin = 'economy',
} = {}) {
  const orig = String(origin || '').trim().toUpperCase();
  const dest = String(destination || '').trim().toUpperCase();
  if (!orig || !dest) {
    throw Object.assign(new Error('origin and destination airport/city codes are required.'), { statusCode: 400 });
  }

  const outboundDate = String(dates?.departure_date || dates?.outbound || dates?.start || '').trim();
  const returnDate = String(dates?.return_date || dates?.inbound || dates?.end || '').trim();
  const paxCount = Math.max(1, Math.min(9, Number(passengers) || 1));
  const cabinClass = String(cabin || 'economy').toLowerCase();
  const quoteId = `gtq_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const nowIso = new Date().toISOString();

  const serpApiKey = (process.env.SERPAPI_API_KEY || '').trim();
  let offers = [];
  let provider = 'gds_desk_pending';
  let status = 'needs_gds_lookup';
  let providerNote =
    'Live GDS/flight fare API (SERPAPI_API_KEY) is not configured. Never invent fares — this quote request has been saved for Pankaj Ji GDS desk verification.';

  if (serpApiKey && outboundDate) {
    try {
      const cabinMap = { economy: '1', premium_economy: '2', business: '3', first: '4' };
      const qs = new URLSearchParams({
        engine: 'google_flights',
        departure_id: orig,
        arrival_id: dest,
        outbound_date: outboundDate,
        ...(returnDate ? { return_date: returnDate, type: '1' } : { type: '2' }),
        adults: String(paxCount),
        travel_class: cabinMap[cabinClass] || '1',
        currency: 'CAD',
        hl: 'en',
        api_key: serpApiKey,
      });
      const res = await fetch(`https://serpapi.com/search.json?${qs.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && (Array.isArray(data.best_flights) || Array.isArray(data.other_flights))) {
        const combined = [...(data.best_flights || []), ...(data.other_flights || [])].slice(0, 8);
        offers = combined.map((f, idx) => ({
          offer_id: `${quoteId}_${idx + 1}`,
          price_cad: Number(f.price) || null,
          total_duration_min: Number(f.total_duration) || null,
          stops: Math.max(0, (f.flights?.length || 1) - 1),
          airlines: Array.from(new Set((f.flights || []).map((leg) => leg.airline).filter(Boolean))),
          legs: (f.flights || []).map((leg) => ({
            airline: leg.airline,
            flight_number: leg.flight_number,
            departure_airport: leg.departure_airport?.id,
            departure_time: leg.departure_airport?.time,
            arrival_airport: leg.arrival_airport?.id,
            arrival_time: leg.arrival_airport?.time,
            duration_min: leg.duration,
          })),
        }));
        provider = 'serpapi_google_flights';
        status = offers.length > 0 ? 'live_quoted' : 'no_live_fares_found';
        providerNote = offers.length > 0 ? 'Verified live fares returned from Google Flights (CAD).' : 'No live flights returned for exact dates.';
      } else {
        providerNote = `Live flight API returned error: ${data?.error || `HTTP ${res.status}`}. Do not invent fares.`;
      }
    } catch (err) {
      providerNote = `Live flight API request failed: ${err.message}. Do not invent fares.`;
    }
  }

  const quoteRecord = {
    quote_id: quoteId,
    client_id: clientId,
    origin: orig,
    destination: dest,
    dates: { departure_date: outboundDate || null, return_date: returnDate || null },
    passengers: paxCount,
    cabin: cabinClass,
    currency: 'CAD',
    provider,
    status,
    live_provider_configured: Boolean(serpApiKey),
    offers_count: offers.length,
    offers,
    note: providerNote,
    created_at: nowIso,
  };

  flightQuotesStore.set(quoteId, quoteRecord);
  // Persist summary into client-isolated memory/store so quote_id survives serverless cold starts
  await agentStore
    .saveMemory(clientId, {
      id: quoteId,
      memory_type: 'task',
      title: `Flight Quote ${quoteId}: ${orig} -> ${dest}`,
      content: `${orig} -> ${dest} (${outboundDate || 'TBD'}${returnDate ? ` to ${returnDate}` : ''}) | ${paxCount} pax | ${cabinClass} | Status: ${status}`,
      tags: ['flight_quote', orig, dest],
      verified: status === 'live_quoted',
      source: provider,
      importance: 60,
      metadata: quoteRecord,
    })
    .catch(() => {});

  return {
    ok: status === 'live_quoted',
    quote_id: quoteId,
    status,
    live_provider_configured: Boolean(serpApiKey),
    provider,
    offers_count: offers.length,
    offers,
    note: providerNote,
    timestamp: nowIso,
  };
}

export async function fetchStoredFlightQuote(clientId = DEFAULT_CLIENT_ID, quoteId) {
  const qid = String(quoteId || '').trim();
  if (!qid) {
    return { ok: false, error: 'quote_id is required.', timestamp: new Date().toISOString() };
  }
  if (flightQuotesStore.has(qid)) {
    const q = flightQuotesStore.get(qid);
    if (q.client_id === clientId) {
      return { ok: true, found: true, quote: q, timestamp: new Date().toISOString() };
    }
  }
  const items = await agentStore.listMemory(clientId, { query: qid, limit: 20 });
  const match = items.find((m) => m.id === qid || m.metadata?.quote_id === qid);
  if (match?.metadata?.quote_id) {
    return { ok: true, found: true, quote: match.metadata, timestamp: new Date().toISOString() };
  }
  return {
    ok: false,
    found: false,
    quote_id: qid,
    error: `Flight quote "${qid}" not found for this client.`,
    timestamp: new Date().toISOString(),
  };
}
