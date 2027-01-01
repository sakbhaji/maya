import express from 'express';
import { config, isManyChatConfigured, isWhatsAppConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { isSelfActor, sendMetaReply } from '../services/metaAutoReply.js';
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
  let metaSenderId = '';

  lines.forEach((line, idx) => {
    const m = line.match(/^\[([^\]]+)\]\s*\[([^\]]+)\]\s*(.*)$/);
    if (!m) {
      // NEVER convert plain internal CRM notes into fake WhatsApp/IG/FB chat messages
      return;
    }

    const tsRaw = String(m[1] || '').trim();
    const tag = String(m[2] || '').trim();
    let body = String(m[3] || '').trim();

    const metaSidMatch = body.match(/^\[meta_sid:([^\]]+)\]\s*/i);
    if (metaSidMatch) {
      metaSenderId = String(metaSidMatch[1]).trim();
      body = body.slice(metaSidMatch[0].length).trim();
    }

    const sidMatch = body.match(/^\[sid:([^\]]+)\]\s*/i);
    if (sidMatch) {
      if (!senderId) senderId = String(sidMatch[1]).trim();
      body = body.slice(sidMatch[0].length).trim();
    }
    if (!body) return;

    const tagUpper = tag.toUpperCase();
    // Skip internal CRM / system / owner-alert notes so Inbox only shows real customer <-> team chats
    if (
      tagUpper.includes('CRM') ||
      tagUpper.includes('NOTE') ||
      tagUpper.includes('OWNER ALERT') ||
      tagUpper.includes('SYSTEM')
    ) {
      return;
    }
    const isOutbound =
      tagUpper.startsWith('MAYA') ||
      tagUpper.startsWith('AGENT') ||
      tagUpper.startsWith('TEAM') ||
      tagUpper.includes('REPLY') ||
      tagUpper.includes('OUTBOUND');

    let msgChannel = fallbackChannel;
    if (tagUpper.includes('IG')) msgChannel = 'instagram';
    else if (tagUpper.includes('FB')) msgChannel = 'facebook';
    else if (tagUpper.includes('WHATSAPP') || tagUpper.includes('WA')) {
      // Real WhatsApp messages ONLY come from the whatsapp_messages table — never synthesize WA chats from lead notes
      return;
    }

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

  return { messages, senderId: metaSenderId || senderId };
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

