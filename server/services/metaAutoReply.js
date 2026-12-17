import { config, isGeminiConfigured, isMetaAIConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { recordExecutionLog, setAgentState, tryZeroTokenFastPath } from './skillLoader.js';
import { captureSocialEnquiryLead } from './socialLeadCapture.js';

const WHATSAPP_DISPLAY = config.customerWhatsAppDisplay || '+1 (416) 827-4163';

const GREETING_REPLY_EN = `Hello! 😊 Need assistance with flight tickets, visas or tour packages? Connect with us on WhatsApp at ${WHATSAPP_DISPLAY}.`;
const PRICE_REPLY_EN = `Please share your travel requirements on WhatsApp at ${WHATSAPP_DISPLAY} so our team can offer you the best price.`;
const NO_WHATSAPP_REPLY_EN = `No problem at all! 😊 Please share your departure city, destination, travel dates, and calling number right here in DM, and our team will assist you right away.`;

const DEDUP_TTL_MS = 24 * 60 * 60 * 1000;
const DEDUP_MAX_SIZE = 10000;
const AI_TIMEOUT_MS = 7000;
const GRAPH_TIMEOUT_MS = 8000;

// In-memory deduplication store (prevents duplicate replies on retries / concurrent deliveries)
const processedEvents = new Map();

function pruneDedupCache(now = Date.now()) {
  if (processedEvents.size <= DEDUP_MAX_SIZE) return;
  for (const [key, entry] of processedEvents.entries()) {
    if (now - entry.ts > DEDUP_TTL_MS || processedEvents.size > DEDUP_MAX_SIZE) {
      processedEvents.delete(key);
    }
  }
}

export function clearDedupCacheForTests() {
  processedEvents.clear();
}

function claimEvent(dedupKey) {
  const now = Date.now();
  const existing = processedEvents.get(dedupKey);
  if (existing && now - existing.ts < DEDUP_TTL_MS) {
    return false;
  }
  processedEvents.set(dedupKey, { ts: now, status: 'processing' });
  pruneDedupCache(now);
  return true;
}

function markEventStatus(dedupKey, status) {
  processedEvents.set(dedupKey, { ts: Date.now(), status });
}

function releaseEvent(dedupKey) {
  processedEvents.delete(dedupKey);
}

// Strict one-line sanitizer
export function enforceSingleLine(text) {
  let clean = String(text || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\t+/g, ' ')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s*[-*•]\s+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }

  if (clean.length > 320) {
    const cut = clean.slice(0, 317);
    const lastSpace = cut.lastIndexOf(' ');
    clean = (lastSpace > 200 ? cut.slice(0, lastSpace) : cut).trim() + '...';
  }

  return clean;
}

function hasDevanagari(text) {
  return /[\u0900-\u097F]/.test(text);
}

function hasGurmukhi(text) {
  return /[\u0A00-\u0A7F]/.test(text);
}

function looksHindiOrPunjabiRoman(text) {
  const lower = text.toLowerCase();
  return /\b(namaste|namaskar|sat\s*sri\s*akal|ssa|kya|kitna|kitne|kine|kinne|bhaiya|paaji|veer|ji|chahiye|chaida|batao|bataiye|dasso|daso|mein|main|hai|haan|hanji|aap|tusi|tuhada|mera|hum|karna|karni|ticket\s*da|rate\s*ki|price\s*ki)\b/i.test(
    lower
  );
}

function isPureEnglishGreeting(text) {
  if (hasDevanagari(text) || hasGurmukhi(text) || looksHindiOrPunjabiRoman(text)) return false;
  const normalized = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return false;
  return /^(hi+|hey+|hello+|hlo|helloo+|good\s*(morning|afternoon|evening)|greetings|hi\s+there|hello\s+there|hey\s+there|hi\s+team|hello\s+team|hi\s+guruji(\s+travel)?|hello\s+guruji(\s+travel)?)$/i.test(
    normalized
  );
}

function isEnglishPriceEnquiry(text) {
  if (hasDevanagari(text) || hasGurmukhi(text) || looksHindiOrPunjabiRoman(text)) return false;
  const lower = text.toLowerCase();
  return /\b(price|prices|pricing|cost|costs|rate|rates|fare|fares|how\s+much|quote|quotation|charges|fee|fees|budget|cheapest|lowest\s+fare|ticket\s+price|package\s+price|visa\s+fee|pp|per\s+person)\b/i.test(
    lower
  );
}

function isNoWhatsAppMessage(text) {
  const lower = String(text || '').toLowerCase();
  return /\b(don'?t\s+have\s+whatsapp|do\s+not\s+have\s+whatsapp|no\s+whatsapp|dont\s+use\s+whatsapp|don'?t\s+use\s+whatsapp|not\s+on\s+whatsapp|whatsapp\s+nahi|whatsapp\s+nhi)\b/i.test(
    lower
  );
}

