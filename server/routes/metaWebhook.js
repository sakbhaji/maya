import crypto from 'crypto';
import express from 'express';
import { config } from '../config.js';
import { processMetaWebhookPayload } from '../services/metaAutoReply.js';
import { handleIncomingWhatsAppWebhook } from './whatsapp.js';
import { isTriggerConfigured, triggerTask } from '../services/triggerClient.js';
import { claimReplySlot, recordIncomingWebhookEvent } from '../services/replyCoordinator.js';

const router = express.Router();

function safeTimingEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// GET /api/webhooks/meta — Meta Webhook Verification
router.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token && challenge && safeTimingEqual(token, config.metaVerifyToken)) {
    return res.status(200).type('text/plain').send(String(challenge));
  }

  return res.status(403).json({ error: 'Meta webhook verification failed' });
});

// POST /api/webhooks/meta — Meta Webhook Event Handler with X-Hub-Signature-256 validation
router.post('/', async (req, res) => {
  const appSecret = config.metaAppSecret;
  if (!appSecret) {
    console.error('[Meta Webhook] META_APP_SECRET is not configured on the server.');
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

  const payload = req.body || {};
  const objectType = payload.object || 'unknown';
  const entries = Array.isArray(payload.entry) ? payload.entry : [];

  for (const entry of entries) {
    const entryId = entry?.id || 'unknown';
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    const messaging = Array.isArray(entry?.messaging) ? entry.messaging : [];
    console.log(
      `[Meta Webhook] Received object=${objectType} entry=${entryId} changes=${changes.length} messaging=${messaging.length}`
    );
    const ch = String(objectType).toLowerCase().includes('instagram') ? 'instagram' : 'facebook';
    for (const m of messaging) {
      const txt = m?.message?.text || '';
      const mid = m?.message?.mid || '';
      const sid = m?.sender?.id || '';
      if (txt && sid) {
        claimReplySlot({ channel: ch, eventId: mid, conversationKey: sid, responder: 'gemini' });
        void recordIncomingWebhookEvent({
          channel: ch,
          eventType: 'dm',
          eventId: mid,
          conversationId: `${ch === 'instagram' ? 'ig' : 'fb'}:${sid}`,
          senderId: sid,
          text: txt,
          handledBy: 'gemini',
        });
      }
    }
    for (const c of changes) {
      const val = c?.value || {};
      const txt = val.message || val.text || '';
      const cid = val.comment_id || val.id || '';
      const sid = val.from?.id || '';
      if (txt) {
        claimReplySlot({ channel: ch, eventId: cid, conversationKey: sid || cid, responder: 'gemini' });
        void recordIncomingWebhookEvent({
          channel: ch,
          eventType: c.field || 'comment',
          eventId: cid,
          conversationId: `${ch === 'instagram' ? 'ig' : 'fb'}:${sid || cid}`,
          senderName: val.from?.name || val.from?.username || '',
          senderId: sid,
          text: txt,
          handledBy: 'gemini',
        });
      }
    }
  }

  // Optional event-driven handoff to Trigger.dev (only when explicitly enabled; falls back cleanly to direct execution)
  if (config.triggerWorkflowsEnabled && isTriggerConfigured()) {
    try {
      const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 32);
      const dispatched = await triggerTask(
        'meta-social-reply',
        { webhookPayload: payload, receivedAt: new Date().toISOString() },
        {
          idempotencyKey: `meta-webhook-${payloadHash}`,
          tags: ['meta-webhook', objectType],
        }
      );
      if (dispatched.triggered) {
        console.log(`[Meta Webhook] Dispatched to Trigger.dev run=${dispatched.runId}`);
        return res.status(200).type('text/plain').send('EVENT_RECEIVED');
      }
      console.warn(`[Meta Webhook] Trigger.dev dispatch fell back to direct execution: ${dispatched.error}`);
    } catch (err) {
      console.warn(`[Meta Webhook] Trigger.dev error, falling back to direct execution: ${err.message}`);
    }
  }

  // Direct execution (existing working path): await before returning 200 so Vercel does not freeze mid-reply
  try {
    if (String(objectType).toLowerCase() === 'whatsapp_business_account') {
      await handleIncomingWhatsAppWebhook(payload);
    } else {
      await processMetaWebhookPayload(payload);
    }
  } catch (err) {
    console.error(`[Meta Webhook] Auto-reply processing error: ${err.message}`);
  }

  return res.status(200).type('text/plain').send('EVENT_RECEIVED');
});

export default router;
