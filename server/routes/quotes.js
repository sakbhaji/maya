import crypto from 'crypto';
import express from 'express';
import { isWhatsAppConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { searchCheapestFlights } from '../services/flightSearch.js';
import { buildDailyOwnerReport, sendDailyOwnerReport } from '../services/dailyReportService.js';
import { cancelPendingLeadFollowups } from '../services/agentScheduler.js';
import { sendOwnerLeadAlert } from '../services/socialLeadCapture.js';
import {
  buildQuotePdfBuffer,
  buildQuoteShareUrls,
  renderQuotePublicHtml,
  verifyQuoteAccessToken,
} from '../services/quoteDocumentService.js';
import { parseCookies, verifyOwnerSessionToken } from '../middleware/authGuard.js';
import { sendWhatsAppText } from './whatsapp.js';

const router = express.Router();

// Lightweight in-memory fallback when `quotes` SQL migration has not yet been applied
const memoryQuotes = new Map();

function isMissingQuotesTable(err) {
  const msg = String(err?.message || err || '');
  const code = String(err?.code || '');
  return code === 'PGRST205' || code === '42P01' || /could not find the table|relation .* does not exist/i.test(msg);
}

function makeQuoteRef() {
  const yr = new Date().getFullYear();
  const rnd = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `QT-${yr}-${rnd}`;
}

function normalizeOptions(rawOptions = [], currency = 'CAD') {
  if (!Array.isArray(rawOptions)) return [];
  return rawOptions
    .map((opt, idx) => {
      const netFare = Number(opt?.netFare ?? opt?.net_fare ?? opt?.price ?? 0);
      const margin = Number(opt?.margin ?? opt?.margin_cad ?? 0);
      const explicitSell = opt?.sellPrice ?? opt?.sell_price;
      const sellPrice =
        explicitSell !== undefined && explicitSell !== '' && Number.isFinite(Number(explicitSell))
          ? Number(explicitSell)
          : Number((Math.max(0, netFare) + Math.max(0, margin)).toFixed(2));
      return {
        index: idx,
        airline: String(opt?.airline || 'Airline TBD').trim(),
        flightNumber: String(opt?.flightNumber || opt?.flight_number || '').trim(),
        route: String(opt?.route || '').trim(),
        departureDate: String(opt?.departureDate || opt?.departure_date || '').trim(),
        returnDate: String(opt?.returnDate || opt?.return_date || '').trim(),
        stopsLabel: String(opt?.stopsLabel || opt?.stops || 'Check stops').trim(),
        duration: String(opt?.duration || '').trim(),
        baggage: String(opt?.baggage || 'Confirm baggage').trim(),
        currency: String(opt?.currency || currency || 'CAD').toUpperCase(),
        netFare: Number(Math.max(0, netFare).toFixed(2)),
        margin: Number(Math.max(0, margin).toFixed(2)),
        sellPrice: Number(Math.max(0, sellPrice).toFixed(2)),
        source: String(opt?.source || 'manual').trim(),
        notes: String(opt?.notes || '').trim(),
      };
    })
    .filter((o) => o.airline || o.sellPrice > 0);
}

export function formatQuoteWhatsAppMessage(quote, { shareUrl = '' } = {}) {
  const firstName = String(quote.client_name || 'there').trim().split(/\s+/)[0] || 'there';
  const pax = Math.max(1, Number(quote.passengers || 1));
  const opts = Array.isArray(quote.options_json) ? quote.options_json : [];
  const lines = [
    `Namaste ${firstName} ji! 😊 Here are the best options from *Guruji Travel* (${quote.quote_ref}):`,
    `• Route: ${quote.origin_city ? `${quote.origin_city} → ` : ''}${quote.destination}`,
    quote.travel_date
      ? `• Dates: ${quote.travel_date}${quote.return_date ? ` to ${quote.return_date}` : ' (One Way)'}`
      : null,
    `• Travellers: ${pax}`,
    '',
  ].filter((l) => l !== null);

  opts.slice(0, 4).forEach((o, i) => {
    const perPerson = Number(o.sellPrice || 0);
    const total = Number((perPerson * pax).toFixed(2));
    lines.push(
      `*Option ${i + 1}: ${o.airline}*${o.flightNumber ? ` (${o.flightNumber})` : ''}`,
      `  • Price: ${o.currency || quote.currency || 'CAD'} $${perPerson.toFixed(2)}/person${pax > 1 ? ` (Total: $${total.toFixed(2)})` : ''}`,
      `  • ${[o.stopsLabel, o.duration, o.baggage].filter(Boolean).join(' • ')}`,
      o.notes ? `  • Note: ${o.notes}` : null,
      ''
    );
  });

  if (shareUrl) {
    lines.push(`📄 Compare options, download PDF & hold your seat:\n${shareUrl}`, '');
  }
  if (quote.valid_until) {
    lines.push(`⏳ Fares subject to seat availability (valid until ${String(quote.valid_until).slice(0, 10)}).`);
  } else {
    lines.push('⏳ Fares are live & subject to seat availability.');
  }
  lines.push('Reply with your preferred option number (e.g. *Option 1*) and we will hold your seat right away! ✈️');
  return lines.filter((l) => l !== null).join('\n');
}

// POST /api/quotes/search-flights — Live flight lookup via SerpApi/SearchApi (never invents fares)
router.post('/search-flights', async (req, res) => {
  try {
    const { departure, arrival, outboundDate, returnDate, adults = 1, currency = 'CAD', force = false } = req.body || {};
    if (!departure || !arrival) {
      return res.status(400).json({ ok: false, error: 'departure and arrival airports/cities are required.' });
    }
    const result = await searchCheapestFlights({
      departure,
      arrival,
      outboundDate,
      returnDate,
      adults,
      currency,
      force: Boolean(force),
    });
    return res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/quotes/daily-report — Preview Pankaj Ji's Daily Executive Briefing
router.get('/daily-report', async (req, res) => {
  try {
    const hours = Math.min(168, Math.max(1, Number(req.query.hours) || 24));
    const report = await buildDailyOwnerReport({ hours });
    return res.json(report);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/quotes/daily-report/send — Send Daily Executive Briefing to Pankaj Ji's WhatsApp
router.post('/daily-report/send', async (req, res) => {
  try {
    const { toPhone = '', hours = 24 } = req.body || {};
    const sent = await sendDailyOwnerReport({ toPhone, hours: Number(hours) || 24 });
    return res.status(sent.ok ? 200 : 400).json(sent);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/quotes — List quotes with optional lead_id, status, search filters
router.get('/', async (req, res) => {
  const { lead_id, status, search } = req.query || {};
  if (supabase) {
    try {
      let query = supabase.from('quotes').select('*').order('created_at', { ascending: false }).limit(200);
      if (lead_id) query = query.eq('lead_id', lead_id);
      if (status && status !== 'All') query = query.eq('status', status);
      if (search) {
        const q = String(search).replace(/[%_,.()*\\]/g, '').trim();
        if (q) query = query.or(`client_name.ilike.%${q}%,destination.ilike.%${q}%,quote_ref.ilike.%${q}%`);
      }
      const { data, error } = await query;
      if (!error) {
        return res.json({ ok: true, tableReady: true, quotes: data || [] });
      }
      if (!isMissingQuotesTable(error)) {
        return res.status(500).json({ ok: false, error: error.message });
      }
    } catch (err) {
      if (!isMissingQuotesTable(err)) {
        return res.status(500).json({ ok: false, error: err.message });
      }
    }
  }

  let rows = Array.from(memoryQuotes.values()).sort(
    (a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0)
  );
  if (lead_id) rows = rows.filter((q) => q.lead_id === lead_id);
  if (status && status !== 'All') rows = rows.filter((q) => q.status === status);
  if (search) {
    const q = String(search).toLowerCase();
    rows = rows.filter((r) =>
      [r.client_name, r.destination, r.quote_ref, r.phone].filter(Boolean).join(' ').toLowerCase().includes(q)
    );
  }
  return res.json({
    ok: true,
    tableReady: false,
    migrationRequired: 'Run supabase/phase1_pipeline_quotes_migration.sql in Supabase SQL Editor for permanent persistence.',
    quotes: rows,
  });
});

// POST /api/quotes — Create a new multi-option quote
router.post('/', async (req, res) => {
  try {
    const body = req.body || {};
    const clientName = String(body.client_name || '').trim();
    const destination = String(body.destination || '').trim();
    if (!clientName || !destination) {
      return res.status(400).json({ ok: false, error: 'client_name and destination are required.' });
    }
    const currency = String(body.currency || 'CAD').toUpperCase();
    const options = normalizeOptions(body.options_json || body.options || [], currency);
    const nowIso = new Date().toISOString();
    const record = {
      quote_ref: body.quote_ref || makeQuoteRef(),
      lead_id: body.lead_id || null,
      client_name: clientName,
      phone: body.phone ? String(body.phone).trim() : null,
      email: body.email ? String(body.email).trim() : null,
      service_type: ['Flight', 'Visa', 'Hotel', 'Holiday Package'].includes(body.service_type)
        ? body.service_type
        : 'Flight',
      origin_city: body.origin_city ? String(body.origin_city).trim() : null,
      destination,
      travel_date: body.travel_date || null,
      return_date: body.return_date || null,
      passengers: Math.max(1, Number(body.passengers) || 1),
      currency,
      options_json: options,
      selected_option_index:
        body.selected_option_index !== undefined && body.selected_option_index !== null
          ? Number(body.selected_option_index)
          : null,
      valid_until: body.valid_until || new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
      status: 'Draft',
      notes: body.notes ? String(body.notes).trim() : null,
      created_by: body.created_by || 'Owner Dashboard',
    };

    if (supabase) {
      const { data, error } = await supabase.from('quotes').insert(record).select('*').single();
      if (!error && data) {
        return res.status(201).json({ ok: true, tableReady: true, quote: data });
      }
      if (error && !isMissingQuotesTable(error)) {
        return res.status(500).json({ ok: false, error: error.message });
      }
    }

    const memRecord = { id: crypto.randomUUID(), ...record, created_at: nowIso, updated_at: nowIso };
    memoryQuotes.set(memRecord.id, memRecord);
    return res.status(201).json({
      ok: true,
      tableReady: false,
      migrationRequired: 'Run supabase/phase1_pipeline_quotes_migration.sql in Supabase SQL Editor.',
      quote: memRecord,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Helper to fetch quote by ID from Supabase or fallback
async function getQuoteById(id) {
  if (supabase) {
    const { data, error } = await supabase.from('quotes').select('*').eq('id', id).maybeSingle();
    if (!error && data) return { quote: data, tableReady: true };
    if (error && !isMissingQuotesTable(error)) throw new Error(error.message);
  }
  const mem = memoryQuotes.get(id);
  return { quote: mem || null, tableReady: false };
}

async function patchQuoteById(id, patch, tableReady) {
  if (tableReady && supabase) {
    const { data, error } = await supabase.from('quotes').update(patch).eq('id', id).select('*').single();
    if (error) throw new Error(error.message);
    return data;
  }
  const existing = memoryQuotes.get(id);
  if (!existing) throw new Error('Quote not found');
  const next = { ...existing, ...patch, updated_at: new Date().toISOString() };
  memoryQuotes.set(id, next);
  return next;
}

// PATCH /api/quotes/:id
router.patch('/:id', async (req, res) => {
  try {
    const { quote, tableReady } = await getQuoteById(req.params.id);
    if (!quote) return res.status(404).json({ ok: false, error: 'Quote not found.' });
    const body = req.body || {};
    const patch = {};
    if (body.options_json || body.options) {
      patch.options_json = normalizeOptions(body.options_json || body.options, body.currency || quote.currency);
    }
    for (const k of ['client_name', 'phone', 'email', 'origin_city', 'destination', 'travel_date', 'return_date', 'notes', 'valid_until', 'currency']) {
      if (body[k] !== undefined) patch[k] = body[k];
    }
    if (body.passengers !== undefined) patch.passengers = Math.max(1, Number(body.passengers) || 1);
    if (body.status && ['Draft', 'Sent', 'Accepted', 'Expired'].includes(body.status)) patch.status = body.status;
    if (body.selected_option_index !== undefined) patch.selected_option_index = body.selected_option_index;
    const updated = await patchQuoteById(req.params.id, patch, tableReady);
    return res.json({ ok: true, quote: updated });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// DELETE /api/quotes/:id
router.delete('/:id', async (req, res) => {
  try {
    if (supabase) {
      const { error } = await supabase.from('quotes').delete().eq('id', req.params.id);
      if (!error) return res.json({ ok: true, deleted: req.params.id });
      if (!isMissingQuotesTable(error)) return res.status(500).json({ ok: false, error: error.message });
    }
    memoryQuotes.delete(req.params.id);
    return res.json({ ok: true, deleted: req.params.id });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

function getReqOrigin(req) {
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  const host = req.get('x-forwarded-host') || req.get('host');
  return host ? `${proto}://${host}` : '';
}

function hasValidDashboardCookie(req) {
  try {
    const cookies = parseCookies(req.headers.cookie || '');
    return Boolean(verifyOwnerSessionToken(cookies.gt_session));
  } catch {
    return false;
  }
}

// GET /api/quotes/:id/share-links — Authenticated helper returning signed public URL & PDF URL
router.get('/:id/share-links', async (req, res) => {
  try {
    const { quote } = await getQuoteById(req.params.id);
    if (!quote) return res.status(404).json({ ok: false, error: 'Quote not found.' });
    const urls = buildQuoteShareUrls(quote, getReqOrigin(req));
    return res.json({ ok: true, quote_ref: quote.quote_ref, ...urls });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/quotes/:id/public?sig=... — Public branded HTML comparison page (HMAC-signed, zero agency margins exposed)
router.get('/:id/public', async (req, res) => {
  try {
    const sig = String(req.query.sig || '');
    if (!verifyQuoteAccessToken(req.params.id, sig)) {
      return res.status(403).send('Invalid or expired quote link.');
    }
    const { quote } = await getQuoteById(req.params.id);
    if (!quote) return res.status(404).send('Quote not found.');
    const urls = buildQuoteShareUrls(quote, getReqOrigin(req));
    const html = renderQuotePublicHtml(quote, {
      pdfUrl: urls.pdfUrl,
      acceptUrl: urls.acceptUrl,
      acceptedBanner: req.query.accepted === '1',
      errorBanner: req.query.error ? String(req.query.error) : '',
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(html);
  } catch (err) {
    return res.status(500).send(err.message || 'Could not load quote.');
  }
});

// GET /api/quotes/:id/pdf?sig=... — Branded binary PDF (allowed with valid ?sig= OR authenticated dashboard session)
router.get('/:id/pdf', async (req, res) => {
  try {
    const sig = String(req.query.sig || '');
    const allowed = verifyQuoteAccessToken(req.params.id, sig) || hasValidDashboardCookie(req);
    if (!allowed) {
      return res.status(403).json({ ok: false, error: 'Valid quote signature or login session required.' });
    }
    const { quote } = await getQuoteById(req.params.id);
    if (!quote) return res.status(404).send('Quote not found.');
    const pdfBuffer = buildQuotePdfBuffer(quote);
    const safeRef = String(quote.quote_ref || 'quote').replace(/[^a-zA-Z0-9_-]/g, '');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Guruji-Travel-${safeRef}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(pdfBuffer);
  } catch (err) {
    return res.status(500).send(err.message || 'Could not generate quote PDF.');
  }
});

// POST /api/quotes/:id/public-accept?sig=... — Client 1-click "Hold Option" (updates quote + alerts Pankaj Ji on WhatsApp)
router.post('/:id/public-accept', express.urlencoded({ extended: false }), async (req, res) => {
  const wantsJson = String(req.headers.accept || '').includes('application/json') && !req.is('application/x-www-form-urlencoded');
  try {
    const sig = String(req.query.sig || '');
    if (!verifyQuoteAccessToken(req.params.id, sig)) {
      return wantsJson
        ? res.status(403).json({ ok: false, error: 'Invalid or expired quote signature.' })
        : res.status(403).send('Invalid or expired quote link.');
    }
    const { quote, tableReady } = await getQuoteById(req.params.id);
    if (!quote) {
      return wantsJson
        ? res.status(404).json({ ok: false, error: 'Quote not found.' })
        : res.status(404).send('Quote not found.');
    }
    const opts = Array.isArray(quote.options_json) ? quote.options_json : [];
    if (opts.length === 0) {
      return wantsJson
        ? res.status(400).json({ ok: false, error: 'No quote options available yet.' })
        : res.redirect(303, `/api/quotes/${encodeURIComponent(quote.id)}/public?sig=${encodeURIComponent(sig)}&error=${encodeURIComponent('No options available yet.')}`);
    }
    const rawIdx = Number(req.body?.optionIndex ?? 0);
    const idx = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < opts.length ? rawIdx : 0;
    const urls = buildQuoteShareUrls(quote, getReqOrigin(req));

    if (quote.status === 'Accepted') {
      return wantsJson
        ? res.json({ ok: true, alreadyAccepted: true, quote })
        : res.redirect(303, `${urls.shareUrl}&accepted=1`);
    }

    const chosen = opts[idx];
    const stamp = new Date().toISOString();
    const clientNote = String(req.body?.clientNote || '').trim().slice(0, 240);
    const acceptanceLine = `[${stamp}] Client requested hold on Option ${idx + 1}: ${chosen.airline || 'Option'} (${chosen.currency || quote.currency} $${Number(chosen.sellPrice || 0).toFixed(2)}/pax)${clientNote ? ` | Note: ${clientNote}` : ''}`;
    const updatedNotes = [quote.notes, acceptanceLine].filter(Boolean).join('\n');

    const updated = await patchQuoteById(
      req.params.id,
      {
        status: 'Accepted',
        selected_option_index: idx,
        notes: updatedNotes,
      },
      tableReady
    );

    // Best-effort owner WhatsApp alert via approved new_travel_enquiry_alert (en)
    if (isWhatsAppConfigured) {
      try {
        await sendOwnerLeadAlert({
          leadId: quote.lead_id || null,
          clientName: quote.client_name,
          channel: `Quote Accepted (${quote.quote_ref})`,
          route: [quote.origin_city, quote.destination].filter(Boolean).join(' → ') || quote.destination,
          travelMonth: quote.travel_date || 'See quote',
          travellers: `${Math.max(1, Number(quote.passengers || 1))} — Option ${idx + 1}`,
          phone: quote.phone || 'See CRM',
          notes: `CLIENT SELECTED OPTION ${idx + 1}: ${chosen.airline || ''} $${Number(chosen.sellPrice || 0).toFixed(2)}/pax. Please hold seat & confirm.`,
          templateName: 'new_travel_enquiry_alert',
          language: 'en',
          forceSend: true,
        });
      } catch (alertErr) {
        console.warn('[Quote Accept Owner Alert Failed]', alertErr.message);
      }
    }

    if (wantsJson) {
      return res.json({ ok: true, quote: updated, selectedOptionIndex: idx });
    }
    return res.redirect(303, `${urls.shareUrl}&accepted=1`);
  } catch (err) {
    return wantsJson
      ? res.status(500).json({ ok: false, error: err.message })
      : res.status(500).send(err.message || 'Could not record option selection.');
  }
});

// POST /api/quotes/:id/send-whatsapp — Send formatted comparison quote to client via WhatsApp & mark lead Quoted
router.post('/:id/send-whatsapp', async (req, res) => {
  try {
    const { quote, tableReady } = await getQuoteById(req.params.id);
    if (!quote) return res.status(404).json({ ok: false, error: 'Quote not found.' });
    const phone = String(req.body?.phone || quote.phone || '').trim();
    if (!phone) return res.status(400).json({ ok: false, error: 'Client phone number is required to send on WhatsApp.' });
    if (!Array.isArray(quote.options_json) || quote.options_json.length === 0) {
      return res.status(400).json({ ok: false, error: 'Add at least one flight/service option before sending.' });
    }
    if (!isWhatsAppConfigured) {
      return res.status(400).json({ ok: false, error: 'WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are not configured.' });
    }

    let shareUrl = '';
    try {
      shareUrl = buildQuoteShareUrls(quote, getReqOrigin(req)).shareUrl;
    } catch {
      shareUrl = '';
    }
    const messageText = String(req.body?.customMessage || '').trim() || formatQuoteWhatsAppMessage(quote, { shareUrl });
    const sent = await sendWhatsAppText(phone, messageText);
    const waMessageId = sent?.messages?.[0]?.id || null;
    const nowIso = new Date().toISOString();

    if (supabase) {
      try {
        await supabase.from('whatsapp_messages').insert({
          wa_message_id: waMessageId,
          phone_number: phone.startsWith('+') ? phone : `+${phone.replace(/\D/g, '')}`,
          client_name: quote.client_name,
          lead_id: quote.lead_id || null,
          direction: 'Outbound',
          message_text: messageText,
          replied_by_maya: false,
          delivery_status: 'Sent',
        });
      } catch {
        // non-blocking
      }

      if (quote.lead_id) {
        try {
          await supabase
            .from('leads')
            .update({ status: 'Quoted', updated_at: nowIso })
            .eq('id', quote.lead_id);
          await supabase
            .from('leads')
            .update({ last_quoted_at: nowIso })
            .eq('id', quote.lead_id);
        } catch {
          // non-blocking if additive column not yet migrated
        }
      }
    }

    const updated = await patchQuoteById(
      req.params.id,
      { status: 'Sent', sent_at: nowIso, sent_via: 'WhatsApp', wa_message_id: waMessageId, phone },
      tableReady
    );
    return res.json({ ok: true, quote: updated, waMessageId, message: messageText });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/quotes/:id/accept-to-booking — Accept quote option, create Booking, convert Lead, cancel pending follow-ups
router.post('/:id/accept-to-booking', async (req, res) => {
  try {
    const { quote, tableReady } = await getQuoteById(req.params.id);
    if (!quote) return res.status(404).json({ ok: false, error: 'Quote not found.' });
    const opts = Array.isArray(quote.options_json) ? quote.options_json : [];
    const idx = Math.max(0, Math.min(Math.max(0, opts.length - 1), Number(req.body?.optionIndex ?? quote.selected_option_index ?? 0)));
    const chosen = opts[idx] || {};
    const pax = Math.max(1, Number(quote.passengers || 1));
    const totalSell = Number(((Number(chosen.sellPrice || 0)) * pax).toFixed(2));
    const totalProfit = Number(((Number(chosen.margin || 0)) * pax).toFixed(2));
    const amountPaid = Number(req.body?.amount_paid_cad || 0);
    const paymentStatus =
      amountPaid >= totalSell && totalSell > 0
        ? 'Paid'
        : amountPaid > 0
          ? 'Partial'
          : 'Pending';

    const bookingRef = `GT-${new Date().getFullYear()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const bookingPayload = {
      booking_ref: bookingRef,
      client_name: quote.client_name,
      phone: quote.phone || null,
      email: quote.email || null,
      service_type: quote.service_type || 'Flight',
      origin_city: quote.origin_city || 'Toronto (YYZ)',
      destination: quote.destination,
      travel_date: quote.travel_date || null,
      return_date: quote.return_date || null,
      airline_or_provider: [chosen.airline, chosen.flightNumber].filter(Boolean).join(' ') || null,
      lead_source: 'WhatsApp',
      amount_cad: totalSell,
      profit_cad: totalProfit,
      payment_status: paymentStatus,
      booking_status: 'Confirmed',
      notes: [`Converted from Quote ${quote.quote_ref}`, chosen.baggage ? `Baggage: ${chosen.baggage}` : null, quote.notes]
        .filter(Boolean)
        .join(' | '),
    };

    let createdBooking = null;
    if (supabase) {
      let leadSource = 'WhatsApp';
      let campaignId = null;
      let adId = null;
      if (quote.lead_id) {
        const { data: leadRow } = await supabase.from('leads').select('*').eq('id', quote.lead_id).maybeSingle();
        if (leadRow?.source) leadSource = leadRow.source;
        if (leadRow?.campaign_id) campaignId = leadRow.campaign_id;
        if (leadRow?.ad_id) adId = leadRow.ad_id;
      }
      bookingPayload.lead_source = leadSource;
      const { data: bk, error: bkErr } = await supabase.from('bookings').insert(bookingPayload).select('*').single();
      if (bkErr) throw new Error(bkErr.message);
      createdBooking = bk;

      // Best-effort populate additive Phase 1 columns if migration has been run
      try {
        await supabase
          .from('bookings')
          .update({
            amount_paid_cad: amountPaid,
            payment_due_date: req.body?.payment_due_date || null,
            lead_id: quote.lead_id || null,
            quote_id: tableReady ? quote.id : null,
            campaign_id: campaignId,
            ad_id: adId,
          })
          .eq('id', bk.id);
      } catch {
        // non-blocking before migration
      }

      if (quote.lead_id) {
        await supabase.from('leads').update({ status: 'Converted', updated_at: new Date().toISOString() }).eq('id', quote.lead_id);
        void cancelPendingLeadFollowups({
          leadId: quote.lead_id,
          phone: quote.phone || '',
          reason: 'customer_booked',
        }).catch(() => {});
      }
    }

    const updatedQuote = await patchQuoteById(
      req.params.id,
      {
        status: 'Accepted',
        selected_option_index: idx,
        booking_id: createdBooking?.id || null,
      },
      tableReady
    );

    return res.status(201).json({
      ok: true,
      quote: updatedQuote,
      booking: createdBooking,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