const SOCIAL_SYSTEM_PROMPT = `You are the official social media assistant for Guruji Travel, a Canada-based travel agency offering flight tickets (including Canada–India flights), visa services, hotel reservations, and tour packages.

STRICT RULES — FOLLOW EVERY SINGLE ONE:
1. Reply in STRICTLY ONE SINGLE LINE (no line breaks, no bullet points, no markdown, no quotes around the reply).
2. Be friendly, warm, and professional.
3. Respond in the EXACT language and script the customer used: English, Hindi (Devanagari or Hinglish), or Punjabi (Gurmukhi or Roman Punjabi).
4. If the customer says they do NOT have WhatsApp, NEVER ask them to message on WhatsApp again — warmly ask for their route, travel dates, and calling number directly in DM.
5. If the customer only says hello/hi (in English, Hindi, or Punjabi):
   - In English, reply verbatim: "${GREETING_REPLY_EN}"
   - In Hindi or Punjabi, give the exact same friendly one-line greeting offering help with flight tickets, visas, or tour packages and inviting them to connect on WhatsApp at ${WHATSAPP_DISPLAY}.
6. If the customer asks about price, fare, cost, rate, charges, or quotation:
   - In English, reply verbatim: "${PRICE_REPLY_EN}"
   - In Hindi or Punjabi, give the exact same friendly one-line reply asking them to share their travel requirements on WhatsApp at ${WHATSAPP_DISPLAY} so our team can offer the best price.
7. For ALL OTHER enquiries (general questions about services, destinations, documents, airlines, visa process, office/contact, etc.): answer directly, helpfully, and concisely in one line WITHOUT unnecessarily redirecting to WhatsApp.
8. NEVER invent ticket prices, live seat availability, flight schedules, or visa approval guarantees.`;

