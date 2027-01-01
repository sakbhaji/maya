import crypto from 'crypto';
import express from 'express';
import { config, isGeminiConfigured, isWhatsAppConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { generateDmChatReply, sanitizeDmReply } from '../services/metaAutoReply.js';
import { isEmergencyStopped } from '../services/mayaPolicy.js';
import { getOwnerProfile, handleOwnerWhatsAppCommand, isOwnerWhatsApp } from '../services/ownerBossMode.js';
import { extractTravelDetails, getActiveOwnerAlertNumber, sendOwnerLeadAlert } from '../services/socialLeadCapture.js';
import {
  claimReplySlot,
  recordIncomingWebhookEvent,
  recordMessageDeliveryStatus,
} from '../services/replyCoordinator.js';
import { cancelPendingLeadFollowups } from '../services/agentScheduler.js';
import {
  buildWhatsAppFlowMessage,
  getWhatsAppFlowOverview,
  processWhatsAppFlowTurn,
  setWhatsAppFlowEnabled,
} from '../services/whatsappFlowEngine.js';

const router = express.Router();

const WA_DEDUP_TTL_MS = 24 * 60 * 60 * 1000;
const processedWaMsgIds = new Map();

function claimWaMessage(msgId) {
  if (!msgId) return true;
  const now = Date.now();
  const prev = processedWaMsgIds.get(msgId);
  if (prev && now - prev < WA_DEDUP_TTL_MS) return false;
  processedWaMsgIds.set(msgId, now);
  if (processedWaMsgIds.size > 5000) {
    for (const [k, ts] of processedWaMsgIds.entries()) {
      if (now - ts > WA_DEDUP_TTL_MS || processedWaMsgIds.size > 5000) processedWaMsgIds.delete(k);
    }
  }
  return true;
}

export async function sendWhatsAppText(toPhone, text) {
  if (!isWhatsAppConfigured) {
    throw new Error('WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are required in .env.');
  }

  const version = config.metaGraphApiVersion || 'v27.0';
  const cleanPhone = String(toPhone).replace(/[^\d]/g, '');
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.whatsappToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: cleanPhone,
      type: 'text',
      text: { body: String(text || '').slice(0, 4000) },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `WhatsApp Cloud API error (${res.status})`);
  }
  return data;
}

export async function sendWhatsAppInteractive(toPhone, interactive) {
  if (!isWhatsAppConfigured) {
    throw new Error('WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are required in .env.');
  }

  const version = config.metaGraphApiVersion || 'v27.0';
  const cleanPhone = String(toPhone).replace(/[^\d]/g, '');
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.whatsappToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: cleanPhone,
      type: 'interactive',
      interactive,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `WhatsApp Interactive API error (${res.status})`);
  }
  return data;
}

/**
 * Mark an incoming WhatsApp message as read (blue ticks) and display the native
 * "typing..." indicator at the top of the chat for up to 25 seconds (cleared automatically
 * as soon as MAYA sends her reply). Free status update — never billed as a message.
 */
async function sendWhatsAppTypingIndicator(messageId) {
  if (!messageId || !isWhatsAppConfigured) return false;
  try {
    const version = config.metaGraphApiVersion || 'v27.0';
    const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.whatsappToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          status: 'read',
          message_id: String(messageId),
          typing_indicator: { type: 'text' },
        }),
        signal: controller.signal,
      });
      return res.ok;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

/**
 * Download a WhatsApp voice note / audio media via Meta Graph API and transcribe via Gemini.
 */
async function transcribeWhatsAppAudio(mediaId) {
  if (!mediaId || !isWhatsAppConfigured || !isGeminiConfigured) return '';
  try {
    const version = config.metaGraphApiVersion || 'v27.0';
    const metaRes = await fetch(
      `https://graph.facebook.com/${version}/${encodeURIComponent(mediaId)}`,
      { headers: { Authorization: `Bearer ${config.whatsappToken}` } }
    );
    const metaJson = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok || !metaJson?.url) return '';

    const audioRes = await fetch(metaJson.url, {
      headers: { Authorization: `Bearer ${config.whatsappToken}` },
    });
    if (!audioRes.ok) return '';
    const arrBuf = await audioRes.arrayBuffer();
    const base64 = Buffer.from(arrBuf).toString('base64');
    const mimeType = String(metaJson.mime_type || audioRes.headers.get('content-type') || 'audio/ogg').split(';')[0].trim();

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
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: 'Transcribe this WhatsApp voice note accurately in the exact language spoken (Hindi, Hinglish, Punjabi, or English). Output ONLY the clean transcript text.',
            },
            { inlineData: { mimeType, data: base64 } },
          ],
        },
      ],
      generationConfig: { temperature: 0, maxOutputTokens: 256 },
    };

    for (const url of endpoints) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        const transcript = (data.candidates?.[0]?.content?.parts || [])
          .filter((p) => p.text)
          .map((p) => p.text)
          .join(' ')
          .trim();
        if (transcript) return transcript;
      }
    }
  } catch (err) {
    console.warn('[WhatsApp voice note transcription failed]', err.message);
  }
  return '';
}

const SUPPORTED_VISION_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
]);
const MAX_WA_MEDIA_BYTES = 12 * 1024 * 1024; // 12 MB serverless safety cap

/**
 * Download a WhatsApp image or PDF document via Meta Graph API and read it with Gemini Vision.
 * Strictly extracts ONLY clearly visible facts (never guesses or invents missing info).
 */
