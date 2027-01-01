import express from 'express';
import { config, isManyChatConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';
import {
  generateDmChatReply,
  parseDmHistoryFromNotes,
} from '../services/metaAutoReply.js';
import { captureSocialEnquiryLead } from '../services/socialLeadCapture.js';

const router = express.Router();

const MC_HISTORY_MAX_TURNS = 10;
const mcHistoryCache = new Map();

function withTimeout(promise, ms = 2000) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    timeout,
  ]);
}

function resolveChannelMeta(body = {}) {
  const combined = `${body.channel || ''} ${body.trigger || ''} ${body.platform || ''}`.toLowerCase();
  if (
    combined.includes('insta') ||
    combined.includes('ig') ||
    Boolean(body.ig_id || body.ig_username || body.ig_last_interaction)
  ) {
    return { platform: 'instagram', channel: 'ig_dm' };
  }
  if (combined.includes('whatsapp') || combined.includes('wa') || Boolean(body.whatsapp_phone)) {
    return { platform: 'whatsapp', channel: 'whatsapp_dm' };
  }
  return { platform: 'facebook', channel: 'fb_dm' };
}

function buildManyChatResponse(text, platform = 'facebook', extra = {}) {
  const safeText = String(text || '').slice(0, 1000);
  const content = {
    ...(platform === 'instagram' ? { type: 'instagram' } : {}),
    ...(platform === 'whatsapp' ? { type: 'whatsapp' } : {}),
    messages: [{ type: 'text', text: safeText }],
  };
  return {
    version: 'v2',
    content,
    reply: safeText,
    ...extra,
  };
}

function recordLocalTurn(key, userText, replyText) {
  if (!key) return;
  const prev = mcHistoryCache.get(key) || [];
  const next = [
    ...prev,
    { role: 'user', content: String(userText || '').trim() },
    { role: 'assistant', content: String(replyText || '').trim() },
  ].slice(-MC_HISTORY_MAX_TURNS);
  mcHistoryCache.delete(key);
  mcHistoryCache.set(key, next);
  if (mcHistoryCache.size > 500) {
    const oldestKey = mcHistoryCache.keys().next().value;
    if (oldestKey) mcHistoryCache.delete(oldestKey);
  }
}

async function loadSubscriberHistory(subscriberId, phone = '') {
  const cacheKey = subscriberId || String(phone || '').replace(/\D/g, '').slice(-10);
  if (cacheKey && mcHistoryCache.has(cacheKey)) {
    const cached = mcHistoryCache.get(cacheKey);
    if (Array.isArray(cached) && cached.length > 0) {
      return cached.slice(-MC_HISTORY_MAX_TURNS);
    }
  }
  if (!supabase) return [];
  const queryDb = async () => {
    if (subscriberId) {
      const { data } = await supabase
        .from('leads')
        .select('notes')
        .ilike('notes', `%[sid:${subscriberId}]%`)
        .limit(1);
      if (data?.[0]?.notes) {
        return parseDmHistoryFromNotes(data[0].notes).slice(-MC_HISTORY_MAX_TURNS);
      }
    }
    const local10 = String(phone || '').replace(/\D/g, '').slice(-10);
    if (local10.length === 10) {
      const { data } = await supabase
        .from('leads')
        .select('notes')
        .ilike('phone', `%${local10}`)
        .limit(1);
      if (data?.[0]?.notes) {
        return parseDmHistoryFromNotes(data[0].notes).slice(-MC_HISTORY_MAX_TURNS);
      }
    }
    return [];
  };
  try {
    const turns = await withTimeout(queryDb(), 1500);
    if (Array.isArray(turns) && turns.length > 0 && cacheKey) {
      mcHistoryCache.set(cacheKey, turns);
      return turns;
    }
  } catch {
    // non-blocking
  }
  return [];
}

/**
 * Health & configuration status for ManyChat bridge
 */
router.get('/status', (_req, res) => {
  res.json({
    ok: true,
    configured: isManyChatConfigured,
    webhookUrl: `${config.publicBaseUrl}/api/webhooks/manychat`,
    supportedChannels: ['fb_dm', 'ig_dm', 'comment_to_dm', 'whatsapp'],
  });
});

/**
 * ManyChat External Request / Dynamic Content Webhook
 * Always responds quickly within ManyChat's timeout while keeping multi-turn memory.
 */