async function fetchWithTimeout(fetchFn, url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callMetaAISingleLine(userText, contextLabel, fetchFn) {
  const res = await fetchWithTimeout(
    fetchFn,
    `${config.metaAiBaseUrl}/chat/completions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.metaAiApiKey}`,
      },
      body: JSON.stringify({
        model: config.metaAiModel,
        messages: [
          { role: 'system', content: SOCIAL_SYSTEM_PROMPT },
          {
            role: 'user',
            content: `[Channel: ${contextLabel}]\nCustomer message: ${userText}`,
          },
        ],
        temperature: 0.3,
        max_tokens: 140,
      }),
    },
    AI_TIMEOUT_MS
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Meta AI HTTP ${res.status}: ${errText.slice(0, 160)}`);
  }

  const json = await res.json();
  const content = json.choices?.[0]?.message?.content;
  if (!content) throw new Error('Empty response from Meta AI');
  return enforceSingleLine(content);
}

async function callGeminiSingleLine(userText, contextLabel, fetchFn) {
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
    systemInstruction: { parts: [{ text: SOCIAL_SYSTEM_PROMPT }] },
    contents: [
      {
        role: 'user',
        parts: [{ text: `[Channel: ${contextLabel}]\nCustomer message: ${userText}` }],
      },
    ],
    generationConfig: {
      temperature: 0.3,
      maxOutputTokens: 140,
    },
  };

  let lastErr = 'Gemini request failed';
  for (const url of endpoints) {
    const res = await fetchWithTimeout(
      fetchFn,
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      AI_TIMEOUT_MS
    );

    if (res.ok) {
      const data = await res.json();
      const text = (data.candidates?.[0]?.content?.parts || [])
        .filter((p) => p.text)
        .map((p) => p.text)
        .join(' ');
      if (text.trim()) return enforceSingleLine(text);
    } else {
      const txt = await res.text().catch(() => '');
      lastErr = `Gemini HTTP ${res.status}: ${txt.slice(0, 160)}`;
    }
  }

  throw new Error(lastErr);
}

export async function generateMetaAutoReply(userText, contextLabel = 'social', deps = {}) {
  const fetchFn = deps.fetchFn || fetch;
  const trimmed = String(userText || '').trim();

  // Customer says they don't have WhatsApp — handle right in DM without pushing WhatsApp again
  if (isNoWhatsAppMessage(trimmed)) {
    if (deps.metaOut) { deps.metaOut.usedFastPath = true; deps.metaOut.tokensSaved = 420; }
    return NO_WHATSAPP_REPLY_EN;
  }

  // Zero-token fast path for English, Hindi, Hinglish & Punjabi simple greetings and price enquiries
  const fast = tryZeroTokenFastPath(trimmed);
  if (fast?.matched) {
    if (deps.metaOut) {
      deps.metaOut.usedFastPath = true;
      deps.metaOut.tokensSaved = fast.tokensSaved;
    }
    return enforceSingleLine(fast.reply);
  }
  if (isPureEnglishGreeting(trimmed)) {
    if (deps.metaOut) { deps.metaOut.usedFastPath = true; deps.metaOut.tokensSaved = 350; }
    return GREETING_REPLY_EN;
  }
  if (isEnglishPriceEnquiry(trimmed)) {
    if (deps.metaOut) { deps.metaOut.usedFastPath = true; deps.metaOut.tokensSaved = 420; }
    return PRICE_REPLY_EN;
  }

  // Optional injected AI generator for testing
  if (typeof deps.aiFn === 'function') {
    const out = await deps.aiFn(trimmed, contextLabel);
    return enforceSingleLine(out);
  }

  // Primary: Meta AI (existing API key), Fallback: Gemini (existing API key)
  if (isMetaAIConfigured) {
    try {
      const reply = await callMetaAISingleLine(trimmed, contextLabel, fetchFn);
      if (reply) return reply;
    } catch (err) {
      console.warn(`[Meta AutoReply] Meta AI unavailable (${err.message}); trying Gemini fallback`);
    }
  }

  if (isGeminiConfigured) {
    try {
      const reply = await callGeminiSingleLine(trimmed, contextLabel, fetchFn);
      if (reply) return reply;
    } catch (err) {
      console.warn(`[Meta AutoReply] Gemini unavailable (${err.message}); using safe fallback`);
    }
  }

  // Safe one-line fallback when no AI key responds
  if (hasGurmukhi(trimmed)) {
    return `ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ! 😊 ਗੁਰੂਜੀ ਟ੍ਰੈਵਲ ਫਲਾਈਟ ਟਿਕਟਾਂ, ਵੀਜ਼ਾ ਅਤੇ ਟੂਰ ਪੈਕੇਜਾਂ ਵਿੱਚ ਤੁਹਾਡੀ ਮਦਦ ਲਈ ਹਾਜ਼ਰ ਹੈ।`;
  }
  if (hasDevanagari(trimmed)) {
    return `नमस्ते! 😊 गुरुजी ट्रैवल फ्लाइट टिकट, वीज़ा और टूर पैकेज में आपकी सहायता के लिए हमेशा तैयार है।`;
  }
  return `Thank you for reaching out to Guruji Travel! 😊 We assist with flight tickets, visas, hotels, and tour packages—let us know how we can help.`;
}

// Self-actor check to prevent self-reply loops
export function isSelfActor(actorId, username = '') {
  const idStr = String(actorId || '').trim();
  const userLower = String(username || '').trim().toLowerCase();
  const ownIds = new Set(
    [
      config.metaFacebookPageId,
      config.metaInstagramAccountId,
      config.metaSystemUserId,
    ]
      .map((x) => String(x || '').trim())
      .filter(Boolean)
  );

  if (idStr && ownIds.has(idStr)) return true;
  if (userLower && config.metaInstagramUsername && userLower === config.metaInstagramUsername.toLowerCase()) {
    return true;
  }
  return false;
}

// Extract normalized events for Facebook & Instagram comments, ad comments, and DMs
// Explicitly skips WhatsApp events (object === 'whatsapp_business_account')
export function extractMetaEvents(payload) {
  const objectType = String(payload?.object || '').toLowerCase();
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];
  const events = [];

  if (objectType !== 'page' && objectType !== 'instagram') {
    return events;
  }

  for (const entry of entries) {
    const entryId = String(entry?.id || '').trim();

    // 1. DMs (Facebook Messenger & Instagram Direct)
    const messagingList = Array.isArray(entry?.messaging) ? entry.messaging : [];
    for (const msgEvent of messagingList) {
      const senderId = String(msgEvent?.sender?.id || '').trim();
      const recipientId = String(msgEvent?.recipient?.id || '').trim();
      const message = msgEvent?.message;

      // Ignore echoes, deletions, read/delivery receipts, non-text attachments without text
      if (!message || message.is_echo || message.is_deleted) continue;
      const text = String(message.text || '').trim();
      if (!text) continue;
      if (!senderId || isSelfActor(senderId)) continue;

      const eventId = String(message.mid || `${senderId}:${msgEvent.timestamp || Date.now()}`);
      events.push({
        platform: objectType === 'page' ? 'facebook' : 'instagram',
        channel: objectType === 'page' ? 'fb_dm' : 'ig_dm',
        eventId,
        dedupKey: `${objectType}:dm:${eventId}`,
        senderId,
        recipientId: recipientId || entryId,
        text,
        timestamp: msgEvent.timestamp || Date.now(),
      });
    }

    // 2. Comments & Ad Comments (changes[])
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const field = String(change?.field || '').toLowerCase();
      const value = change?.value || {};

      // Facebook Page & Ad Comments (object === 'page', field === 'feed', item === 'comment', verb === 'add')
      if (objectType === 'page' && field === 'feed') {
        const item = String(value.item || '').toLowerCase();
        const verb = String(value.verb || '').toLowerCase();
        if (item !== 'comment' || verb !== 'add') continue;

        const commentId = String(value.comment_id || '').trim();
        const authorId = String(value.from?.id || '').trim();
        const authorName = String(value.from?.name || '').trim();
        const text = String(value.message || '').trim();

        if (!commentId || !text) continue;
        if (isSelfActor(authorId, authorName)) continue;

        const isAdComment = Boolean(value.ad_id || value.post?.promotion_status === 'active');
        events.push({
          platform: 'facebook',
          channel: isAdComment ? 'fb_ad_comment' : 'fb_comment',
          eventId: commentId,
          dedupKey: `page:comment:${commentId}`,
          commentId,
          postId: String(value.post_id || ''),
          senderId: authorId,
          senderName: authorName,
          text,
          timestamp: value.created_time ? Number(value.created_time) * 1000 : Date.now(),
        });
      }

      // Instagram Organic & Ad Comments (object === 'instagram', field === 'comments' | 'live_comments')
      if (objectType === 'instagram' && (field === 'comments' || field === 'live_comments')) {
        const commentId = String(value.id || '').trim();
        const authorId = String(value.from?.id || '').trim();
        const authorUsername = String(value.from?.username || '').trim();
        const text = String(value.text || '').trim();

        if (!commentId || !text) continue;
        if (isSelfActor(authorId, authorUsername)) continue;

        const isAdComment = Boolean(value.media?.ad_id || value.ad_id);
        events.push({
          platform: 'instagram',
          channel: isAdComment ? 'ig_ad_comment' : 'ig_comment',
          eventId: commentId,
          dedupKey: `instagram:comment:${commentId}`,
          commentId,
          mediaId: String(value.media?.id || ''),
          senderId: authorId,
          senderName: authorUsername,
          text,
          timestamp: Date.now(),
        });
      }
    }
  }

  return events;
}

async function postGraphApi(endpointPath, bodyPayload, accessToken, fetchFn) {
  const version = config.metaGraphApiVersion || 'v27.0';
  const url = `https://graph.facebook.com/${version}/${endpointPath.replace(/^\/+/, '')}`;

  const res = await fetchWithTimeout(
    fetchFn,
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(bodyPayload),
    },
    GRAPH_TIMEOUT_MS
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = data?.error?.message || `Graph API HTTP ${res.status}`;
    const errCode = data?.error?.code || res.status;
    const error = new Error(`${errMsg} (code ${errCode})`);
    error.httpStatus = res.status;
    error.graphCode = errCode;
    throw error;
  }

  return data;
}