async function analyzeWhatsAppMedia(mediaId, { mediaType = 'image', caption = '', filename = '' } = {}) {
  if (!mediaId || !isWhatsAppConfigured || !isGeminiConfigured) return '';
  try {
    const version = config.metaGraphApiVersion || 'v27.0';
    const metaRes = await fetch(
      `https://graph.facebook.com/${version}/${encodeURIComponent(mediaId)}`,
      { headers: { Authorization: `Bearer ${config.whatsappToken}` } }
    );
    const metaJson = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok || !metaJson?.url) return '';

    const declaredSize = Number(metaJson.file_size || 0);
    if (declaredSize > MAX_WA_MEDIA_BYTES) {
      return `File too large (${Math.round(declaredSize / (1024 * 1024))} MB) to auto-read.`;
    }

    const rawMime = String(metaJson.mime_type || (mediaType === 'document' ? 'application/pdf' : 'image/jpeg'))
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!SUPPORTED_VISION_MIMES.has(rawMime)) {
      return filename ? `Received unsupported file format (${filename}, ${rawMime}).` : `Received unsupported file (${rawMime}).`;
    }

    const fileRes = await fetch(metaJson.url, {
      headers: { Authorization: `Bearer ${config.whatsappToken}` },
    });
    if (!fileRes.ok) return '';
    const arrBuf = await fileRes.arrayBuffer();
    if (arrBuf.byteLength > MAX_WA_MEDIA_BYTES) {
      return 'File exceeds 12 MB limit for automatic reading.';
    }
    const base64 = Buffer.from(arrBuf).toString('base64');
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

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

    const promptText = [
      `Analyze this WhatsApp ${mediaType === 'document' ? 'PDF document' : 'image'} sent to Guruji Travel (Canada).`,
      caption ? `Sender caption: "${caption}"` : '',
      filename ? `Filename: ${filename}` : '',
      'Extract ONLY clearly visible facts: document type (passport, flight ticket/itinerary screenshot, visa letter, payment receipt, ad poster, or general photo), passenger names, route/airports, dates, airline/flight numbers, visible fares/amounts, or key message text.',
      'STRICT RULE: Do NOT guess, hallucinate, or invent any number, PNR, date, or detail that is not clearly visible. Reply in 2-5 concise bullet lines.',
    ]
      .filter(Boolean)
      .join('\n');

    const payload = {
      contents: [
        {
          role: 'user',
          parts: [{ text: promptText }, { inlineData: { mimeType, data: base64 } }],
        },
      ],
      generationConfig: { temperature: 0, maxOutputTokens: 320 },
    };

    for (const url of endpoints) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        const summary = (data.candidates?.[0]?.content?.parts || [])
          .filter((p) => p.text)
          .map((p) => p.text)
          .join(' ')
          .trim();
        if (summary) return summary;
      }
    }
  } catch (err) {
    console.warn(`[WhatsApp ${mediaType} analysis failed]`, err.message);
  }
  return '';
}

async function loadWhatsAppHistory(phoneDigits, limit = 10) {
  if (!supabase || !phoneDigits) return [];
  try {
    const tail10 = String(phoneDigits).replace(/[^\d]/g, '').slice(-10);
    if (!tail10) return [];
    const { data } = await supabase
      .from('whatsapp_messages')
      .select('direction, message_text, created_at')
      .ilike('phone_number', `%${tail10}%`)
      .order('created_at', { ascending: false })
      .limit(limit);
    return (data || [])
      .slice()
      .reverse()
      .filter((m) => m.message_text)
      .map((m) => ({
        role: m.direction === 'Outbound' ? 'assistant' : 'user',
        content: String(m.message_text).trim(),
        created_at: m.created_at || null,
      }));
  } catch {
    return [];
  }
}

function safeTimingEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// GET /api/whatsapp/webhook — Meta Webhook Verification
router.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token && challenge && safeTimingEqual(token, config.whatsappVerifyToken)) {
    return res.status(200).send(String(challenge));
  }
  return res.sendStatus(403);
});

const QUOTE_SERVICE_MAP = {
  flight: 'Flight',
  tour: 'Holiday Package',
  package: 'Holiday Package',
  visa: 'Visa',
  hotel: 'Hotel',
};

export function parseIsoTravelDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const parsed = Date.parse(s);
  if (!Number.isFinite(parsed)) return null;
  // Require an explicit 4-digit year so vague strings like "16th feb" don't guess the wrong year
  if (!/\b20\d{2}\b/.test(s)) return null;
  // Use local calendar components to avoid UTC offset shifting dates back one day
  const d = new Date(parsed);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function parsePassengerCount(raw) {
  const s = String(raw || '').trim();
  if (!s) return 1;
  const m = s.match(/\b(\d{1,2})\b/);
  const n = m ? Number(m[1]) : 1;
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(50, Math.round(n));
}

