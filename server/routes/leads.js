import express from 'express';
import { db, supabase } from '../supabaseClient.js';

const router = express.Router();

function digitsOnly(phone) {
  return String(phone || '').replace(/[^\d]/g, '');
}

function last10(phone) {
  const d = digitsOnly(phone);
  return d.length >= 10 ? d.slice(-10) : d;
}

function parseJourneyNotes(notesText) {
  if (!notesText) return [];
  const lines = String(notesText)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const items = [];
  for (const line of lines) {
    // Format: [2026-12-17T10:30:00.000Z] [Quote Sent] Sent Toronto-Delhi options ($1450 CAD)
    const match = line.match(/^\[([^\]]+)\]\s*(?:\[([^\]]+)\]\s*)?(.*)$/);
    if (match && !Number.isNaN(Date.parse(match[1]))) {
      items.push({
        timestamp: match[1],
        tag: match[2] || 'Note',
        text: match[3] || '',
      });
    } else {
      items.push({
        timestamp: null,
        tag: 'Note',
        text: line,
      });
    }
  }
  return items;
}

// GET /api/leads/stats — Live MAYA auto-reply counts + CRM funnel summary
router.get('/stats', async (_req, res) => {
  try {
    const leads = await db.listLeads();
    const bookings = await db.listBookings();

    const byStatus = { New: 0, Contacted: 0, Quoted: 0, Converted: 0, Lost: 0 };
    const bySource = { WhatsApp: 0, Facebook: 0, Instagram: 0, Website: 0, Referral: 0, 'Walk-in': 0 };
    let hotLeads = 0;
    let pipelineCad = 0;

    for (const l of leads) {
      if (byStatus[l.status] !== undefined) byStatus[l.status] += 1;
      if (bySource[l.source] !== undefined) bySource[l.source] += 1;
      if ((l.temperature || '') === 'Hot') hotLeads += 1;
      if (l.status !== 'Lost') pipelineCad += Number(l.budget_cad || 0);
    }

    const replies = {
      totalSent: 0,
      totalFailed: 0,
      totalSkipped: 0,
      byChannel: {
        fb_comment: 0,
        fb_ad_comment: 0,
        fb_dm: 0,
        ig_comment: 0,
        ig_ad_comment: 0,
        ig_dm: 0,
      },
      whatsappInbound: 0,
      whatsappOutbound: 0,
      whatsappMayaReplied: 0,
      recentMetaLogs: [],
    };

    let pendingFollowUps = 0;
    let totalCalls = 0;

    if (supabase) {
      const [metaRes, waRes, fuRes, callRes] = await Promise.allSettled([
        supabase
          .from('meta_reply_logs')
          .select('id, platform, channel, status, reply_id, error_message, created_at')
          .order('created_at', { ascending: false })
          .limit(500),
        supabase
          .from('whatsapp_messages')
          .select('id, direction, replied_by_maya')
          .limit(1000),
        supabase
          .from('follow_ups')
          .select('id, status')
          .in('status', ['scheduled', 'pending', 'Pending']),
        supabase
          .from('call_logs')
          .select('id')
          .limit(1000),
      ]);

      if (metaRes.status === 'fulfilled' && Array.isArray(metaRes.value.data)) {
        const rows = metaRes.value.data;
        for (const r of rows) {
          if (r.status === 'sent') {
            replies.totalSent += 1;
            if (replies.byChannel[r.channel] !== undefined) {
              replies.byChannel[r.channel] += 1;
            }
          } else if (r.status === 'failed') {
            replies.totalFailed += 1;
          } else if (r.status === 'skipped') {
            replies.totalSkipped += 1;
          }
        }
        replies.recentMetaLogs = rows.slice(0, 20);
      }

      if (waRes.status === 'fulfilled' && Array.isArray(waRes.value.data)) {
        for (const m of waRes.value.data) {
          if (m.direction === 'Inbound') replies.whatsappInbound += 1;
          if (m.direction === 'Outbound') replies.whatsappOutbound += 1;
          if (m.replied_by_maya) replies.whatsappMayaReplied += 1;
        }
      }

      if (fuRes.status === 'fulfilled' && Array.isArray(fuRes.value.data)) {
        pendingFollowUps = fuRes.value.data.length;
      }

      if (callRes.status === 'fulfilled' && Array.isArray(callRes.value.data)) {
        totalCalls = callRes.value.data.length;
      }
    }

    res.json({
      replies,
      crm: {
        totalLeads: leads.length,
        hotLeads,
        pipelineCad,
        byStatus,
        bySource,
        totalBookings: bookings.filter((b) => b.booking_status !== 'Cancelled').length,
        pendingFollowUps,
        totalCalls,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads/website — Public website enquiry intake (gurujitravel.ca / gurujitravel.online)
router.post('/website', async (req, res) => {
  try {
    const body = req.body || {};
    const clientName = String(body.client_name || body.name || '').trim();
    const phone = String(body.phone || body.whatsapp || '').trim();
    const email = String(body.email || '').trim();
    const route = String(body.route_or_destination || body.destination || body.route || '').trim();
    const travelMonth = String(body.travel_month || body.travel_date || '').trim();
    const service = ['Flight', 'Visa', 'Hotel', 'Holiday Package'].includes(body.service_interest)
      ? body.service_interest
      : 'Flight';
    const message = String(body.notes || body.message || '').trim();

    if (!clientName && !phone && !email) {
      return res.status(400).json({ error: 'At least name, phone, or email is required.' });
    }

    const stamp = new Date().toISOString();
    const noteLine = `[${stamp}] [Website Enquiry] ${message || `Enquiry for ${service}${route ? ` (${route})` : ''}`}`;

    let existing = null;
    const phoneTail = last10(phone);
    if (supabase && (phoneTail || email)) {
      const filters = [];
      if (phoneTail) filters.push(`phone.ilike.%${phoneTail}%`);
      const safeEmail = email.replace(/[%_,.()*\\]/g, '').trim();
      if (safeEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail)) {
        filters.push(`email.ilike.${safeEmail}`);
      }
      if (filters.length > 0) {
        const { data } = await supabase
          .from('leads')
          .select('*')
          .or(filters.join(','))
          .limit(1)
          .maybeSingle();
        existing = data || null;
      }
    }

    const campaignId = String(body.campaign_id || body.utm_campaign || '').trim() || null;
    const adId = String(body.ad_id || body.utm_content || '').trim() || null;

    let lead;
    if (existing) {
      const mergedNotes = [existing.notes, noteLine].filter(Boolean).join('\n');
      lead = await db.updateLead(existing.id, {
        client_name: existing.client_name || clientName || 'Website Visitor',
        phone: existing.phone || phone || null,
        email: existing.email || email || null,
        route_or_destination: route || existing.route_or_destination,
        travel_month: travelMonth || existing.travel_month,
        temperature: 'Hot',
        notes: mergedNotes,
        ...(campaignId && !existing.campaign_id ? { campaign_id: campaignId } : {}),
        ...(adId && !existing.ad_id ? { ad_id: adId } : {}),
      });
    } else {
      lead = await db.createLead({
        client_name: clientName || phone || email || 'Website Visitor',
        phone: phone || null,
        email: email || null,
        source: 'Website',
        service_interest: service,
        route_or_destination: route || null,
        travel_month: travelMonth || null,
        budget_cad: Number(body.budget_cad) || 0,
        temperature: 'Hot',
        status: 'New',
        notes: noteLine,
        ...(campaignId ? { campaign_id: campaignId } : {}),
        ...(adId ? { ad_id: adId } : {}),
      });

      if (supabase && lead?.id) {
        const nextFollowUp = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
        const draftMsg = `Namaste ${lead.client_name} ji! Thank you for contacting Guruji Travel${route ? ` regarding ${route}` : ''}. Could you share your preferred travel dates so we can send the best options?`;
        await supabase.from('follow_ups').insert({
          lead_id: lead.id,
          client_name: lead.client_name,
          phone: lead.phone,
          channel: phone ? 'WhatsApp' : 'Email',
          due_date: nextFollowUp.slice(0, 10),
          next_action: draftMsg.slice(0, 240),
          scheduled_for: nextFollowUp,
          message_draft: draftMsg,
          status: 'scheduled',
        });
      }
    }

    res.status(201).json({ ok: true, deduplicated: Boolean(existing), lead });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/leads — List leads
router.get('/', async (req, res) => {
  try {
    const rows = await db.listLeads(req.query);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/leads/:id/journey — Full end-to-end client journey timeline
router.get('/:id/journey', async (req, res) => {
  try {
    const leadId = req.params.id;
    let lead = null;

    if (supabase) {
      const { data, error } = await supabase.from('leads').select('*').eq('id', leadId).maybeSingle();
      if (error) throw new Error(error.message);
      lead = data;
    } else {
      const all = await db.listLeads();
      lead = all.find((l) => l.id === leadId) || null;
    }

    if (!lead) {
      return res.status(404).json({ error: 'Client not found in CRM' });
    }

    const phoneTail = last10(lead.phone);
    const emailLower = String(lead.email || '').trim().toLowerCase();
    const nameLower = String(lead.client_name || '').trim().toLowerCase();

    const matchesClient = (row) => {
      if (row.lead_id && row.lead_id === lead.id) return true;
      const rPhone = last10(row.phone || row.phone_number || row.client_phone || row.from_number || row.to_number);
      if (phoneTail && rPhone && rPhone === phoneTail) return true;
      const rEmail = String(row.email || row.client_email || '').trim().toLowerCase();
      if (emailLower && rEmail && rEmail === emailLower) return true;
      const rName = String(row.client_name || '').trim().toLowerCase();
      if (nameLower && rName && rName === nameLower) return true;
      return false;
    };

    let whatsappMessages = [];
    let followUps = [];
    let callLogs = [];
    let bookings = [];
    let invoices = [];

    if (supabase) {
      const [waRes, fuRes, callRes, bkRes, invRes] = await Promise.allSettled([
        supabase.from('whatsapp_messages').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('follow_ups').select('*').order('scheduled_for', { ascending: false }).limit(200),
        supabase.from('call_logs').select('*').order('created_at', { ascending: false }).limit(100),
        supabase.from('bookings').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('invoices').select('*').order('created_at', { ascending: false }).limit(200),
      ]);

      if (waRes.status === 'fulfilled' && Array.isArray(waRes.value.data)) {
        whatsappMessages = waRes.value.data.filter(matchesClient);
      }
      if (fuRes.status === 'fulfilled' && Array.isArray(fuRes.value.data)) {
        followUps = fuRes.value.data.filter(matchesClient);
      }
      if (callRes.status === 'fulfilled' && Array.isArray(callRes.value.data)) {
        callLogs = callRes.value.data.filter(matchesClient);
      }
      if (bkRes.status === 'fulfilled' && Array.isArray(bkRes.value.data)) {
        bookings = bkRes.value.data.filter(matchesClient);
      }
      if (invRes.status === 'fulfilled' && Array.isArray(invRes.value.data)) {
        invoices = invRes.value.data.filter(matchesClient);
      }
    } else {
      const allBookings = await db.listBookings();
      bookings = allBookings.filter(matchesClient);
    }

    const timeline = [];

    // 1. Lead Captured event
    timeline.push({
      id: `lead-created-${lead.id}`,
      type: 'lead_created',
      title: `Client entered CRM via ${lead.source}`,
      detail: [
        lead.service_interest ? `Interest: ${lead.service_interest}` : null,
        lead.route_or_destination ? `Route: ${lead.route_or_destination}` : null,
        lead.travel_month ? `Month: ${lead.travel_month}` : null,
        Number(lead.budget_cad) > 0 ? `Budget: $${Number(lead.budget_cad).toLocaleString()} CAD` : null,
      ]
        .filter(Boolean)
        .join(' • '),
      status: lead.status,
      timestamp: lead.created_at,
    });

    // 2. Journey Notes parsed from lead.notes
    const parsedNotes = parseJourneyNotes(lead.notes);
    parsedNotes.forEach((n, idx) => {
      timeline.push({
        id: `note-${lead.id}-${idx}`,
        type: 'note',
        title: n.tag || 'Journey Note',
        detail: n.text,
        status: n.tag,
        timestamp: n.timestamp || lead.updated_at || lead.created_at,
      });
    });

    // 3. WhatsApp Messages
    for (const m of whatsappMessages) {
      timeline.push({
        id: `wa-${m.id}`,
        type: 'whatsapp',
        title: m.direction === 'Inbound' ? 'WhatsApp Inbound Message' : m.replied_by_maya ? 'MAYA WhatsApp Reply' : 'WhatsApp Outbound',
        detail: m.message_text,
        status: m.delivery_status || m.direction,
        timestamp: m.created_at,
      });
    }

    // 4. Follow-ups
    for (const f of followUps) {
      timeline.push({
        id: `fu-${f.id}`,
        type: 'followup',
        title: `${f.channel} Follow-up (${f.status})`,
        detail: f.message_draft || `Scheduled for ${new Date(f.scheduled_for).toLocaleString()}`,
        status: f.status,
        timestamp: f.scheduled_for || f.created_at,
      });
    }

    // 5. AI Voice Calls
    for (const c of callLogs) {
      timeline.push({
        id: `call-${c.id}`,
        type: 'call',
        title: `${c.direction} AI Call (${c.duration_seconds || 0}s)`,
        detail: c.summary || `Call ${c.status}`,
        status: c.status,
        timestamp: c.created_at,
      });
    }

    // 6. Bookings
    for (const b of bookings) {
      timeline.push({
        id: `bk-${b.id}`,
        type: 'booking',
        title: `Booking ${b.booking_ref} — ${b.service_type} (${b.destination})`,
        detail: `$${Number(b.amount_cad || 0).toLocaleString()} CAD • Payment: ${b.payment_status} • Status: ${b.booking_status}${b.airline_or_provider ? ` • ${b.airline_or_provider}` : ''}`,
        status: b.booking_status,
        timestamp: b.created_at,
      });
    }

    // 7. Invoices
    for (const inv of invoices) {
      timeline.push({
        id: `inv-${inv.id}`,
        type: 'invoice',
        title: `Invoice ${inv.invoice_number} ($${Number(inv.total_amount || 0).toLocaleString()} ${inv.currency || 'CAD'})`,
        detail: inv.notes || `Status: ${inv.status}`,
        status: inv.status,
        timestamp: inv.created_at,
      });
    }

    timeline.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));

    const totalRevenueCad = bookings
      .filter((b) => b.booking_status !== 'Cancelled')
      .reduce((sum, b) => sum + Number(b.amount_cad || 0), 0);

    res.json({
      lead,
      summary: {
        touchpoints: timeline.length,
        whatsappCount: whatsappMessages.length,
        followUpsCount: followUps.length,
        callsCount: callLogs.length,
        bookingsCount: bookings.length,
        invoicesCount: invoices.length,
        totalRevenueCad,
      },
      timeline,
      bookings,
      followUps,
      invoices,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads/:id/journey-note — Log a journey touchpoint / note (+ optional stage & follow-up)
router.post('/:id/journey-note', async (req, res) => {
  try {
    const leadId = req.params.id;
    const { tag = 'Note', note = '', status, temperature, followUpFor, followUpChannel = 'WhatsApp' } = req.body || {};

    if (!String(note).trim() && !status && !temperature && !followUpFor) {
      return res.status(400).json({ error: 'Provide a note, status update, or follow-up.' });
    }

    let existing = null;
    if (supabase) {
      const { data, error } = await supabase.from('leads').select('*').eq('id', leadId).maybeSingle();
      if (error) throw new Error(error.message);
      existing = data;
    } else {
      const all = await db.listLeads();
      existing = all.find((l) => l.id === leadId) || null;
    }

    if (!existing) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const patch = {};
    if (status) patch.status = status;
    if (temperature) patch.temperature = temperature;
    if (String(note).trim()) {
      const line = `[${new Date().toISOString()}] [${tag}] ${String(note).trim()}`;
      patch.notes = [existing.notes, line].filter(Boolean).join('\n');
    }

    const updated = Object.keys(patch).length > 0 ? await db.updateLead(leadId, patch) : existing;

    let createdFollowUp = null;
    if (followUpFor && supabase) {
      const scheduledIso = new Date(followUpFor).toISOString();
      const draftMsg = String(note).trim() || `Follow-up with ${updated.client_name}`;
      const { data: fu } = await supabase
        .from('follow_ups')
        .insert({
          lead_id: leadId,
          client_name: updated.client_name,
          phone: updated.phone,
          channel: followUpChannel,
          due_date: scheduledIso.slice(0, 10),
          next_action: draftMsg.slice(0, 240),
          scheduled_for: scheduledIso,
          message_draft: draftMsg,
          status: 'scheduled',
        })
        .select()
        .single();
      createdFollowUp = fu || null;
    }

    res.json({ ok: true, lead: updated, followUp: createdFollowUp });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/leads/:id/convert — Convert a CRM lead into a confirmed Booking in 1 click
router.post('/:id/convert', async (req, res) => {
  try {
    const leadId = req.params.id;
    let lead = null;
    if (supabase) {
      const { data, error } = await supabase.from('leads').select('*').eq('id', leadId).maybeSingle();
      if (error) throw new Error(error.message);
      lead = data;
    } else {
      const all = await db.listLeads();
      lead = all.find((l) => l.id === leadId) || null;
    }
    if (!lead) return res.status(404).json({ error: 'Lead not found' });

    const body = req.body || {};
    const booking = await db.createBooking({
      client_name: lead.client_name,
      phone: lead.phone,
      email: lead.email,
      service_type: body.service_type || lead.service_interest || 'Flight',
      origin_city: body.origin_city || 'Edmonton (YEG)',
      destination: body.destination || lead.route_or_destination || 'New Delhi (DEL)',
      travel_date: body.travel_date || null,
      return_date: body.return_date || null,
      airline_or_provider: body.airline_or_provider || null,
      lead_source: lead.source || 'WhatsApp',
      amount_cad: Number(body.amount_cad ?? lead.budget_cad ?? 0),
      profit_cad: Number(body.profit_cad ?? 0),
      payment_status: body.payment_status || 'Pending',
      booking_status: body.booking_status || 'Confirmed',
      notes: body.notes || `Converted from CRM Lead (${lead.source})`,
      ...(lead.campaign_id ? { campaign_id: lead.campaign_id } : {}),
      ...(lead.ad_id ? { ad_id: lead.ad_id } : {}),
      ...(lead.id ? { lead_id: lead.id } : {}),
    });

    const conversionNote = `[${new Date().toISOString()}] [Converted] Converted to Booking ${booking.booking_ref} ($${Number(booking.amount_cad || 0).toLocaleString()} CAD)`;
    const updatedLead = await db.updateLead(leadId, {
      status: 'Converted',
      notes: [lead.notes, conversionNote].filter(Boolean).join('\n'),
    });

    res.status(201).json({ ok: true, booking, lead: updatedLead });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', async (req, res) => {
  try {
    if (!req.body.client_name) {
      return res.status(400).json({ error: 'client_name is required' });
    }
    const created = await db.createLead(req.body);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const updated = await db.updateLead(req.params.id, req.body);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const result = await db.deleteLead(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