export async function sendMetaReply(event, replyText, deps = {}) {
  const fetchFn = deps.fetchFn || fetch;
  const pageToken = config.metaPageAccessToken;
  const systemToken = config.metaSystemUserToken;
  const igToken = config.instagramAccessToken;

  if (event.channel === 'fb_comment' || event.channel === 'fb_ad_comment') {
    const primaryToken = pageToken || systemToken;
    if (!primaryToken) throw new Error('META_PAGE_ACCESS_TOKEN is not configured');

    try {
      return await postGraphApi(
        `${encodeURIComponent(event.commentId)}/comments`,
        { message: replyText },
        primaryToken,
        fetchFn
      );
    } catch (err) {
      // Fallback to system user token for promoted/ad comments if page token fails with permission error
      if (systemToken && primaryToken !== systemToken && (err.httpStatus === 400 || err.httpStatus === 403)) {
        return await postGraphApi(
          `${encodeURIComponent(event.commentId)}/comments`,
          { message: replyText },
          systemToken,
          fetchFn
        );
      }
      throw err;
    }
  }

  if (event.channel === 'fb_dm') {
    if (!pageToken) throw new Error('META_PAGE_ACCESS_TOKEN is not configured');
    const pageId = config.metaFacebookPageId || event.recipientId || 'me';
    return await postGraphApi(
      `${encodeURIComponent(pageId)}/messages`,
      {
        recipient: { id: event.senderId },
        messaging_type: 'RESPONSE',
        message: { text: replyText },
      },
      pageToken,
      fetchFn
    );
  }

  if (event.channel === 'ig_comment' || event.channel === 'ig_ad_comment') {
    const primaryToken = igToken || pageToken;
    if (!primaryToken) throw new Error('INSTAGRAM_ACCESS_TOKEN is not configured');

    try {
      return await postGraphApi(
        `${encodeURIComponent(event.commentId)}/replies`,
        { message: replyText },
        primaryToken,
        fetchFn
      );
    } catch (err) {
      if (pageToken && primaryToken !== pageToken && (err.httpStatus === 400 || err.httpStatus === 403)) {
        return await postGraphApi(
          `${encodeURIComponent(event.commentId)}/replies`,
          { message: replyText },
          pageToken,
          fetchFn
        );
      }
      throw err;
    }
  }

  if (event.channel === 'ig_dm') {
    const primaryToken = igToken || pageToken;
    if (!primaryToken) throw new Error('INSTAGRAM_ACCESS_TOKEN is not configured');
    const igAccountId = config.metaInstagramAccountId || event.recipientId || 'me';

    try {
      return await postGraphApi(
        `${encodeURIComponent(igAccountId)}/messages`,
        {
          recipient: { id: event.senderId },
          messaging_type: 'RESPONSE',
          message: { text: replyText },
        },
        primaryToken,
        fetchFn
      );
    } catch (err) {
      if (pageToken && primaryToken !== pageToken && (err.httpStatus === 400 || err.httpStatus === 403)) {
        return await postGraphApi(
          `${encodeURIComponent(igAccountId)}/messages`,
          {
            recipient: { id: event.senderId },
            messaging_type: 'RESPONSE',
            message: { text: replyText },
          },
          pageToken,
          fetchFn
        );
      }
      throw err;
    }
  }

  throw new Error(`Unsupported Meta reply channel: ${event.channel}`);
}