export function buildAutoDraftQuotePayload({
  leadId = null,
  clientName = 'WhatsApp Client',
  phone = '',
  serviceLabel = '',
  alertRoute = '',
  alertMonth = '',
  alertTravellers = '',
  vars = {},
  summaryNote = '',
}) {
  const lower = String(serviceLabel || '').toLowerCase();
  if (/existing/.test(lower)) return null;

  let serviceType = 'Flight';
  if (/visa/.test(lower)) serviceType = QUOTE_SERVICE_MAP.visa;
  else if (/tour|package/.test(lower)) serviceType = QUOTE_SERVICE_MAP.tour;
  else if (/hotel/.test(lower)) serviceType = QUOTE_SERVICE_MAP.hotel;
  else if (/flight/.test(lower)) serviceType = QUOTE_SERVICE_MAP.flight;
  else return null;

  let originCity = null;
  let destination = String(alertRoute || vars.destination || vars.route || serviceLabel || 'TBD').trim();
  const routeParts = destination.split(/\s*(?:→|->|\bto\b)\s*/i).map((p) => p.trim()).filter(Boolean);
  if (routeParts.length >= 2) {
    originCity = routeParts[0];
    destination = routeParts.slice(1).join(' → ');
  } else if (vars.applying_from && vars.visiting_country) {
    originCity = String(vars.applying_from).trim();
    destination = String(vars.visiting_country).trim();
  }
  if (!destination) destination = serviceType;

  const rawDate = vars.dates || (alertMonth && !/^n\/a/i.test(alertMonth) ? alertMonth : '');
  const travelDate = parseIsoTravelDate(rawDate);
  const passengers = serviceType === 'Visa' ? 1 : parsePassengerCount(vars.people || alertTravellers);

  const noteLines = [
    'Auto-created from completed WhatsApp enquiry flow.',
    rawDate ? `Requested dates: ${rawDate}` : null,
    vars.people ? `Travellers: ${vars.people}` : null,
    vars.selection ? `Selection: ${vars.selection}` : null,
    summaryNote ? `Summary:\n${summaryNote.slice(0, 800)}` : null,
  ].filter(Boolean);

  return {
    quote_ref: `QT-${new Date().getFullYear()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    lead_id: leadId || null,
    client_name: String(clientName || 'WhatsApp Client').trim(),
    phone: phone ? (String(phone).startsWith('+') ? String(phone) : `+${String(phone).replace(/\D/g, '')}`) : null,
    service_type: serviceType,
    origin_city: originCity,
    destination,
    travel_date: travelDate,
    return_date: null,
    passengers,
    currency: 'CAD',
    options_json: [],
    valid_until: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
    status: 'Draft',
    notes: noteLines.join('\n'),
    created_by: 'WhatsApp Flow',
  };
}

export async function handleIncomingWhatsAppWebhook(payload, deps = {}) {
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];
  const results = [];

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value || {};
      const messages = Array.isArray(value.messages) ? value.messages : [];
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];

      // Sync real-time Meta WhatsApp Cloud API delivery receipts (sent / delivered / read / failed)
      for (const st of statuses) {
        if (!st?.id) continue;
        const errMsg =
          Array.isArray(st.errors) && st.errors[0]
            ? `${st.errors[0].code || ''} ${st.errors[0].title || st.errors[0].message || ''}`.trim()
            : null;
        await recordMessageDeliveryStatus({
          messageId: st.id,
          status: st.status || 'sent',
          phone: st.recipient_id ? `+${String(st.recipient_id).replace(/[^\d]/g, '')}` : '',
          error: errMsg,
          timestamp: st.timestamp ? new Date(Number(st.timestamp) * 1000).toISOString() : new Date().toISOString(),
        });
      }

      for (const msg of messages) {
        if (!msg || !['text', 'audio', 'image', 'document', 'interactive'].includes(msg.type)) continue;
        const msgId = String(msg.id || '').trim();
        const fromPhone = String(msg.from || '').replace(/[^\d]/g, '');
        if (!fromPhone) continue;

        // 1. In-memory + Supabase dedup FIRST (prevents duplicate replies & typing indicators on Meta retries)
        if (!claimWaMessage(msgId)) {
          results.push({ msgId, to: fromPhone, status: 'skipped', reason: 'duplicate_event' });
          continue;
        }
        if (supabase && msgId) {
          try {
            const { data: dup } = await supabase
              .from('whatsapp_messages')
              .select('id')
              .eq('wa_message_id', msgId)
              .limit(1);
            if (dup && dup.length > 0) {
              results.push({ msgId, to: fromPhone, status: 'skipped', reason: 'already_logged' });
              continue;
            }
          } catch {
            // continue
          }
        }

        const isOwner = isOwnerWhatsApp(fromPhone);
        // 1a. Global Emergency Stop check for customers before showing typing indicator
        if (!isOwner) {
          const stop = await isEmergencyStopped().catch(() => ({ on: false }));
          if (stop.on) {
            results.push({ msgId, to: fromPhone, status: 'skipped', reason: 'emergency_stop' });
            continue;
          }
        }

        // 1b. Immediately show native WhatsApp "typing..." + blue ticks while MAYA reads media & drafts reply
        if (msgId && typeof deps.sendFn !== 'function' && isWhatsAppConfigured) {
          void sendWhatsAppTypingIndicator(msgId);
        }

        let interactiveReplyId = '';
        let interactiveTitle = '';
        let textBody = msg.type === 'text' ? String(msg.text?.body || '').trim() : '';
        if (msg.type === 'interactive') {
          const ir = msg.interactive?.list_reply || msg.interactive?.button_reply || null;
          interactiveReplyId = String(ir?.id || '').trim();
          interactiveTitle = String(ir?.title || '').trim();
          textBody = interactiveTitle || interactiveReplyId;
        } else if (msg.type === 'audio' && msg.audio?.id) {
          const transcript = await transcribeWhatsAppAudio(msg.audio.id);
          textBody = transcript ? `[Voice Note] ${transcript}` : '';
        } else if (msg.type === 'image' && msg.image?.id) {
          const caption = String(msg.image?.caption || '').trim();
          const analysis = await analyzeWhatsAppMedia(msg.image.id, { mediaType: 'image', caption });
          if (analysis) {
            textBody = `[Image${caption ? ` | Caption: ${caption}` : ''}] ${analysis}`;
          } else if (caption) {
            textBody = `[Image | Caption: ${caption}]`;
          } else {
            textBody = '[Image received on WhatsApp — image could not be auto-read]';
          }
        } else if (msg.type === 'document' && msg.document?.id) {
          const caption = String(msg.document?.caption || '').trim();
          const filename = String(msg.document?.filename || 'document').trim();
          const analysis = await analyzeWhatsAppMedia(msg.document.id, { mediaType: 'document', caption, filename });
          if (analysis) {
            textBody = `[Document: ${filename}${caption ? ` | Caption: ${caption}` : ''}] ${analysis}`;
          } else if (caption) {
            textBody = `[Document: ${filename} | Caption: ${caption}]`;
          } else {
            textBody = `[Document received: ${filename}]`;
          }
        }
        if (!textBody) continue;

        // 1c. Owner WhatsApp Mode (Pankaj Ji & Avadh Ji — full MAYA JARVIS chat, NEVER customer bot)
        if (isOwner) {
          const owner = getOwnerProfile(fromPhone);
          const ownerLabel = `${owner?.name || 'Owner'} (Owner)`;
          const ownerHistory = await loadWhatsAppHistory(fromPhone, 10);
          const bossReply = await handleOwnerWhatsAppCommand(textBody, { fromPhone, history: ownerHistory });
          if (isWhatsAppConfigured || typeof deps.sendFn === 'function') {
            const sent = typeof deps.sendFn === 'function'
              ? await deps.sendFn(fromPhone, bossReply)
              : await sendWhatsAppText(fromPhone, bossReply);
            if (supabase) {
              try {
                await supabase.from('whatsapp_messages').insert([
                  {
                    wa_message_id: msgId || null,
                    phone_number: `+${fromPhone}`,
                    client_name: ownerLabel,
                    direction: 'Inbound',
                    message_text: textBody,
                    replied_by_maya: false,
                    delivery_status: 'Received',
                  },
                  {
                    wa_message_id: sent?.messages?.[0]?.id || null,
                    phone_number: `+${fromPhone}`,
                    client_name: ownerLabel,
                    direction: 'Outbound',
                    message_text: bossReply,
                    replied_by_maya: true,
                    delivery_status: 'Sent',
                  },
                ]);
              } catch {
                // non-blocking
              }
            }
          }
          results.push({ msgId, to: fromPhone, status: 'owner_command', owner: owner?.name, replyText: bossReply });
          continue;
        }

        const matchedContact = contacts.find((c) => String(c.wa_id || '').replace(/[^\d]/g, '') === fromPhone) || contacts[0];
        const profileName = matchedContact?.profile?.name || `WhatsApp Client (+${fromPhone})`;
        const introducedNameMatch = textBody.match(
          /(?:\bmy\s+name\s+is|\bi\s+am|\bi'm|\bmera\s+naam|\bcall\s+me|\bthis\s+is)\s+([A-Za-z][A-Za-z.'-]{1,28}(?:\s+[A-Za-z][A-Za-z.'-]{1,20})?)/i
        );
        const introducedName = introducedNameMatch
          ? introducedNameMatch[1].replace(/\b(and|you|already|have|from|looking|want|need|hai|hoon|hu|ji)\b.*$/i, '').trim()
          : '';
        let clientName = introducedName || profileName;
        const details = extractTravelDetails(textBody);

        // 2. Load prior multi-turn WhatsApp history BEFORE logging current inbound message
        // (20 messages prevents Flight Booking flows from losing main_menu/selection across cold starts)
        const history = await loadWhatsAppHistory(fromPhone, 20);

        // 3. Upsert & enrich lead in Client CRM + schedule ADMIN quote reminder for Pankaj Ji (never premature client follow-up)
        let leadId = null;
        if (supabase) {
          const tail10 = fromPhone.slice(-10);
          const { data: existingLead } = await supabase
            .from('leads')
            .select('*')
            .ilike('phone', `%${tail10}%`)
            .limit(1)
            .maybeSingle();

          const stamp = new Date().toISOString();
          if (existingLead?.id) {
            leadId = existingLead.id;
            const patch = {};
            if (introducedName && existingLead.client_name !== introducedName) {
              patch.client_name = introducedName;
              clientName = introducedName;
            } else if (existingLead.client_name && !/^WhatsApp Client/i.test(existingLead.client_name)) {
              clientName = existingLead.client_name;
            }
            if (details.route && !existingLead.route_or_destination) patch.route_or_destination = details.route;
            if (details.travelMonth && !existingLead.travel_month) patch.travel_month = details.travelMonth;
            if (details.serviceInterest && existingLead.service_interest === 'Flight' && details.serviceInterest !== 'Flight') {
              patch.service_interest = details.serviceInterest;
            }
            if (existingLead.temperature !== 'Hot') patch.temperature = 'Hot';
            if (Object.keys(patch).length > 0) {
              await supabase.from('leads').update(patch).eq('id', existingLead.id);
              // Also keep any pending admin quote reminder in sync with real client name & route
              try {
                const resolvedRoute = patch.route_or_destination || existingLead.route_or_destination || details.route || existingLead.service_interest || 'Travel enquiry';
                const resolvedMonth = patch.travel_month || existingLead.travel_month || '';
                const updatedAdminMsg = `Namaste Pankaj Ji! New WhatsApp lead: ${clientName} (+${fromPhone}) — ${resolvedRoute}${resolvedMonth ? ` (${resolvedMonth})` : ''}. Please check best GDS fare and send quote to the client.`;
                await supabase
                  .from('follow_ups')
                  .update({
                    client_name: `Pankaj Ji — Quote for ${clientName}`,
                    next_action: updatedAdminMsg.slice(0, 240),
                    message_draft: updatedAdminMsg,
                    updated_at: stamp,
                  })
                  .eq('lead_id', existingLead.id)
                  .eq('status', 'scheduled');
              } catch {
                // non-blocking
              }
            }
          } else {
            const { data: createdLead } = await supabase
              .from('leads')
              .insert({
                client_name: clientName,
                phone: `+${fromPhone}`,
                source: 'WhatsApp',
                service_interest: details.serviceInterest || 'Flight',
                route_or_destination: details.route || null,
                travel_month: details.travelMonth || null,
                temperature: 'Hot',
                status: 'New',
                notes: `[${stamp}] [WhatsApp] ${textBody.slice(0, 260)}`,
              })
              .select('id')
              .single();
            leadId = createdLead?.id || null;

            if (leadId) {
              try {
                const ownerPhone = await getActiveOwnerAlertNumber().catch(() => config.officeAlertWhatsAppNumber || '+15873062221');
                const nextFollowUp = new Date(Date.now() + 30 * 60 * 1000).toISOString();
                const routeText = details.route || details.serviceInterest || 'Travel enquiry';
                const adminDraftMsg = `Namaste Pankaj Ji! New WhatsApp lead: ${clientName} (+${fromPhone}) — ${routeText}${details.travelMonth ? ` (${details.travelMonth})` : ''}. Please check best GDS fare and send quote to the client.`;
                await supabase.from('follow_ups').insert({
                  lead_id: leadId,
                  client_name: `Pankaj Ji — Quote for ${clientName}`,
                  phone: ownerPhone,
                  channel: 'WhatsApp',
                  due_date: nextFollowUp.slice(0, 10),
                  next_action: adminDraftMsg.slice(0, 240),
                  scheduled_for: nextFollowUp,
                  message_draft: adminDraftMsg,
                  status: 'scheduled',
                });
              } catch {
                // non-blocking
              }
            }
          }

          await supabase.from('whatsapp_messages').insert({
            wa_message_id: msgId || null,
            phone_number: `+${fromPhone}`,
            client_name: clientName,
            lead_id: leadId,
            direction: 'Inbound',
            message_text: textBody,
            replied_by_maya: false,
            delivery_status: 'Received',
          });
        }

        // 3b. Record incoming real-time webhook event for Dot/JARVIS visibility & auto-cancel pending lead follow-ups
        const optedOut = /\b(stop|unsubscribe|opt[\s-]?out|don'?t\s+message)\b/i.test(textBody);
        void recordIncomingWebhookEvent({
          channel: 'whatsapp',
          eventType: msg.type || 'text',
          eventId: msgId,
          conversationId: `wa:${fromPhone.slice(-10)}`,
          senderName: clientName,
          phone: `+${fromPhone}`,
          text: textBody,
          handledBy: 'gemini',
        });
        void cancelPendingLeadFollowups({
          phone: `+${fromPhone}`,
          leadId: leadId || '',
          reason: optedOut ? 'customer_opted_out' : 'customer_replied',
        }).catch(() => {});

        // 4. Single-reply coordination lock (prevents duplicate replies between Gemini and Dot)
        const replySlot = claimReplySlot({
          channel: 'whatsapp',
          eventId: msgId,
          conversationKey: fromPhone.slice(-10),
          responder: 'gemini',
        });
        if (!replySlot.allowed) {
          results.push({ msgId, to: fromPhone, status: 'skipped', reason: replySlot.reason, lockedBy: replySlot.lockedBy });
          continue;
        }

        // 4b. Guruji Travel Autonomous Interactive Flow (Menu -> Buttons/Lists -> Collect Input -> Handoff)
        if (isWhatsAppConfigured || typeof deps.sendFn === 'function') {
          const flowTurn = processWhatsAppFlowTurn({
            phoneDigits: fromPhone,
            textBody,
            interactiveReplyId,
            interactiveTitle,
            isFirstInbound: history.length === 0,
            history,
          });
          if (flowTurn.handled && flowTurn.outbound) {
            const out = flowTurn.outbound;
            let sent;
            if (typeof deps.sendFn === 'function') {
              sent = await deps.sendFn(fromPhone, out.kind === 'interactive' ? out.interactive : out.text, out);
            } else if (out.kind === 'interactive') {
              sent = await sendWhatsAppInteractive(fromPhone, out.interactive);
            } else {
              sent = await sendWhatsAppText(fromPhone, out.text);
            }

            if (supabase) {
              try {
                await supabase.from('whatsapp_messages').insert({
                  wa_message_id: sent?.messages?.[0]?.id || null,
                  phone_number: `+${fromPhone}`,
                  client_name: clientName,
                  lead_id: leadId,
                  direction: 'Outbound',
                  message_text: out.logText || out.text || '[Interactive Flow]',
                  replied_by_maya: true,
                  delivery_status: 'Sent',
                });
              } catch {
                // non-blocking
              }

              if (leadId && (flowTurn.leadUpdate || flowTurn.summaryNote)) {
                try {
                  const leadPatch = {
                    ...(flowTurn.leadUpdate || {}),
                    source: 'WhatsApp',
                    temperature: 'Hot',
                    updated_at: new Date().toISOString(),
                  };
                  const { data: currLead } = await supabase
                    .from('leads')
                    .select('notes, status')
                    .eq('id', leadId)
                    .maybeSingle();
                  if (flowTurn.completed) {
                    leadPatch.status = 'New';
                  }
                  if (flowTurn.summaryNote) {
                    const existingLines = String(currLead?.notes || '').split('\n');
                    const pinnedSidLines = existingLines.filter((l) => /\[(?:meta_)?sid:[^\]]+\]/i.test(l)).slice(-6);
                    const combined = [currLead?.notes, flowTurn.summaryNote].filter(Boolean).join('\n\n');
                    if (combined.length > 2500) {
                      const tail = combined.slice(-2000);
                      const missingPinned = pinnedSidLines.filter((p) => !tail.includes(p));
                      leadPatch.notes = [...missingPinned, tail].join('\n').slice(-2600);
                    } else {
                      leadPatch.notes = combined;
                    }
                  }
                  if (Object.keys(leadPatch).length > 0) {
                    await supabase.from('leads').update(leadPatch).eq('id', leadId);
                  }
                } catch {
                  // non-blocking
                }
              }
            }

            let ownerAlert = null;
            let autoDraftQuote = null;
            if (flowTurn.completed && flowTurn.summaryNote) {
              const v = flowTurn.vars || {};
              const serviceLabel = String(v.service || flowTurn.leadUpdate?.service_interest || 'Travel Enquiry')
                .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, '')
                .trim();
              const isFlight = /flight/i.test(serviceLabel);
              const isVisa = /visa/i.test(serviceLabel);
              const isExisting = /existing/i.test(serviceLabel);
              const isTour = /tour|package/i.test(serviceLabel);

              const alertRoute = isFlight
                ? (v.route || flowTurn.leadUpdate?.route_or_destination || serviceLabel)
                : isTour
                ? (v.destination || flowTurn.leadUpdate?.route_or_destination || serviceLabel)
                : isVisa
                ? (v.applying_from && v.visiting_country ? `${v.applying_from} → ${v.visiting_country}` : serviceLabel)
                : isExisting
                ? `Existing Booking — ${v.selection || 'Support'}`
                : (flowTurn.leadUpdate?.route_or_destination || serviceLabel);
              const alertMonth = isVisa
                ? 'N/A (Visa Enquiry)'
                : isExisting
                ? 'N/A'
                : (v.dates || 'Flexible / TBD');
              const alertTravellers = isVisa
                ? (v.selection || 'Visa Enquiry')
                : isExisting
                ? 'N/A'
                : (v.people || 'TBD');

              // Auto-create a pre-filled Draft Quote for Flight / Tour / Visa enquiries (non-blocking)
              const draftPayload = buildAutoDraftQuotePayload({
                leadId,
                clientName,
                phone: `+${fromPhone}`,
                serviceLabel,
                alertRoute,
                alertMonth,
                alertTravellers,
                vars: v,
                summaryNote: flowTurn.summaryNote,
              });
              if (draftPayload) {
                try {
                  if (typeof deps.quoteInsertFn === 'function') {
                    autoDraftQuote = await deps.quoteInsertFn(draftPayload);
                  } else if (supabase) {
                    let isRecentDup = false;
                    if (leadId) {
                      const sinceIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();
                      const { data: recent } = await supabase
                        .from('quotes')
                        .select('id, quote_ref')
                        .eq('lead_id', leadId)
                        .eq('created_by', 'WhatsApp Flow')
                        .eq('status', 'Draft')
                        .gte('created_at', sinceIso)
                        .limit(1);
                      if (recent && recent.length > 0) {
                        isRecentDup = true;
                        autoDraftQuote = { created: false, reason: 'recent_duplicate', quote_ref: recent[0].quote_ref };
                      }
                    }
                    if (!isRecentDup) {
                      const { data: inserted, error: qErr } = await supabase
                        .from('quotes')
                        .insert(draftPayload)
                        .select('id, quote_ref')
                        .single();
                      if (qErr) {
                        console.warn('[WhatsApp Auto-Draft Quote Skipped]', qErr.message);
                        autoDraftQuote = { created: false, error: qErr.message };
                      } else {
                        autoDraftQuote = { created: true, id: inserted?.id, quote_ref: inserted?.quote_ref };
                      }
                    }
                  }
                } catch (quoteErr) {
                  console.warn('[WhatsApp Auto-Draft Quote Error]', quoteErr.message);
                  autoDraftQuote = { created: false, error: quoteErr.message };
                }
              }

              if (isWhatsAppConfigured || typeof deps.alertFn === 'function') {
                const compactNotes = isExisting && v.booking_details
                  ? `Booking details: ${v.booking_details}`
                  : Object.entries(v)
                      .map(([k, val]) => `${k}: ${val}`)
                      .join(' | ');

                const alertPayload = {
                  leadId,
                  clientName,
                  channel: `WhatsApp (${serviceLabel})`,
                  route: alertRoute,
                  travelMonth: alertMonth,
                  travellers: alertTravellers,
                  phone: `+${fromPhone}`,
                  notes: compactNotes || flowTurn.summaryNote,
                  templateName: 'new_travel_enquiry_alert',
                  language: 'en',
                  useIataRoute: isFlight,
                  forceSend: true,
                };
                try {
                  ownerAlert = typeof deps.alertFn === 'function'
                    ? await deps.alertFn(alertPayload)
                    : typeof deps.sendFn !== 'function'
                    ? await sendOwnerLeadAlert(alertPayload)
                    : null;
                  if (ownerAlert && !ownerAlert.sent) {
                    console.error('[WhatsApp Flow Owner Alert Failed]', {
                      leadId,
                      clientName,
                      fromPhone: `+${fromPhone}`,
                      ownerAlert,
                    });
                  }
                } catch (alertErr) {
                  ownerAlert = { sent: false, status: 'exception', reason: alertErr.message };
                  console.error('[WhatsApp Flow Owner Alert Exception]', alertErr.message);
                }
              } else {
                ownerAlert = { sent: false, status: 'skipped_not_configured' };
                console.warn('[WhatsApp Flow Owner Alert Skipped] WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID not configured.');
              }
            }

            results.push({
              msgId,
              to: fromPhone,
              status: 'replied',
              flowNode: flowTurn.nodeKey,
              flowCompleted: Boolean(flowTurn.completed),
              replyText: out.logText || out.text || '',
              ...(ownerAlert ? { ownerAlert } : {}),
              ...(autoDraftQuote ? { autoDraftQuote } : {}),
            });
            continue;
          }
        }

        // 5. Generate warm multi-turn customer-safe travel-advisor reply & send via WhatsApp Cloud API
        if (isWhatsAppConfigured || typeof deps.sendFn === 'function') {
          const rawReply = await generateDmChatReply(textBody, 'whatsapp:wa_dm', {
            ...deps,
            history,
            senderName: clientName,
          });
          const replyText = sanitizeDmReply(rawReply);
          const sent = typeof deps.sendFn === 'function'
            ? await deps.sendFn(fromPhone, replyText)
            : await sendWhatsAppText(fromPhone, replyText);

          if (supabase) {
            await supabase.from('whatsapp_messages').insert({
              wa_message_id: sent?.messages?.[0]?.id || null,
              phone_number: `+${fromPhone}`,
              client_name: clientName,
              lead_id: leadId,
              direction: 'Outbound',
              message_text: replyText,
              replied_by_maya: true,
              delivery_status: 'Sent',
            });
          }
          let ownerAlert = null;
          const hasFreeTextEnquiry = Boolean(
            details.route ||
              details.travelMonth ||
              (details.serviceInterest && details.serviceInterest !== 'Flight')
          );
          if (hasFreeTextEnquiry && (isWhatsAppConfigured || typeof deps.alertFn === 'function')) {
            const alertPayload = {
              leadId,
              clientName,
              channel: 'WhatsApp',
              route: details.route || details.serviceInterest || 'Travel Enquiry',
              travelMonth: details.travelMonth || 'Flexible / TBD',
              travellers: 'TBD',
              phone: `+${fromPhone}`,
              notes: textBody,
              templateName: 'new_travel_enquiry_alert',
              language: 'en',
              useIataRoute: !details.serviceInterest || details.serviceInterest === 'Flight',
              forceSend: false,
            };
            try {
              ownerAlert = typeof deps.alertFn === 'function'
                ? await deps.alertFn(alertPayload)
                : typeof deps.sendFn !== 'function'
                ? await sendOwnerLeadAlert(alertPayload)
                : null;
              if (ownerAlert && !ownerAlert.sent && ownerAlert.status !== 'already_alerted') {
                console.error('[WhatsApp Free-Text Owner Alert Failed]', {
                  leadId,
                  clientName,
                  fromPhone: `+${fromPhone}`,
                  ownerAlert,
                });
              }
            } catch (alertErr) {
              ownerAlert = { sent: false, status: 'exception', reason: alertErr.message };
              console.error('[WhatsApp Free-Text Owner Alert Exception]', alertErr.message);
            }
          }

          results.push({
            msgId,
            to: fromPhone,
            status: 'replied',
            replyText,
            ...(ownerAlert ? { ownerAlert } : {}),
          });
        } else {
          results.push({ msgId, to: fromPhone, status: 'logged_only', reason: 'whatsapp_not_configured' });
        }
      }
    }
  }

  return {
    handled: results.length > 0,
    replied: results.filter((r) => r.status === 'replied').length,
    results,
  };
}

// POST /api/whatsapp/webhook — Receives incoming WhatsApp messages (signature-verified) & auto-replies
router.post('/webhook', async (req, res) => {
  const appSecret = config.metaAppSecret;
  if (!appSecret) {
    console.error('[WhatsApp Webhook] META_APP_SECRET is not configured on the server.');
    return res.status(500).json({ error: 'META_APP_SECRET is not configured on server' });
  }
  const signatureHeader = req.get('X-Hub-Signature-256') || '';
  if (!signatureHeader.startsWith('sha256=')) {
    return res.status(401).json({ error: 'Missing or malformed X-Hub-Signature-256 header' });
  }
  const rawBody = Buffer.isBuffer(req.rawBody)
    ? req.rawBody
    : Buffer.from(JSON.stringify(req.body || {}), 'utf8');
  const expectedSignature =
    'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  if (!safeTimingEqual(signatureHeader, expectedSignature)) {
    return res.status(401).json({ error: 'Invalid X-Hub-Signature-256 signature' });
  }

  try {
    await handleIncomingWhatsAppWebhook(req.body);
  } catch (err) {
    console.error('WhatsApp webhook error:', err.message);
  }
  return res.sendStatus(200);
});

// GET /api/whatsapp/messages — Recent WhatsApp messages for CRM / Inbox views
router.get('/messages', async (req, res) => {
  try {
    if (!supabase) return res.json([]);
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));
    const { data, error } = await supabase
      .from('whatsapp_messages')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    res.json(data || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/whatsapp/send — Send a manual or follow-up WhatsApp message to any lead
router.post('/send', async (req, res) => {
  try {
    const { phone, message, client_name, lead_id } = req.body || {};
    if (!phone || !message) {
      return res.status(400).json({ error: 'phone and message are required.' });
    }
    const sent = await sendWhatsAppText(phone, message);

    if (supabase) {
      await supabase.from('whatsapp_messages').insert({
        wa_message_id: sent?.messages?.[0]?.id || null,
        phone_number: phone,
        client_name: client_name || null,
        lead_id: lead_id || null,
        direction: 'Outbound',
        message_text: message,
        replied_by_maya: true,
        delivery_status: 'Sent',
      });
    }

    res.json({ ok: true, result: sent });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Exported helper: send an approved Meta WhatsApp template message (works outside 24h window)
export async function sendWhatsAppTemplate(
  toPhone,
  templateName,
  bodyParams = [],
  languageCode = 'en_US'
) {
  if (!isWhatsAppConfigured) {
    throw new Error('WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are required.');
  }
  const version = config.metaGraphApiVersion || 'v27.0';
  const cleanPhone = String(toPhone || '').replace(/[^\d]/g, '');
  if (!cleanPhone || cleanPhone.length < 10) {
    throw new Error('Valid recipient phone number with country code is required.');
  }
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`;

  const components =
    Array.isArray(bodyParams) && bodyParams.length > 0
      ? [
          {
            type: 'body',
            parameters: bodyParams.map((val) => ({
              type: 'text',
              text: String(val ?? '').trim().slice(0, 1000) || '-',
            })),
          },
        ]
      : [];

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.whatsappToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: cleanPhone,
      type: 'template',
      template: {
        name: String(templateName || '').trim(),
        language: { code: languageCode || 'en_US' },
        ...(components.length > 0 ? { components } : {}),
      },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `WhatsApp template send error (${res.status})`);
  }
  return data;
}

