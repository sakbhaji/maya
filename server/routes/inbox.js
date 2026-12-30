import express from 'express';
import { config, isWhatsAppConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { sendMetaReply } from '../services/metaAutoReply.js';
import { formatRouteWithIata } from '../services/socialLeadCapture.js';

const router = express.Router();

function parseNotesToMessages(notesText, fallbackChannel = 'instagram', fallbackTs = null) {
  if (!notesText) return { messages: [], senderId: '' };
  const lines = String(notesText)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const messages = [];
  let senderId = '';

  lines.forEach((line, idx) => {
    const m = line.match(/^\[([^\]]+)\]\s*\[([^\]]+)\]\s*(.*)$/);
    if (!m) {
      // Plain unstructured note line
      messages.push({
        id: `note_${idx}`,
        direction: 'in',
        senderLabel: 'Note',
        channel: fallbackChannel,
        channelTag: 'CRM Note',
        text: line,
        timestamp: fallbackTs || new Date().toISOString(),
      });
      return;
    }

    const tsRaw = String(m[1] || '').trim();
    const tag = String(m[2] || '').trim();
    let body = String(m[3] || '').trim();

    const sidMatch = body.match(/^\[sid:([^\]]+)\]\s*/i);
    if (sidMatch) {
      if (!senderId) senderId = String(sidMatch[1]).trim();
      body = body.slice(sidMatch[0].length).trim();
    }
    if (!body) return;

    const tagUpper = tag.toUpperCase();
    const isOutbound =
      tagUpper.startsWith('MAYA') ||
      tagUpper.startsWith('AGENT') ||
      tagUpper.startsWith('TEAM') ||
      tagUpper.includes('REPLY') ||
      tagUpper.includes('OUTBOUND');

    let msgChannel = fallbackChannel;
    if (tagUpper.includes('IG')) msgChannel = 'instagram';
    else if (tagUpper.includes('FB')) msgChannel = 'facebook';
    else if (tagUpper.includes('WHATSAPP') || tagUpper.includes('WA')) msgChannel = 'whatsapp';

    const parsedDate = Date.parse(tsRaw);
    const timestamp = Number.isNaN(parsedDate) ? fallbackTs || new Date().toISOString() : new Date(parsedDate).toISOString();

    messages.push({
      id: `n_${idx}_${parsedDate || idx}`,
      direction: isOutbound ? 'out' : 'in',
      senderLabel: tagUpper.startsWith('MAYA') ? 'MAYA AI' : isOutbound ? 'Team' : 'Customer',
      channel: msgChannel,
      channelTag: tag,
      text: body,
      timestamp,
    });
  });

  return { messages, senderId };
}

function normalizeChannel(source = '') {
  const s = String(source || '').toLowerCase();
  if (s.includes('whatsapp') || s === 'wa') return 'whatsapp';
  if (s.includes('instagram') || s === 'ig') return 'instagram';
  if (s.includes('facebook') || s === 'fb') return 'facebook';
  return 'other';
}