function logReplyAudit(record) {
  // Never log tokens, secrets, or sensitive credentials
  const safeRecord = {
    ts: new Date().toISOString(),
    status: record.status,
    platform: record.platform,
    channel: record.channel,
    eventId: record.eventId,
    replyId: record.replyId || null,
    durationMs: record.durationMs ?? null,
    reason: record.reason || null,
  };

  if (record.status === 'failed') {
    console.error('[Meta AutoReply]', JSON.stringify(safeRecord));
  } else {
    console.log('[Meta AutoReply]', JSON.stringify(safeRecord));
  }

  // Optional non-blocking Supabase audit log if table exists (silently ignored otherwise)
  if (supabase && record.status !== 'skipped') {
    supabase
      .from('meta_reply_logs')
      .insert({
        event_id: safeRecord.eventId,
        platform: safeRecord.platform,
        channel: safeRecord.channel,
        status: safeRecord.status,
        reply_id: safeRecord.replyId,
        error_message: safeRecord.reason,
        created_at: safeRecord.ts,
      })
      .then(() => {})
      .catch(() => {});
  }
}

export async function processMetaWebhookPayload(payload, deps = {}) {
  const objectType = String(payload?.object || '').toLowerCase();

  // Do NOT automate WhatsApp yet
  if (objectType === 'whatsapp_business_account') {
    return { processed: 0, sent: 0, skipped: 0, failed: 0, results: [] };
  }

  const events = extractMetaEvents(payload);
  if (events.length === 0) {
    return { processed: 0, sent: 0, skipped: 0, failed: 0, results: [] };
  }

  const results = await Promise.all(
    events.map(async (event) => {
      const started = Date.now();

      if (!claimEvent(event.dedupKey)) {
        logReplyAudit({
          status: 'skipped',
          platform: event.platform,
          channel: event.channel,
          eventId: event.eventId,
          reason: 'duplicate_event',
          durationMs: Date.now() - started,
        });
        return { eventId: event.eventId, channel: event.channel, status: 'skipped', reason: 'duplicate_event' };
      }

      const metaOut = { usedFastPath: false, tokensSaved: 0 };
      await setAgentState('social-reply-agent', 'Social Auto-Reply Agent (FB/IG/WA)', 'Processing', {
        eventKey: event.dedupKey,
        skillId: 'customer-communication',
        summary: `Processing ${event.channel}`,
      });

      try {
        const replyText = enforceSingleLine(
          await generateMetaAutoReply(event.text, `${event.platform}:${event.channel}`, { ...deps, metaOut })
        );
        if (!replyText) {
          throw new Error('Generated empty reply');
        }

        const graphResp = await sendMetaReply(event, replyText, deps);
        const replyId = graphResp?.id || graphResp?.message_id || null;
        markEventStatus(event.dedupKey, 'sent');

        // Automatically save customer enquiry into Supabase leads + schedule follow-up + WhatsApp Hello if phone provided
        try {
          await captureSocialEnquiryLead({
            clientName: event.senderName || event.senderId || '',
            platform: event.platform,
            channel: event.channel,
            text: event.text,
            eventId: event.eventId,
            autoSendWhatsApp: true,
            fetchFn: deps.fetchFn || fetch,
          });
        } catch {
          // non-blocking CRM capture
        }

        const durationMs = Date.now() - started;
        logReplyAudit({
          status: 'sent',
          platform: event.platform,
          channel: event.channel,
          eventId: event.eventId,
          replyId,
          durationMs,
        });

        await recordExecutionLog({
          eventKey: event.dedupKey,
          eventSource: event.channel,
          agentName: 'Social Auto-Reply Agent (FB/IG/WA)',
          skillId: 'customer-communication',
          status: 'Completed',
          usedFastPath: metaOut.usedFastPath,
          tokensSaved: metaOut.tokensSaved,
          estimatedCostUsd: metaOut.usedFastPath ? 0 : 0.0003,
          durationMs,
        });
        await setAgentState('social-reply-agent', 'Social Auto-Reply Agent (FB/IG/WA)', 'Sleeping', {
          eventKey: event.dedupKey,
          skillId: 'customer-communication',
          summary: metaOut.usedFastPath
            ? `Zero-token fast reply (${event.channel}) — returned to Sleeping`
            : `AI reply sent (${event.channel}) — returned to Sleeping`,
        });

        return {
          eventId: event.eventId,
          channel: event.channel,
          status: 'sent',
          replyId,
          replyText,
        };
      } catch (err) {
        // Release dedup lock only for transient 5xx/network errors; keep locked on 4xx policy/permission errors
        if (!err.httpStatus || err.httpStatus >= 500) {
          releaseEvent(event.dedupKey);
        } else {
          markEventStatus(event.dedupKey, 'failed');
        }

        logReplyAudit({
          status: 'failed',
          platform: event.platform,
          channel: event.channel,
          eventId: event.eventId,
          reason: err.message,
          durationMs: Date.now() - started,
        });

        return {
          eventId: event.eventId,
          channel: event.channel,
          status: 'failed',
          error: err.message,
        };
      }
    })
  );

  return {
    processed: results.length,
    sent: results.filter((r) => r.status === 'sent').length,
    skipped: results.filter((r) => r.status === 'skipped').length,
    failed: results.filter((r) => r.status === 'failed').length,
    results,
  };
}