function getWabaManagementToken() {
  return config.metaSystemUserToken || config.whatsappToken || '';
}

// Exported helper: list all WhatsApp templates & live approval statuses on the WABA
export async function listWhatsAppTemplates(limit = 50) {
  const token = getWabaManagementToken();
  if (!token || !config.whatsappWabaId) {
    throw new Error('META_SYSTEM_USER_TOKEN (or WHATSAPP_TOKEN) and WHATSAPP_WABA_ID are required.');
  }
  const version = config.metaGraphApiVersion || 'v27.0';
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappWabaId)}/message_templates?fields=id,name,status,category,language,components&limit=${Math.min(100, Math.max(1, Number(limit) || 50))}`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error?.message || `Meta template list error (${resp.status})`);
  }
  return {
    ok: true,
    wabaId: config.whatsappWabaId,
    templates: (data.data || []).map((t) => ({
      id: t.id,
      name: t.name,
      status: t.status,
      category: t.category,
      language: t.language,
      body: (t.components || []).find((c) => c.type === 'BODY')?.text || '',
    })),
  };
}

// Exported helper: directly submit a new WhatsApp template to Meta WABA API for approval
export async function createWhatsAppTemplate({
  name,
  category = 'UTILITY',
  language = 'en_US',
  bodyText,
  exampleValues = [],
} = {}) {
  const token = getWabaManagementToken();
  if (!token || !config.whatsappWabaId) {
    throw new Error('META_SYSTEM_USER_TOKEN (or WHATSAPP_TOKEN) and WHATSAPP_WABA_ID are required.');
  }

  const cleanName = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 512);

  const cleanBody = String(bodyText || '').trim();
  if (!cleanName || !cleanBody) {
    throw new Error('name and bodyText are required.');
  }

  // Count {{1}}, {{2}}, ... placeholders and ensure exampleValues matches Meta's requirement
  const placeholderMatches = [...cleanBody.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  const maxVar = placeholderMatches.length > 0 ? Math.max(...placeholderMatches) : 0;
  const resolvedExamples = [];
  if (maxVar > 0) {
    for (let i = 0; i < maxVar; i++) {
      const provided = Array.isArray(exampleValues) ? String(exampleValues[i] ?? '').trim() : '';
      resolvedExamples.push(provided || `Sample${i + 1}`);
    }
  }

  const bodyComponent = {
    type: 'BODY',
    text: cleanBody,
  };
  if (resolvedExamples.length > 0) {
    bodyComponent.example = { body_text: [resolvedExamples] };
  }

  const safeCategory = ['UTILITY', 'MARKETING', 'AUTHENTICATION'].includes(String(category || '').toUpperCase())
    ? String(category).toUpperCase()
    : 'UTILITY';

  const version = config.metaGraphApiVersion || 'v27.0';
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappWabaId)}/message_templates`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: cleanName,
      category: safeCategory,
      language: String(language || 'en_US').trim(),
      components: [bodyComponent],
    }),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error?.error_user_msg || data?.error?.message || `Meta template create error (${resp.status})`);
  }
  return {
    ok: true,
    id: data.id,
    name: cleanName,
    status: data.status || 'PENDING',
    category: data.category || safeCategory,
    language: String(language || 'en_US').trim(),
  };
}