router.post('/', async (req, res) => {
  const webhookSecret = (process.env.MANYCHAT_WEBHOOK_SECRET || '').trim();
  if (webhookSecret) {
    const supplied = String(req.headers['x-manychat-secret'] || req.query.secret || '').trim();
    if (!supplied || supplied !== webhookSecret) {
      return res.status(401).json({ ok: false, error: 'Unauthorized ManyChat webhook' });
    }
  }
  const body = req.body || {};
  const { platform, channel } = resolveChannelMeta(body);
  try {
    const subscriberId = String(
      body.id || body.subscriber_id || body.contact_id || body.ig_id || ''
    ).trim();
    const firstName = String(body.first_name || '').trim();
    const lastName = String(body.last_name || '').trim();
    const clientName = String(
      body.name || body.full_name || `${firstName} ${lastName}`.trim() || body.ig_username || ''
    ).trim();
    const phone = String(body.phone || body.whatsapp_phone || '').trim();
    const incomingText = String(
      body.message ||
        body.text ||
        body.last_input_text ||
        body.comment_text ||
        body.user_message ||
        ''
    ).trim();

    if (!incomingText) {
      const greeting =
        'Hello! 😊 Thank you for messaging Guruji Travel. How can we help you with your flights, holiday packages, or visa enquiry today? ✈️';
      return res.status(200).json(buildManyChatResponse(greeting, platform, { channel, platform }));
    }

    const history = await loadSubscriberHistory(subscriberId, phone);
    const contextLabel = `${platform}:${channel}`;
    const replyText = await generateDmChatReply(incomingText, contextLabel, {
      history,
      senderName: clientName,
    });

    const cacheKey = subscriberId || String(phone || '').replace(/\D/g, '').slice(-10);
    recordLocalTurn(cacheKey, incomingText, replyText);

    const combinedText =
      phone && !incomingText.includes(phone)
        ? `${incomingText} (Phone: ${phone})`
        : incomingText;

    // Cap CRM write wait at 1.8s so ManyChat never hits its Dynamic Content timeout
    try {
      await withTimeout(
        captureSocialEnquiryLead({
          clientName,
          senderId: subscriberId,
          platform: platform === 'whatsapp' ? 'facebook' : platform,
          channel: channel === 'whatsapp_dm' ? 'fb_dm' : channel,
          text: combinedText,
          replyText,
          eventId: `mc_${subscriberId || Date.now()}_${Date.now()}`,
          createdAt: new Date().toISOString(),
          autoSendWhatsApp: true,
        }),
        1800
      );
    } catch (err) {
      console.warn('[ManyChat CRM Capture]', err.message);
    }

    return res.status(200).json(buildManyChatResponse(replyText, platform, { channel, platform }));
  } catch (err) {
    console.error('[ManyChat Webhook Error]', err);
    const fallback =
      'Thank you for messaging Guruji Travel! 😊 Please share your travel route and dates, and our team will get back to you shortly. ✈️';
    return res.status(200).json(buildManyChatResponse(fallback, platform, { error: err.message }));
  }
});

/**
 * Outbound send via ManyChat Public API (requires Account-level MANYCHAT_API_KEY)
 */
router.post('/send', async (req, res) => {
  try {
    const { subscriber_id, text, message_tag = 'ACCOUNT_UPDATE' } = req.body || {};
    if (!config.manychatApiKey) {
      return res.status(400).json({ error: 'MANYCHAT_API_KEY is not configured' });
    }
    if (!subscriber_id || !text) {
      return res.status(400).json({ error: 'subscriber_id and text are required' });
    }

    const mcRes = await fetch('https://api.manychat.com/fb/sending/sendContent', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.manychatApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        subscriber_id: String(subscriber_id),
        data: {
          version: 'v2',
          content: {
            messages: [{ type: 'text', text: String(text).slice(0, 2000) }],
          },
        },
        message_tag,
      }),
    });

    const data = await mcRes.json().catch(() => ({}));
    if (!mcRes.ok || data?.status === 'error') {
      return res.status(mcRes.status || 400).json({
        ok: false,
        error: data?.message || data?.details || 'ManyChat send failed',
        details: data,
      });
    }

    return res.json({ ok: true, data });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