async function getGraphJson(endpointPath, accessToken, fetchFn = fetch) {
  const version = config.metaGraphApiVersion || 'v27.0';
  const url = `https://graph.facebook.com/${version}/${endpointPath.replace(/^\/+/, '')}`;
  const res = await fetchWithTimeout(
    fetchFn,
    url,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    },
    GRAPH_TIMEOUT_MS
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Graph API HTTP ${res.status}`);
  }
  return data;
}

/**
 * On-demand sweep that finds unreplied Facebook & Instagram comments and DMs,
 * generates zero-token fast-path or concise 1-line AI replies, sends them via
 * Meta Graph API v27.0, prevents duplicates via Supabase + in-memory dedup,
 * and returns social-reply-agent to Sleeping immediately.
 */
export async function replyToAllPendingMetaMessages({
  channels = ['fb_comment', 'fb_dm', 'ig_comment', 'ig_dm'],
  maxReplies = 20,
  dryRun = false,
} = {}, deps = {}) {
  const fetchFn = deps.fetchFn || fetch;
  const activeChannels = new Set(Array.isArray(channels) && channels.length > 0 ? channels : ['fb_comment', 'fb_dm', 'ig_comment', 'ig_dm']);
  const cap = Math.max(1, Math.min(30, Number(maxReplies) || 20));

  const pageToken = config.metaPageAccessToken;
  const igToken = config.instagramAccessToken || pageToken;
  const pageId = String(config.metaFacebookPageId || '').trim();
  const igAccountId = String(config.metaInstagramAccountId || '').trim();
  const igUsername = String(config.metaInstagramUsername || '').toLowerCase();

  // Load already-replied event IDs from Supabase for cross-invocation duplicate protection
  const alreadyRepliedIds = new Set();
  if (supabase) {
    try {
      const { data: logs } = await supabase
        .from('meta_reply_logs')
        .select('event_id')
        .eq('status', 'sent')
        .order('created_at', { ascending: false })
        .limit(500);
      for (const row of logs || []) {
        if (row.event_id) alreadyRepliedIds.add(String(row.event_id));
      }
    } catch {
      // ignore if table not created yet
    }
  }

  const pendingEvents = [];
  const errors = [];
  // Meta Messaging Policy: Automated DM replies are strictly blocked after 24 hours of customer's last message.
  const META_DM_WINDOW_MS = 23.5 * 60 * 60 * 1000;
  const nowMs = Date.now();
  let skippedOutside24h = 0;
  const skippedOutside24hByChannel = { fb_dm: 0, ig_dm: 0 };

  // 1. Facebook Organic & Ad Post Comments (includes dark/promoted ad posts via effective_object_story_id)
  if (activeChannels.has('fb_comment') && pageToken && pageId) {
    const seenFbCommentIds = new Set();
    const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
    const collectFbComment = (c, postId, isAd = false) => {
      const commentId = String(c.id || '').trim();
      if (!commentId || seenFbCommentIds.has(commentId)) return;
      seenFbCommentIds.add(commentId);
      const authorId = String(c.from?.id || '').trim();
      const text = String(c.message || '').trim();
      if (!text || isSelfActor(authorId, c.from?.name || '')) return;
      const cTs = c.created_time ? new Date(c.created_time).getTime() : 0;
      if (isAd && cTs && nowMs - cTs > THIRTY_DAYS_MS) return;
      const hasPageReply = (c.comments?.data || []).some((r) => isSelfActor(r.from?.id, r.from?.name || ''));
      if (hasPageReply || alreadyRepliedIds.has(commentId)) return;
      pendingEvents.push({
        platform: 'facebook',
        channel: isAd ? 'fb_ad_comment' : 'fb_comment',
        eventId: commentId,
        dedupKey: `page:comment:${commentId}`,
        commentId,
        postId,
        senderId: authorId,
        senderName: c.from?.name || '',
        text,
      });
    };

    try {
      const posts = await getGraphJson(
        `${encodeURIComponent(pageId)}/posts?fields=id,created_time,comments.limit(50){id,from,message,created_time,comments.limit(10){id,from,created_time}}&limit=15`,
        pageToken,
        fetchFn
      );
      for (const post of posts.data || []) {
        for (const c of post.comments?.data || []) {
          collectFbComment(c, post.id, false);
        }
      }
    } catch (err) {
      errors.push(`fb_comment: ${err.message}`);
    }

    // Also fetch comments on active Facebook Ad posts (dark posts not listed in /posts)
    const adToken = config.metaSystemUserToken || pageToken;
    const adAccountId = String(config.metaAdAccountId || '').trim();
    if (adToken && adAccountId) {
      try {
        const adsRes = await getGraphJson(
          `${encodeURIComponent(adAccountId)}/ads?fields=id,creative{effective_object_story_id}&limit=25`,
          adToken,
          fetchFn
        );
        const storyIds = Array.from(
          new Set(
            (adsRes.data || [])
              .map((a) => String(a.creative?.effective_object_story_id || '').trim())
              .filter(Boolean)
          )
        );
        for (const storyId of storyIds) {
          try {
            const cmtsRes = await getGraphJson(
              `${encodeURIComponent(storyId)}/comments?fields=id,from,message,created_time,comments.limit(10){id,from,created_time}&order=reverse_chronological&limit=50`,
              pageToken,
              fetchFn
            );
            for (const c of cmtsRes.data || []) {
              collectFbComment(c, storyId, true);
            }
          } catch (storyErr) {
            errors.push(`fb_ad_comment(${storyId}): ${storyErr.message}`);
          }
        }
      } catch (adErr) {
        errors.push(`fb_ad_stories: ${adErr.message}`);
      }
    }
  }

  // 2. Facebook DMs (Messenger)
  if (activeChannels.has('fb_dm') && pageToken && pageId) {
    try {
      const convs = await getGraphJson(
        `${encodeURIComponent(pageId)}/conversations?platform=messenger&fields=id,updated_time,messages.limit(5){id,from,message,created_time}&limit=20`,
        pageToken,
        fetchFn
      );
      for (const conv of convs.data || []) {
        const latest = (conv.messages?.data || [])[0];
        if (!latest) continue;
        const msgId = String(latest.id || '').trim();
        const senderId = String(latest.from?.id || '').trim();
        const text = String(latest.message || '').trim();
        if (!msgId || !senderId || !text) continue;
        if (isSelfActor(senderId, latest.from?.name || '') || alreadyRepliedIds.has(msgId)) continue;
        const msgTs = latest.created_time ? new Date(latest.created_time).getTime() : 0;
        if (msgTs && nowMs - msgTs > META_DM_WINDOW_MS) {
          skippedOutside24h += 1;
          skippedOutside24hByChannel.fb_dm += 1;
          continue;
        }
        pendingEvents.push({
          platform: 'facebook',
          channel: 'fb_dm',
          eventId: msgId,
          dedupKey: `page:dm:${msgId}`,
          senderId,
          senderName: latest.from?.name || '',
          recipientId: pageId,
          text,
        });
      }
    } catch (err) {
      errors.push(`fb_dm: ${err.message}`);
    }
  }

  // 3. Instagram Comments
  if (activeChannels.has('ig_comment') && igToken && igAccountId) {
    try {
      const media = await getGraphJson(
        `${encodeURIComponent(igAccountId)}/media?fields=id,timestamp,comments.limit(50){id,username,text,timestamp,replies.limit(10){id,username,timestamp}}&limit=15`,
        igToken,
        fetchFn
      );
      for (const m of media.data || []) {
        for (const c of m.comments?.data || []) {
          const commentId = String(c.id || '').trim();
          const username = String(c.username || '').trim();
          const text = String(c.text || '').trim();
          if (!commentId || !text || (igUsername && username.toLowerCase() === igUsername)) continue;
          const hasReply = (c.replies?.data || []).some(
            (r) => igUsername && String(r.username || '').toLowerCase() === igUsername
          );
          if (hasReply || alreadyRepliedIds.has(commentId)) continue;
          pendingEvents.push({
            platform: 'instagram',
            channel: 'ig_comment',
            eventId: commentId,
            dedupKey: `instagram:comment:${commentId}`,
            commentId,
            mediaId: m.id,
            senderId: '',
            senderName: username,
            text,
          });
        }
      }
    } catch (err) {
      errors.push(`ig_comment: ${err.message}`);
    }
  }

  // 4. Instagram DMs
  if (activeChannels.has('ig_dm') && igToken && (pageId || igAccountId)) {
    try {
      let convs = null;
      try {
        convs = await getGraphJson(
          `${encodeURIComponent(pageId || igAccountId)}/conversations?platform=instagram&fields=id,updated_time,messages.limit(5){id,from,message,created_time}&limit=20`,
          pageToken || igToken,
          fetchFn
        );
      } catch {
        convs = await getGraphJson(
          `${encodeURIComponent(igAccountId)}/conversations?platform=instagram&fields=id,updated_time,messages.limit(5){id,from,message,created_time}&limit=20`,
          igToken,
          fetchFn
        );
      }
      for (const conv of convs?.data || []) {
        const latest = (conv.messages?.data || [])[0];
        if (!latest) continue;
        const msgId = String(latest.id || '').trim();
        const senderId = String(latest.from?.id || '').trim();
        const senderName = String(latest.from?.username || latest.from?.name || '').trim();
        const text = String(latest.message || '').trim();
        if (!msgId || !senderId || !text) continue;
        if (isSelfActor(senderId, senderName) || alreadyRepliedIds.has(msgId)) continue;
        const msgTs = latest.created_time ? new Date(latest.created_time).getTime() : 0;
        if (msgTs && nowMs - msgTs > META_DM_WINDOW_MS) {
          skippedOutside24h += 1;
          skippedOutside24hByChannel.ig_dm += 1;
          continue;
        }
        pendingEvents.push({
          platform: 'instagram',
          channel: 'ig_dm',
          eventId: msgId,
          dedupKey: `instagram:dm:${msgId}`,
          senderId,
          senderName,
          recipientId: igAccountId,
          text,
        });
      }
    } catch (err) {
      errors.push(`ig_dm: ${err.message}`);
    }
  }

  const byChannel = { fb_comment: 0, fb_dm: 0, ig_comment: 0, ig_dm: 0 };
  for (const ev of pendingEvents) {
    if (byChannel[ev.channel] !== undefined) byChannel[ev.channel] += 1;
  }

  if (dryRun || pendingEvents.length === 0) {
    return {
      dryRun,
      pendingFound: pendingEvents.length,
      sent: 0,
      skipped: 0,
      skippedOutside24h,
      skippedOutside24hByChannel,
      failed: 0,
      fastPathCount: 0,
      tokensSaved: 0,
      byChannel,
      errors,
      preview: pendingEvents.slice(0, 10).map((e) => ({
        channel: e.channel,
        sender: e.senderName || e.senderId,
        text: e.text.slice(0, 80),
      })),
    };
  }

  const batch = pendingEvents.slice(0, cap);
  await setAgentState('social-reply-agent', 'Social Auto-Reply Agent (FB/IG/WA)', 'Processing', {
    skillId: 'customer-communication',
    summary: `Replying to ${batch.length} pending FB/IG message(s)`,
  });

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  let fastPathCount = 0;
  let tokensSaved = 0;
  const details = [];

  for (const event of batch) {
    const started = Date.now();
    if (!claimEvent(event.dedupKey)) {
      skipped += 1;
      continue;
    }
    const metaOut = { usedFastPath: false, tokensSaved: 0 };
    try {
      const replyText = enforceSingleLine(
        await generateMetaAutoReply(event.text, `${event.platform}:${event.channel}`, { ...deps, metaOut })
      );
      if (!replyText) throw new Error('Generated empty reply');
      const graphResp = await sendMetaReply(event, replyText, deps);
      const replyId = graphResp?.id || graphResp?.message_id || null;
      markEventStatus(event.dedupKey, 'sent');
      sent += 1;
      if (metaOut.usedFastPath) fastPathCount += 1;
      tokensSaved += metaOut.tokensSaved || 0;

      // Capture customer enquiry + phone into CRM leads & follow-ups
      try {
        await captureSocialEnquiryLead({
          clientName: event.senderName || event.senderId || '',
          platform: event.platform,
          channel: event.channel,
          text: event.text,
          eventId: event.eventId,
          autoSendWhatsApp: true,
          fetchFn: deps.fetchFn || fetch,
        });
      } catch {
        // non-blocking CRM capture
      }

      const durationMs = Date.now() - started;
      logReplyAudit({
        status: 'sent',
        platform: event.platform,
        channel: event.channel,
        eventId: event.eventId,
        replyId,
        durationMs,
      });
      await recordExecutionLog({
        eventKey: event.dedupKey,
        eventSource: `${event.channel}:batch`,
        agentName: 'Social Auto-Reply Agent (FB/IG/WA)',
        skillId: 'customer-communication',
        status: 'Completed',
        usedFastPath: metaOut.usedFastPath,
        tokensSaved: metaOut.tokensSaved,
        estimatedCostUsd: metaOut.usedFastPath ? 0 : 0.0003,
        durationMs,
      });
      details.push({
        channel: event.channel,
        sender: event.senderName || event.senderId,
        status: 'sent',
        fastPath: metaOut.usedFastPath,
        replyText,
      });
    } catch (err) {
      if (!err.httpStatus || err.httpStatus >= 500) releaseEvent(event.dedupKey);
      else markEventStatus(event.dedupKey, 'failed');
      failed += 1;
      logReplyAudit({
        status: 'failed',
        platform: event.platform,
        channel: event.channel,
        eventId: event.eventId,
        reason: err.message,
        durationMs: Date.now() - started,
      });
      details.push({
        channel: event.channel,
        sender: event.senderName || event.senderId,
        status: 'failed',
        error: err.message,
      });
    }
  }

  await setAgentState('social-reply-agent', 'Social Auto-Reply Agent (FB/IG/WA)', 'Sleeping', {
    skillId: 'customer-communication',
    summary: `Batch reply complete: ${sent} sent, ${failed} failed — returned to Sleeping`,
  });

  return {
    dryRun: false,
    pendingFound: pendingEvents.length,
    processed: batch.length,
    remainingPending: Math.max(0, pendingEvents.length - batch.length),
    sent,
    skipped,
    skippedOutside24h,
    skippedOutside24hByChannel,
    failed,
    fastPathCount,
    tokensSaved,
    byChannel,
    errors,
    details,
  };
}
