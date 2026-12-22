import express from 'express';
import { config, isManyChatConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';
import {
  generateDmChatReply,
  parseDmHistoryFromNotes,
} from '../services/metaAutoReply.js';
import { captureSocialEnquiryLead } from '../services/socialLeadCapture.js';

const router = express.Router();

function resolveChannelMeta(rawChannel = '', rawPlatform = '') {
  const combined = `${rawChannel} ${rawPlatform}`.toLowerCase();
  if (combined.includes('insta') || combined.includes('ig')) {
    return { platform: 'instagram', channel: 'ig_dm' };
  }
  if (combined.includes('whatsapp') || combined.includes('wa')) {
    return { platform: 'whatsapp', channel: 'whatsapp_dm' };
  }
  return { platform: 'facebook', channel: 'fb_dm' };
}

async function loadSubscriberHistory(subscriberId, phone = '') {
  if (!supabase) return [];
  try {
    if (subscriberId) {
      const { data } = await supabase
        .from('leads')
        .select('notes')
        .ilike('notes', `%[sid:${subscriberId}]%`)
        .limit(1);
      if (data?.[0]?.notes) {
        return parseDmHistoryFromNotes(data[0].notes).slice(-10);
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
        return parseDmHistoryFromNotes(data[0].notes).slice(-10);
      }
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
 * Receives Messenger, Instagram DM, Comment-to-DM, or WhatsApp messages from ManyChat,
 * runs MAYA Travel Advisor AI with 10-turn memory, logs to Supabase CRM,
 * and returns ManyChat v2 Dynamic Content JSON so ManyChat replies instantly.
 */
router.post('/', async (req, res) => {
  try {
    const body = req.body || {};

    // Support both ManyChat Full Subscriber Data payload and custom key-value External Request bodies
    const subscriberId = String(
      body.id || body.subscriber_id || body.contact_id || body.ig_id || ''
    ).trim();
    const firstName = String(body.first_name || '').trim();
    const lastName = String(body.last_name || '').trim();
    const clientName =
      String(body.name || body.full_name || `${firstName} ${lastName}`.trim() || body.ig_username || '').trim();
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
      return res.status(200).json({
        version: 'v2',
        content: {
          messages: [
            {
              type: 'text',
              text: 'Hello! 😊 Thank you for messaging Guruji Travel. How can we help you with your flights, holiday packages, or visa enquiry today? ✈️',
            },
          ],
        },
        reply:
          'Hello! 😊 Thank you for messaging Guruji Travel. How can we help you with your flights, holiday packages, or visa enquiry today? ✈️',
      });
    }

    const { platform, channel } = resolveChannelMeta(
      body.channel || body.trigger || '',
      body.platform || (body.ig_id || body.ig_username ? 'instagram' : 'facebook')
    );

    const history = await loadSubscriberHistory(subscriberId, phone);
    const contextLabel = `${platform}:${channel}`;
    const replyText = await generateDmChatReply(incomingText, contextLabel, {
      history,
      senderName: clientName,
    });

    // Save/enrich lead + chat turn in Supabase CRM BEFORE responding so Vercel keeps the full multi-turn memory
    const combinedText = phone && !incomingText.includes(phone)
      ? `${incomingText} (Phone: ${phone})`
      : incomingText;

    try {
      await captureSocialEnquiryLead({
        clientName,
        senderId: subscriberId,
        platform: platform === 'whatsapp' ? 'facebook' : platform,
        channel: channel === 'whatsapp_dm' ? 'fb_dm' : channel,
        text: combinedText,
        replyText,
        eventId: `mc_${subscriberId || Date.now()}_${Date.now()}`,
        createdAt: new Date().toISOString(),
        autoSendWhatsApp: false,
      });
    } catch (err) {
      console.warn('[ManyChat CRM Capture]', err.message);
    }

    // Return ManyChat v2 Dynamic Content format + plain `reply` field for Response Mapping
    return res.status(200).json({
      version: 'v2',
      content: {
        messages: [
          {
            type: 'text',
            text: replyText,
          },
        ],
      },
      reply: replyText,
      channel,
      platform,
    });
  } catch (err) {
    console.error('[ManyChat Webhook Error]', err);
    const fallback =
      'Thank you for messaging Guruji Travel! 😊 Please share your travel route and dates, and our team will get back to you shortly. ✈️';
    return res.status(200).json({
      version: 'v2',
      content: {
        messages: [{ type: 'text', text: fallback }],
      },
      reply: fallback,
      error: err.message,
    });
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
