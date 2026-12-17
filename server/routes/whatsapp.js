import express from 'express';
import { config, isWhatsAppConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { runAIAssistant } from '../aiAgent.js';

const router = express.Router();

async function sendWhatsAppText(toPhone, text) {
  if (!isWhatsAppConfigured) {
    throw new Error('WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are required in .env.');
  }

  const cleanPhone = String(toPhone).replace(/[^\d]/g, '');
  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`;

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

// GET /api/whatsapp/webhook — Meta Webhook Verification
router.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === config.whatsappVerifyToken) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

export async function handleIncomingWhatsAppWebhook(payload) {
  const entry = payload?.entry?.[0];
  const change = entry?.changes?.[0]?.value;
  const msg = change?.messages?.[0];
  const contact = change?.contacts?.[0];

  if (!msg || msg.type !== 'text') return { handled: false, reason: 'no_text_message' };

  const fromPhone = msg.from;
  const clientName = contact?.profile?.name || `WhatsApp Client (${fromPhone})`;
  const textBody = msg.text?.body?.trim();
  if (!textBody) return { handled: false, reason: 'empty_text' };

  // 1. Log inbound message to Supabase if available
  let leadId = null;
  if (supabase) {
    const { data: existingLead } = await supabase
      .from('leads')
      .select('id')
      .ilike('phone', `%${fromPhone.slice(-10)}%`)
      .limit(1)
      .maybeSingle();

    if (existingLead?.id) {
      leadId = existingLead.id;
    } else {
      const { data: createdLead } = await supabase
        .from('leads')
        .insert({
          client_name: clientName,
          phone: `+${fromPhone}`,
          source: 'WhatsApp',
          service_interest: 'Flight',
          temperature: 'Hot',
          status: 'New',
          notes: `Auto-captured from WhatsApp: ${textBody.slice(0, 200)}`,
        })
        .select('id')
        .single();
      leadId = createdLead?.id || null;
    }

    await supabase.from('whatsapp_messages').insert({
      wa_message_id: msg.id,
      phone_number: `+${fromPhone}`,
      client_name: clientName,
      lead_id: leadId,
      direction: 'Inbound',
      message_text: textBody,
      replied_by_maya: false,
      delivery_status: 'Received',
    });
  }

  // 2. Generate MAYA Hinglish reply & send via WhatsApp Cloud API
  if (isWhatsAppConfigured) {
    const prompt = `[WhatsApp Client Inquiry from ${clientName} (+${fromPhone}) — reply warmly in short Hinglish as MAYA from Guruji Travel, ask helpful travel details like route/dates/budget, do NOT expose internal CRM data] ${textBody}`;
    const aiRes = await runAIAssistant([], prompt);
    const sent = await sendWhatsAppText(fromPhone, aiRes.reply);

    if (supabase) {
      await supabase.from('whatsapp_messages').insert({
        wa_message_id: sent?.messages?.[0]?.id || null,
        phone_number: `+${fromPhone}`,
        client_name: clientName,
        lead_id: leadId,
        direction: 'Outbound',
        message_text: aiRes.reply,
        replied_by_maya: true,
        delivery_status: 'Sent',
      });
    }
    return { handled: true, replied: true, to: fromPhone };
  }

  return { handled: true, replied: false, reason: 'whatsapp_not_configured' };
}

// POST /api/whatsapp/webhook — Receives incoming WhatsApp messages & auto-replies via MAYA
router.post('/webhook', async (req, res) => {
  try {
    await handleIncomingWhatsAppWebhook(req.body);
  } catch (err) {
    console.error('WhatsApp webhook error:', err.message);
  }
  return res.sendStatus(200);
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

export default router;
