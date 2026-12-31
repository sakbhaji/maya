import express from 'express';
import { config, isPlivoConfigured, isWhatsAppConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';

const router = express.Router();

function toUiStatus(dbStatus) {
  const s = String(dbStatus || '').trim().toLowerCase();
  if (s === 'scheduled' || s === 'pending') return 'Pending';
  if (s === 'sent') return 'Sent';
  if (s === 'done' || s === 'completed') return 'Completed';
  if (s === 'cancelled' || s === 'canceled') return 'Cancelled';
  return 'Pending';
}

function toDbStatus(uiStatus) {
  const s = String(uiStatus || '').trim().toLowerCase();
  if (s === 'pending' || s === 'scheduled') return 'scheduled';
  if (s === 'completed' || s === 'done' || s === 'sent') return 'done';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  return 'scheduled';
}

function getBaseUrl(req) {
  if (config.publicBaseUrl && !config.publicBaseUrl.includes('localhost')) {
    return config.publicBaseUrl;
  }
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (host && !host.includes('localhost')) {
    const proto = req.headers['x-forwarded-proto'] || 'https';
    return `${proto}://${host}`;
  }
  return config.publicBaseUrl;
}

// GET /api/followups — List all scheduled follow-ups
router.get('/', async (req, res) => {
  if (!supabase) {
    return res.json({
      items: [],
      counts: { total: 0, pending: 0, dueToday: 0, sent: 0, completed: 0 },
    });
  }

  try {
    const { data, error } = await supabase
      .from('follow_ups')
      .select('*')
      .order('scheduled_for', { ascending: true });
    if (error) throw error;

    const allItems = (data || []).map((row) => ({
      ...row,
      status: toUiStatus(row.status),
    }));

    const statusFilter = req.query.status;
    const items =
      statusFilter && statusFilter !== 'All'
        ? allItems.filter((i) => i.status === statusFilter)
        : allItems;

    const todayStr = new Date().toISOString().slice(0, 10);

    const counts = {
      total: allItems.length,
      pending: allItems.filter((i) => i.status === 'Pending').length,
      dueToday: allItems.filter(
        (i) => i.status === 'Pending' && String(i.due_date || i.scheduled_for || '').slice(0, 10) <= todayStr
      ).length,
      sent: allItems.filter((i) => i.status === 'Sent').length,
      completed: allItems.filter((i) => i.status === 'Completed').length,
    };

    res.json({ items, counts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/followups — Schedule a new follow-up
router.post('/', async (req, res) => {
  if (!supabase) {
    return res.status(400).json({ error: 'Supabase is not configured.' });
  }

  const { client_name, phone, channel, scheduled_for, message_draft, lead_id } = req.body || {};
  if (!client_name || !String(client_name).trim()) {
    return res.status(400).json({ error: 'Client name is required.' });
  }

  try {
    let resolvedLeadId = lead_id || null;
    if (!resolvedLeadId) {
      const cleanName = String(client_name).trim();
      const { data: matched } = await supabase
        .from('leads')
        .select('id')
        .ilike('client_name', `%${cleanName}%`)
        .limit(1);
      if (matched && matched[0]?.id) {
        resolvedLeadId = matched[0].id;
      } else {
        const { data: fallbackLead } = await supabase
          .from('leads')
          .insert({
            client_name: cleanName,
            phone: phone ? String(phone).trim() : null,
            source: 'WhatsApp',
            service_interest: 'Flight',
            temperature: 'Warm',
            status: 'New',
          })
          .select('id')
          .single();
        resolvedLeadId = fallbackLead?.id || null;
      }
    }

    const scheduledFor = scheduled_for || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const safeChannel = ['WhatsApp', 'Call', 'Email'].includes(channel) ? channel : 'WhatsApp';
    const cleanDraft = message_draft ? String(message_draft).trim() : null;
    const payload = {
      client_name: String(client_name).trim(),
      phone: phone ? String(phone).trim() : null,
      channel: safeChannel,
      due_date: scheduledFor.slice(0, 10),
      next_action: (cleanDraft || `${safeChannel} follow-up with ${String(client_name).trim()}`).slice(0, 240),
      scheduled_for: scheduledFor,
      message_draft: cleanDraft,
      lead_id: resolvedLeadId,
      status: 'scheduled',
    };

    const { data, error } = await supabase.from('follow_ups').insert(payload).select('*').single();
    if (error) throw error;

    res.status(201).json({ ...data, status: toUiStatus(data.status) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/followups/:id — Update status, schedule time, or draft
router.patch('/:id', async (req, res) => {
  if (!supabase) {
    return res.status(400).json({ error: 'Supabase is not configured.' });
  }

  const { id } = req.params;
  const allowed = ['status', 'scheduled_for', 'channel', 'message_draft', 'phone', 'client_name'];
  const updates = { updated_at: new Date().toISOString() };

  for (const key of allowed) {
    if (req.body?.[key] !== undefined) {
      updates[key] = key === 'status' ? toDbStatus(req.body[key]) : req.body[key];
    }
  }
  if (updates.scheduled_for) {
    updates.due_date = String(updates.scheduled_for).slice(0, 10);
  }

  try {
    const { data, error } = await supabase
      .from('follow_ups')
      .update(updates)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw error;
    res.json({ ...data, status: toUiStatus(data.status) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/followups/:id/execute — Trigger live Call (Plivo) or WhatsApp message now
router.post('/:id/execute', async (req, res) => {
  if (!supabase) {
    return res.status(400).json({ error: 'Supabase is not configured.' });
  }

  try {
    const { data: item, error } = await supabase
      .from('follow_ups')
      .select('*')
      .eq('id', req.params.id)
      .single();
    if (error || !item) {
      return res.status(404).json({ error: 'Follow-up not found.' });
    }

    if (!item.phone) {
      return res.status(400).json({ error: 'Phone number is required to trigger Call or WhatsApp.' });
    }

    if (item.channel === 'Call') {
      if (!isPlivoConfigured) {
        return res.status(400).json({ error: 'Plivo credentials are not configured in environment.' });
      }
      const authHeader =
        'Basic ' + Buffer.from(`${config.plivoAuthId}:${config.plivoAuthToken}`).toString('base64');
      const callRes = await fetch(
        `https://api.plivo.com/v1/Account/${encodeURIComponent(config.plivoAuthId)}/Call/`,
        {
          method: 'POST',
          headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: config.plivoPhoneNumber.replace(/\s+/g, ''),
            to: String(item.phone).replace(/\s+/g, ''),
            answer_url: `${getBaseUrl(req)}/api/calls/answer`,
            answer_method: 'POST',
          }),
        }
      );
      const callData = await callRes.json().catch(() => ({}));
      if (!callRes.ok) {
        return res.status(callRes.status).json({ error: callData.error || 'Plivo call failed.' });
      }

      await supabase
        .from('follow_ups')
        .update({ status: 'done', updated_at: new Date().toISOString() })
        .eq('id', item.id);

      return res.json({ ok: true, channel: 'Call', message: `MAYA is calling ${item.client_name} (${item.phone})!` });
    }

    if (item.channel === 'WhatsApp') {
      if (!isWhatsAppConfigured) {
        return res.status(400).json({
          error: 'WhatsApp Cloud API token is not set yet. Add WHATSAPP_TOKEN & WHATSAPP_PHONE_NUMBER_ID in Vercel.',
        });
      }
      const cleanPhone = String(item.phone).replace(/[^\d]/g, '');
      const rawDraft = String(item.message_draft || '').trim();
      const isRoboticInternalNote = /^follow\s+up\s+with\b/i.test(rawDraft);
      const text =
        rawDraft && !isRoboticInternalNote
          ? rawDraft
          : `Hi ${item.client_name}! 😊 Checking in from Guruji Travel regarding your travel enquiry — would you like us to share the latest flight options and fares?`;

      const version = config.metaGraphApiVersion || 'v27.0';
      const waRes = await fetch(
        `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.whatsappToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: cleanPhone,
            type: 'text',
            text: { body: text.slice(0, 4000) },
          }),
        }
      );
      const waData = await waRes.json().catch(() => ({}));
      if (!waRes.ok) {
        return res.status(waRes.status).json({ error: waData?.error?.message || 'WhatsApp send failed.' });
      }

      await supabase
        .from('follow_ups')
        .update({ status: 'done', updated_at: new Date().toISOString() })
        .eq('id', item.id);

      try {
        await supabase.from('whatsapp_messages').insert({
          wa_message_id: waData?.messages?.[0]?.id || null,
          phone_number: `+${cleanPhone}`,
          client_name: item.client_name || null,
          lead_id: item.lead_id || null,
          direction: 'Outbound',
          message_text: text,
          replied_by_maya: true,
          delivery_status: 'Sent',
        });
      } catch {
        // non-blocking
      }

      return res.json({ ok: true, channel: 'WhatsApp', message: `WhatsApp follow-up sent to ${item.client_name}!` });
    }

    return res.status(400).json({ error: `Direct execution is supported for Call and WhatsApp channels.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