function normalizeMatchText(str = '') {
  return String(str || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactMatchText(str = '') {
  return normalizeMatchText(str).replace(/\s+/g, '');
}

async function fetchGraphConversations(endpoint, token) {
  if (!token) return [];
  const version = config.metaGraphApiVersion || 'v27.0';
  const url = `https://graph.facebook.com/${version}/${endpoint.replace(/^\/+/, '')}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data?.data) ? data.data : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolves the real Meta Graph API recipient ID (IGSID for Instagram, PSID for Facebook Messenger)
 * when a conversation was originally ingested via ManyChat (which stores ManyChat's internal subscriber_id).
 */
async function resolveMetaRecipientId({ platform, clientName = '', recentInboundTexts = [] }) {
  const pageId = String(config.metaFacebookPageId || '').trim();
  const igAccountId = String(config.metaInstagramAccountId || '').trim();
  const pageToken = config.metaPageAccessToken;
  const igToken = config.instagramAccessToken || pageToken;

  let conversations = [];
  if (platform === 'instagram') {
    const fields = 'id,updated_time,participants{id,name,username},messages.limit(6){id,from,message,created_time}';
    if (pageId && (pageToken || igToken)) {
      conversations = await fetchGraphConversations(
        `${encodeURIComponent(pageId)}/conversations?platform=instagram&fields=${fields}&limit=30`,
        pageToken || igToken
      );
    }
    if (conversations.length === 0 && igAccountId && igToken) {
      conversations = await fetchGraphConversations(
        `${encodeURIComponent(igAccountId)}/conversations?platform=instagram&fields=${fields}&limit=30`,
        igToken
      );
    }
  } else if (platform === 'facebook') {
    const fields = 'id,updated_time,participants{id,name},messages.limit(6){id,from,message,created_time}';
    if (pageId && pageToken) {
      conversations = await fetchGraphConversations(
        `${encodeURIComponent(pageId)}/conversations?platform=messenger&fields=${fields}&limit=30`,
        pageToken
      );
    }
  }

  if (conversations.length === 0) return null;

  const targetNorm = normalizeMatchText(clientName);
  const targetCompact = compactMatchText(clientName);
  const targetTokens = targetNorm.split(' ').filter((w) => w.length >= 3);
  const inboundNorms = (recentInboundTexts || [])
    .map((t) => normalizeMatchText(t))
    .filter((t) => t.length >= 3);

  let bestId = null;
  let bestScore = 0;

  for (const conv of conversations) {
    // Collect candidate non-self participants from participants list and recent inbound messages
    const candidates = new Map();
    for (const p of conv.participants?.data || []) {
      const pid = String(p?.id || '').trim();
      if (!pid || isSelfActor(pid, p?.username || p?.name || '')) continue;
      candidates.set(pid, {
        id: pid,
        names: [p?.name, p?.username].filter(Boolean),
      });
    }
    for (const msg of conv.messages?.data || []) {
      const fid = String(msg?.from?.id || '').trim();
      if (!fid || isSelfActor(fid, msg?.from?.username || msg?.from?.name || '')) continue;
      const existing = candidates.get(fid) || { id: fid, names: [] };
      if (msg?.from?.name) existing.names.push(msg.from.name);
      if (msg?.from?.username) existing.names.push(msg.from.username);
      candidates.set(fid, existing);
    }

    if (candidates.size === 0) continue;

    // Score message overlap with recent inbound messages on this lead
    let msgScore = 0;
    const convMsgs = (conv.messages?.data || [])
      .filter((m) => !isSelfActor(m?.from?.id, m?.from?.username || m?.from?.name || ''))
      .map((m) => normalizeMatchText(m?.message || ''))
      .filter(Boolean);

    for (const leadMsg of inboundNorms) {
      if (convMsgs.some((cm) => cm === leadMsg || (leadMsg.length >= 6 && (cm.includes(leadMsg) || leadMsg.includes(cm))))) {
        msgScore = Math.max(msgScore, 90);
      }
    }

    for (const cand of candidates.values()) {
      let nameScore = 0;
      for (const rawName of cand.names) {
        const cNorm = normalizeMatchText(rawName);
        const cCompact = compactMatchText(rawName);
        if (!cNorm) continue;
        if (targetNorm && (cNorm === targetNorm || cCompact === targetCompact)) {
          nameScore = Math.max(nameScore, 100);
        } else if (
          targetCompact.length >= 5 &&
          cCompact.length >= 5 &&
          (cCompact.includes(targetCompact) || targetCompact.includes(cCompact))
        ) {
          nameScore = Math.max(nameScore, 75);
        } else if (targetTokens.length > 0) {
          const overlap = targetTokens.filter((tok) => cNorm.includes(tok)).length;
          if (overlap >= 2) nameScore = Math.max(nameScore, 65);
          else if (overlap === 1 && targetTokens[0].length >= 5 && cNorm.includes(targetTokens[0])) {
            nameScore = Math.max(nameScore, 50);
          }
        }
      }

      const total = nameScore + msgScore;
      if (total > bestScore) {
        bestScore = total;
        bestId = cand.id;
      }
    }
  }

  return bestScore >= 60 ? bestId : null;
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

    const [{ data: leads, error: leadsErr }, { data: waMsgsDesc, error: waErr }] = await Promise.all([
      supabase.from('leads').select('*').order('updated_at', { ascending: false }).limit(200),
      supabase.from('whatsapp_messages').select('*').order('created_at', { ascending: false }).limit(500),
    ]);

    if (leadsErr) throw new Error(leadsErr.message);
    if (waErr) throw new Error(waErr.message);

    // Reverse to chronological order while guaranteeing we always keep the latest 500 messages
    const waMsgs = (waMsgsDesc || []).slice().reverse();

    const officeAlertTail = phoneTail10(config.officeAlertWhatsAppNumber || '+15873062221');
    const ownerPersonalTail = phoneTail10(config.ownerWhatsAppNumber || '+14168274163');
    const resolveCanonicalWaName = (tail, fallbackName) => {
      if (tail && (tail === officeAlertTail || tail === '5873062221')) return 'Pankaj Ji (Office Alerts)';
      if (tail && (tail === ownerPersonalTail || tail === '4168274163')) return 'Pankaj Ji (Owner)';
      if (tail === '7802632221') return 'Pankaj Ji (Office WhatsApp)';
      return fallbackName;
    };

    // Group WhatsApp messages by lead_id and by phone tail10
    const waByLeadId = new Map();
    const waByPhone = new Map();
    for (const m of waMsgs) {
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
            clientName: resolveCanonicalWaName(tail, m.client_name || m.phone_number),
            leadId: m.lead_id || null,
            messages: [],
          });
        } else if (m.client_name) {
          waByPhone.get(tail).clientName = resolveCanonicalWaName(tail, m.client_name);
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

      // Only real IG/FB logged messages from notes + real rows from whatsapp_messages table
      const noteMsgs = parsed.messages.filter((pm) => pm.channel === 'instagram' || pm.channel === 'facebook');

      const allMsgs = [...noteMsgs, ...waList].sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );

      if (allMsgs.length === 0) continue;

      const lastMsg = allMsgs[allMsgs.length - 1];
      // Only list channels that actually have at least 1 real message (never tag a contact as WhatsApp without real WA messages)
      const channelsSet = new Set(allMsgs.map((m) => m.channel));

      conversations.push({
        id: `lead:${lead.id}`,
        leadId: lead.id,
        clientName: lead.client_name || lead.phone || 'Unknown Contact',
        phone: lead.phone || null,
        channel: lastMsg.channel,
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
      const metaChannel = targetChannel === 'instagram' ? 'ig_dm' : 'fb_dm';
      let existingLeadNotes = '';
      if (supabase && leadId) {
        const { data: existing } = await supabase.from('leads').select('notes, client_name').eq('id', leadId).maybeSingle();
        existingLeadNotes = existing?.notes || '';
      }

      const trySendMeta = async (idToUse) =>
        sendMetaReply(
          {
            platform: targetChannel,
            channel: metaChannel,
            senderId: String(idToUse),
          },
          cleanText
        );

      let graphResp = null;
      let usedSenderId = senderId ? String(senderId).trim() : '';
      let resolvedViaLookup = false;
      let primaryErr = null;

      if (usedSenderId) {
        try {
          graphResp = await trySendMeta(usedSenderId);
        } catch (err) {
          primaryErr = err;
        }
      }

      // If senderId was missing OR was a ManyChat subscriber ID (Meta Graph returns code 100 "requested user cannot be found"),
      // auto-resolve the real Meta IGSID / PSID from the live Meta Conversations API by participant name/username or recent message.
      const isUserNotFound =
        !usedSenderId ||
        primaryErr?.graphCode === 100 ||
        /cannot be found|invalid user|no matching user|\(code 100\)/i.test(String(primaryErr?.message || ''));

      if (!graphResp && isUserNotFound) {
        const parsedNotes = parseNotesToMessages(existingLeadNotes, targetChannel);
        const recentInboundTexts = parsedNotes.messages
          .filter((m) => m.direction === 'in')
          .slice(-4)
          .map((m) => m.text);

        const resolvedId = await resolveMetaRecipientId({
          platform: targetChannel,
          clientName: clientName || '',
          recentInboundTexts,
        });

        if (resolvedId && resolvedId !== usedSenderId) {
          graphResp = await trySendMeta(resolvedId);
          usedSenderId = resolvedId;
          resolvedViaLookup = true;
        }
      }

      // Optional fallback: ManyChat Outbound API if MANYCHAT_API_KEY is configured
      if (!graphResp && isManyChatConfigured && senderId) {
        const mcRes = await fetch('https://api.manychat.com/fb/sending/sendContent', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.manychatApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            subscriber_id: String(senderId),
            data: {
              version: 'v2',
              content: {
                ...(targetChannel === 'instagram' ? { type: 'instagram' } : {}),
                messages: [{ type: 'text', text: cleanText.slice(0, 2000) }],
              },
            },
          }),
        });
        const mcData = await mcRes.json().catch(() => ({}));
        if (mcRes.ok && mcData?.status !== 'error') {
          graphResp = mcData;
        }
      }

      if (!graphResp) {
        const errDetail = primaryErr?.message || 'Could not match this contact to an active Meta DM conversation.';
        return res.status(400).json({
          ok: false,
          error: `${errDetail} (Tip: This contact's ID came from ManyChat — make sure they messaged within the last 24 hours, or reply via WhatsApp.)`,
        });
      }

      // Append outbound team reply to lead notes (and cache [meta_sid:...] when resolved so future replies are instant)
      if (supabase && leadId) {
        const tag = targetChannel === 'instagram' ? 'AGENT IG DM' : 'AGENT FB DM';
        const sidPrefix = resolvedViaLookup && usedSenderId ? `[meta_sid:${usedSenderId}] ` : '';
        const line = `[${nowIso}] [${tag}] ${sidPrefix}${cleanText}`;
        const nextNotes = existingLeadNotes ? `${existingLeadNotes}\n${line}` : line;
        await supabase.from('leads').update({ notes: nextNotes }).eq('id', leadId);
      }

      return res.json({
        ok: true,
        channel: targetChannel,
        sentAt: nowIso,
        resolvedSenderId: resolvedViaLookup ? usedSenderId : undefined,
        result: graphResp,
      });
    }

    return res.status(400).json({ ok: false, error: `Unsupported channel: ${targetChannel}` });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