function phoneTail10(phone = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

// GET /api/inbox/conversations — Unified ManyChat-style Inbox (Instagram + Facebook + WhatsApp)
router.get('/conversations', async (req, res) => {
  try {
    if (!supabase) {
      return res.json({ ok: true, counts: { all: 0, whatsapp: 0, instagram: 0, facebook: 0 }, conversations: [] });
    }

    const channelFilter = String(req.query.channel || 'all').toLowerCase();
    const statusFilter = String(req.query.status || 'all').toLowerCase();
    const searchQuery = String(req.query.search || '').trim().toLowerCase();

    const [{ data: leads, error: leadsErr }, { data: waMsgs, error: waErr }] = await Promise.all([
      supabase.from('leads').select('*').order('created_at', { ascending: false }).limit(150),
      supabase.from('whatsapp_messages').select('*').order('created_at', { ascending: true }).limit(400),
    ]);

    if (leadsErr) throw new Error(leadsErr.message);
    if (waErr) throw new Error(waErr.message);

    // Group WhatsApp messages by lead_id and by phone tail10
    const waByLeadId = new Map();
    const waByPhone = new Map();
    for (const m of waMsgs || []) {
      const msgObj = {
        id: `wa_${m.id}`,
        direction: m.direction === 'Outbound' ? 'out' : 'in',
        senderLabel: m.direction === 'Outbound' ? (m.replied_by_maya ? 'MAYA AI' : 'Team') : 'Customer',
        channel: 'whatsapp',
        channelTag: m.direction === 'Outbound' ? 'WhatsApp Out' : 'WhatsApp',
        text: String(m.message_text || '').trim(),
        timestamp: m.created_at,
        deliveryStatus: m.delivery_status || null,
      };
      if (!msgObj.text) continue;

      if (m.lead_id) {
        if (!waByLeadId.has(m.lead_id)) waByLeadId.set(m.lead_id, []);
        waByLeadId.get(m.lead_id).push(msgObj);
      }
      const tail = phoneTail10(m.phone_number);
      if (tail) {
        if (!waByPhone.has(tail)) {
          waByPhone.set(tail, {
            phone: m.phone_number,
            clientName: m.client_name || m.phone_number,
            leadId: m.lead_id || null,
            messages: [],
          });
        }
        waByPhone.get(tail).messages.push(msgObj);
      }
    }

    const matchedWaTails = new Set();
    const conversations = [];

    for (const lead of leads || []) {
      const primaryChannel = normalizeChannel(lead.source);
      if (!['instagram', 'facebook', 'whatsapp'].includes(primaryChannel) && !lead.notes) continue;

      const parsed = parseNotesToMessages(lead.notes, primaryChannel === 'other' ? 'facebook' : primaryChannel, lead.created_at);
      const tail = phoneTail10(lead.phone);
      const linkedWa = [
        ...(waByLeadId.get(lead.id) || []),
        ...(tail && waByPhone.has(tail) ? waByPhone.get(tail).messages : []),
      ];
      if (tail && waByPhone.has(tail)) matchedWaTails.add(tail);

      // Deduplicate WA messages by id
      const waMap = new Map();
      for (const wm of linkedWa) waMap.set(wm.id, wm);
      const waList = Array.from(waMap.values());

      // Avoid duplicating the very first inbound WA note if already in whatsapp_messages
      const noteMsgs =
        waList.length > 0
          ? parsed.messages.filter((pm) => !(pm.channel === 'whatsapp' && pm.direction === 'in' && waList.some((w) => w.text.startsWith(pm.text.slice(0, 60)))))
          : parsed.messages;

      const allMsgs = [...noteMsgs, ...waList].sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );

      if (allMsgs.length === 0) continue;

      const lastMsg = allMsgs[allMsgs.length - 1];
      const channelsSet = new Set(allMsgs.map((m) => m.channel));
      if (primaryChannel !== 'other') channelsSet.add(primaryChannel);

      conversations.push({
        id: `lead:${lead.id}`,
        leadId: lead.id,
        clientName: lead.client_name || lead.phone || 'Unknown Contact',
        phone: lead.phone || null,
        channel: primaryChannel === 'other' ? lastMsg.channel : primaryChannel,
        channels: Array.from(channelsSet),
        senderId: parsed.senderId || null,
        route: lead.route_or_destination ? formatRouteWithIata(lead.route_or_destination) : null,
        rawRoute: lead.route_or_destination || null,
        travelMonth: lead.travel_month || null,
        serviceInterest: lead.service_interest || 'Flight',
        status: lead.status || 'New',
        temperature: lead.temperature || 'Warm',
        lastMessage: lastMsg.text,
        lastDirection: lastMsg.direction,
        lastTimestamp: lastMsg.timestamp,
        messageCount: allMsgs.length,
        messages: allMsgs,
      });
    }

    // Add standalone WhatsApp threads not linked to any CRM lead (e.g. Boss Mode or unlinked WA chats)
    for (const [tail, group] of waByPhone.entries()) {
      if (matchedWaTails.has(tail)) continue;
      const sorted = group.messages.sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );
      if (sorted.length === 0) continue;
      const lastMsg = sorted[sorted.length - 1];
      conversations.push({
        id: `wa:${tail}`,
        leadId: group.leadId || null,
        clientName: group.clientName || group.phone,
        phone: group.phone,
        channel: 'whatsapp',
        channels: ['whatsapp'],
        senderId: null,
        route: null,
        rawRoute: null,
        travelMonth: null,
        serviceInterest: 'Flight',
        status: 'New',
        temperature: 'Hot',
        lastMessage: lastMsg.text,
        lastDirection: lastMsg.direction,
        lastTimestamp: lastMsg.timestamp,
        messageCount: sorted.length,
        messages: sorted,
      });
    }

    // Sort newest conversation first (just like ManyChat Inbox)
    conversations.sort((a, b) => new Date(b.lastTimestamp).getTime() - new Date(a.lastTimestamp).getTime());

    const counts = {
      all: conversations.length,
      whatsapp: conversations.filter((c) => c.channel === 'whatsapp' || c.channels.includes('whatsapp')).length,
      instagram: conversations.filter((c) => c.channel === 'instagram' || c.channels.includes('instagram')).length,
      facebook: conversations.filter((c) => c.channel === 'facebook' || c.channels.includes('facebook')).length,
    };

    const filtered = conversations.filter((c) => {
      if (channelFilter !== 'all' && c.channel !== channelFilter && !c.channels.includes(channelFilter)) {
        return false;
      }
      if (statusFilter === 'open' && ['Converted', 'Lost', 'Closed'].includes(c.status)) return false;
      if (statusFilter === 'converted' && c.status !== 'Converted') return false;
      if (searchQuery) {
        const hay = [c.clientName, c.phone, c.route, c.rawRoute, c.lastMessage, c.channel]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });

    return res.json({ ok: true, counts, conversations: filtered });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/inbox/reply — Send a manual team reply via WhatsApp, Facebook Messenger, or Instagram DM
router.post('/reply', async (req, res) => {
  try {
    const { leadId, channel, phone, senderId, text, clientName } = req.body || {};
    const cleanText = String(text || '').trim();
    if (!cleanText) {
      return res.status(400).json({ ok: false, error: 'Message text is required.' });
    }

    const targetChannel = String(channel || '').toLowerCase();
    const nowIso = new Date().toISOString();

    if (targetChannel === 'whatsapp') {
      const cleanPhone = String(phone || '').replace(/[^\d]/g, '');
      if (!cleanPhone) {
        return res.status(400).json({ ok: false, error: 'Client phone number is required for WhatsApp reply.' });
      }
      if (!isWhatsAppConfigured) {
        return res.status(400).json({ ok: false, error: 'WhatsApp Cloud API is not configured.' });
      }
      const version = config.metaGraphApiVersion || 'v27.0';
      const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.whatsappToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: cleanPhone,
          type: 'text',
          text: { body: cleanText.slice(0, 4000) },
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error?.message || `WhatsApp send error (${resp.status})`);
      }

      if (supabase) {
        await supabase.from('whatsapp_messages').insert({
          wa_message_id: data?.messages?.[0]?.id || null,
          phone_number: `+${cleanPhone}`,
          client_name: clientName || null,
          lead_id: leadId || null,
          direction: 'Outbound',
          message_text: cleanText,
          replied_by_maya: false,
          delivery_status: 'Sent',
        });
      }

      return res.json({ ok: true, channel: 'whatsapp', sentAt: nowIso, result: data });
    }

    if (targetChannel === 'instagram' || targetChannel === 'facebook') {
      if (!senderId) {
        return res.status(400).json({
          ok: false,
          error: 'No Meta sender ID found for this thread. Reply directly in ManyChat or switch to WhatsApp.',
        });
      }

      const metaChannel = targetChannel === 'instagram' ? 'ig_dm' : 'fb_dm';
      const graphResp = await sendMetaReply(
        {
          platform: targetChannel,
          channel: metaChannel,
          senderId: String(senderId),
        },
        cleanText
      );

      // Append outbound team reply to lead notes so it shows immediately in Inbox
      if (supabase && leadId) {
        const { data: existing } = await supabase.from('leads').select('notes').eq('id', leadId).maybeSingle();
        const tag = targetChannel === 'instagram' ? 'AGENT IG DM' : 'AGENT FB DM';
        const line = `[${nowIso}] [${tag}] ${cleanText}`;
        const nextNotes = existing?.notes ? `${existing.notes}\n${line}` : line;
        await supabase.from('leads').update({ notes: nextNotes }).eq('id', leadId);
      }

      return res.json({ ok: true, channel: targetChannel, sentAt: nowIso, result: graphResp });
    }

    return res.status(400).json({ ok: false, error: `Unsupported channel: ${targetChannel}` });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