// GET /api/whatsapp/templates — List all WhatsApp templates & approval statuses on the WABA
router.get('/templates', async (_req, res) => {
  try {
    const result = await listWhatsAppTemplates(50);
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/whatsapp/templates — Submit a new WhatsApp template to Meta for approval
router.post('/templates', async (req, res) => {
  try {
    const result = await createWhatsAppTemplate(req.body || {});
    return res.status(201).json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/whatsapp/templates/send — Manually send an approved WhatsApp template
router.post('/templates/send', async (req, res) => {
  try {
    const { phone, templateName, params = [], language = 'en_US', client_name, lead_id } = req.body || {};
    if (!phone || !templateName) {
      return res.status(400).json({ error: 'phone and templateName are required.' });
    }
    const sent = await sendWhatsAppTemplate(phone, templateName, params, language);
    if (supabase) {
      await supabase.from('whatsapp_messages').insert({
        wa_message_id: sent?.messages?.[0]?.id || null,
        phone_number: phone,
        client_name: client_name || null,
        lead_id: lead_id || null,
        direction: 'Outbound',
        message_text: `[Template: ${templateName}] ${Array.isArray(params) ? params.join(' | ') : ''}`,
        replied_by_maya: true,
        delivery_status: 'Sent',
      });
    }
    return res.json({ ok: true, result: sent });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/whatsapp/flow — Inspect active Guruji Travel Interactive Flow & sessions
router.get('/flow', (_req, res) => {
  return res.json({ ok: true, ...getWhatsAppFlowOverview() });
});

// POST /api/whatsapp/flow/toggle — Enable or pause the interactive flow
router.post('/flow/toggle', (req, res) => {
  const next = setWhatsAppFlowEnabled(req.body?.enabled !== false);
  return res.json({ ok: true, enabled: next });
});

// POST /api/whatsapp/flow/test — Send main_menu interactive list to a test WhatsApp number
router.post('/flow/test', async (req, res) => {
  try {
    const phone = String(req.body?.phone || '').trim();
    if (!phone) return res.status(400).json({ ok: false, error: 'phone is required.' });
    const msg = buildWhatsAppFlowMessage('main_menu', {});
    const sent = await sendWhatsAppInteractive(phone, msg.interactive);
    return res.json({ ok: true, nodeKey: 'main_menu', result: sent });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
