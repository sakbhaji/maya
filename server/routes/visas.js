import crypto from 'crypto';
import express from 'express';
import { isWhatsAppConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { sendWhatsAppTemplate, sendWhatsAppText } from './whatsapp.js';
import { createWhatsAppTemplate, listWhatsAppTemplates } from '../services/whatsappMetaService.js';
import { runAutomatedCustomerReminders } from '../services/reminderRunner.js';
import {
  buildVisaTrackerUrl,
  renderVisaTrackerHtml,
  verifyVisaAccessToken,
} from '../services/visaTrackerService.js';

const router = express.Router();

export const RECOMMENDED_REMINDER_TEMPLATES = [
  {
    name: 'payment_due_reminder',
    language: 'en',
    category: 'UTILITY',
    label: 'Payment Due Reminder',
    body: 'Hello {{1}}, this is a friendly reminder from Guruji Travel regarding booking {{2}} ({{3}}). Your pending balance is CAD ${{4}}, due by {{5}}. Please reply once sent so we can confirm your booking.',
    examples: ['Harpreet', 'GT-2027-101', 'YYZ to DEL', '650.00', '2027-02-10'],
    footer: 'Guruji Travel Canada',
  },
  {
    name: 'journey_checkin_reminder',
    language: 'en',
    category: 'UTILITY',
    label: 'Pre-Departure Journey Reminder',
    body: 'Hello {{1}}, wishing you a safe journey to {{2}} on {{3}} (Booking Ref: {{4}}). Please double-check your passport, visa, and baggage allowance, and arrive 3 hours early for international flights.',
    examples: ['Harpreet', 'New Delhi (DEL)', '2027-02-15', 'GT-2027-101'],
    footer: 'Guruji Travel Canada',
  },
  {
    name: 'visa_appointment_reminder',
    language: 'en',
    category: 'UTILITY',
    label: 'Visa Appointment Reminder',
    body: 'Hello {{1}}, reminder from Guruji Travel: your {{2}} ({{3}}) appointment is scheduled for {{4}} (Ref: {{5}}). Please carry your original passport, appointment letter, and supporting documents.',
    examples: ['Gurpreet', 'Super Visa', 'Biometrics', '2027-02-12', 'VS-2027-204'],
    footer: 'Guruji Travel Canada',
  },
];

const memoryVisas = new Map();

export const VISA_STAGES = [
  'Docs Pending',
  'Docs Collected',
  'Biometrics Scheduled',
  'Medical Scheduled',
  'Submitted',
  'Approved',
  'Passport Stamped',
  'Refused',
];

export const VISA_TYPES = [
  'Visitor Visa',
  'Super Visa',
  'Study Permit',
  'Work Permit',
  'PR / Spousal',
  'India e-Visa',
  'Other',
];

const DEFAULT_CHECKLISTS = {
  'Super Visa': [
    'Passport (front & back)',
    'Digital Photo',
    'Invitation Letter from Child/Grandchild',
    'Host NOA / Income Proof (LICO)',
    'Super Visa Medical Insurance (1 yr)',
    'Immigration Medical Exam',
    'Biometrics Confirmation',
  ],
  'Visitor Visa': [
    'Passport (front & back)',
    'Digital Photo',
    'Purpose of Travel / Itinerary',
    'Bank Statements (6 months)',
    'Employment / Business Proof',
    'Invitation Letter (if visiting family)',
    'Biometrics Confirmation',
  ],
  'India e-Visa': [
    'Canadian Passport Bio Page',
    'Passport-style White Background Photo',
    'India Address / Reference',
    'Confirmed Flight Itinerary',
  ],
  'Study Permit': [
    'Passport (front & back)',
    'LOA from Designated Learning Institution',
    'PAL / Attestation Letter',
    'GIC / Proof of Funds',
    'IELTS / Language Score',
    'Medical Exam Receipt',
    'Biometrics Confirmation',
  ],
};

function defaultChecklistFor(visaType) {
  const items = DEFAULT_CHECKLISTS[visaType] || DEFAULT_CHECKLISTS['Visitor Visa'];
  return items.map((label) => ({ label, done: false }));
}

function isMissingTable(err) {
  const msg = String(err?.message || err || '');
  const code = String(err?.code || '');
  return code === 'PGRST205' || code === '42P01' || /could not find the table|relation .* does not exist/i.test(msg);
}

function makeVisaRef() {
  return `VS-${new Date().getFullYear()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function computePaymentStatus(fee, paid) {
  const f = Number(fee || 0);
  const p = Number(paid || 0);
  if (f > 0 && p >= f) return 'Paid';
  if (p > 0) return 'Partial';
  return 'Pending';
}

// GET /api/visas/reminders/preview — Real upcoming Payment, Journey (7d), and Visa Appointment (7d) queues
router.get('/reminders/preview', async (req, res) => {
  try {
    const daysAhead = Math.min(30, Math.max(1, Number(req.query.days) || 7));
    const today = new Date();
    const todayIso = today.toISOString().slice(0, 10);
    const futureIso = new Date(today.getTime() + daysAhead * 86400000).toISOString().slice(0, 10);

    const paymentReminders = [];
    const journeyReminders = [];
    const visaReminders = [];

    if (supabase) {
      const [bookingsRes, visasRes] = await Promise.allSettled([
        supabase
          .from('bookings')
          .select('*')
          .neq('booking_status', 'Cancelled')
          .order('travel_date', { ascending: true })
          .limit(300),
        supabase
          .from('visa_applications')
          .select('*')
          .not('stage', 'in', '("Approved","Passport Stamped","Refused")')
          .order('appointment_date', { ascending: true })
          .limit(200),
      ]);

      if (bookingsRes.status === 'fulfilled' && !bookingsRes.value.error) {
        for (const b of bookingsRes.value.data || []) {
          const total = Number(b.amount_cad || 0);
          const paid = Number(b.amount_paid_cad || 0);
          const balance = Math.max(0, Number((total - paid).toFixed(2)));
          if (['Pending', 'Partial'].includes(b.payment_status) && balance > 0) {
            const first = String(b.client_name || 'there').trim().split(/\s+/)[0];
            paymentReminders.push({
              id: `pay_${b.id}`,
              kind: 'payment',
              ref: b.booking_ref,
              client_name: b.client_name,
              phone: b.phone || '',
              due_date: b.payment_due_date || b.travel_date || null,
              amount_cad: total,
              paid_cad: paid,
              balance_cad: balance,
              message: `Namaste ${first} ji! 😊 Friendly reminder from *Guruji Travel* regarding booking *${b.booking_ref}* (${b.destination}). Balance pending: *CAD $${balance.toFixed(2)}*${b.payment_due_date ? ` (due ${b.payment_due_date})` : ''}. Please share confirmation once sent so we can keep your booking secure. Thank you! 🙏`,
            });
          }
          if (b.travel_date && b.travel_date >= todayIso && b.travel_date <= futureIso) {
            const first = String(b.client_name || 'there').trim().split(/\s+/)[0];
            journeyReminders.push({
              id: `trip_${b.id}`,
              kind: 'journey',
              ref: b.booking_ref,
              client_name: b.client_name,
              phone: b.phone || '',
              travel_date: b.travel_date,
              destination: b.destination,
              airline: b.airline_or_provider || '',
              message: `Namaste ${first} ji! ✈️ Wishing you a safe & smooth journey to *${b.destination}* on *${b.travel_date}* (Ref: *${b.booking_ref}*${b.airline_or_provider ? `, ${b.airline_or_provider}` : ''}). Please verify passport, visa, baggage allowance & arrive 3 hours early for international flights. Need any help? Just reply here! 🙏 — *Guruji Travel*`,
            });
          }
        }
      }

      if (visasRes.status === 'fulfilled' && !visasRes.value.error) {
        for (const v of visasRes.value.data || []) {
          if (v.appointment_date && v.appointment_date >= todayIso && v.appointment_date <= futureIso) {
            const first = String(v.client_name || 'there').trim().split(/\s+/)[0];
            visaReminders.push({
              id: `visa_${v.id}`,
              kind: 'visa',
              ref: v.visa_ref,
              client_name: v.client_name,
              phone: v.phone || '',
              appointment_type: v.appointment_type || v.stage,
              appointment_date: v.appointment_date,
              visa_type: v.visa_type,
              message: `Namaste ${first} ji! 🛂 Reminder from *Guruji Travel*: your *${v.visa_type}* (${v.appointment_type || v.stage}) appointment is on *${v.appointment_date}* (Ref: *${v.visa_ref}*). Please carry your original passport, appointment letter, and supporting documents. Reply anytime if you need help! 🙏`,
            });
          }
        }
      }
    }

    return res.json({
      ok: true,
      daysAhead,
      counts: {
        payments: paymentReminders.length,
        journeys: journeyReminders.length,
        visas: visaReminders.length,
        total: paymentReminders.length + journeyReminders.length + visaReminders.length,
      },
      paymentReminders,
      journeyReminders,
      visaReminders,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/visas/templates/recommended — Check live Meta status of the 3 24/7 reminder templates
router.get('/templates/recommended', async (_req, res) => {
  try {
    const meta = await listWhatsAppTemplates({ status: 'all', limit: 100 });
    const existing = Array.isArray(meta?.templates) ? meta.templates : [];
    const items = RECOMMENDED_REMINDER_TEMPLATES.map((tpl) => {
      const match = existing.find(
        (t) => t.name === tpl.name && (t.language === tpl.language || t.language === 'en_US')
      );
      return {
        ...tpl,
        status: match ? String(match.status || 'PENDING').toUpperCase() : 'NOT_SUBMITTED',
        metaTemplateId: match?.id || null,
        metaLanguage: match?.language || tpl.language,
        rejectedReason: match?.rejected_reason || null,
      };
    });
    return res.json({
      ok: true,
      metaConfigured: Boolean(meta?.configured),
      metaError: meta?.ok ? null : meta?.error || null,
      templates: items,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/visas/templates/submit-recommended — Submit 1 (or all missing) reminder templates to Meta for real review
router.post('/templates/submit-recommended', async (req, res) => {
  try {
    const targetName = String(req.body?.name || '').trim();
    const candidates = targetName
      ? RECOMMENDED_REMINDER_TEMPLATES.filter((t) => t.name === targetName)
      : RECOMMENDED_REMINDER_TEMPLATES;
    if (candidates.length === 0) {
      return res.status(400).json({ ok: false, error: `Unknown reminder template: ${targetName}` });
    }
    const results = [];
    for (const tpl of candidates) {
      const submitted = await createWhatsAppTemplate({
        name: tpl.name,
        language: tpl.language,
        category: tpl.category,
        body: tpl.body,
        examples: tpl.examples,
        footer: tpl.footer,
      });
      results.push({ name: tpl.name, ...submitted });
    }
    return res.status(results.some((r) => r.ok) ? 201 : 400).json({
      ok: results.every((r) => r.ok),
      results,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/visas/reminders/run-auto — Run (or dry-run) automated 24/7 UTILITY template reminders
router.post('/reminders/run-auto', async (req, res) => {
  try {
    const { dryRun = true, daysAhead = 2 } = req.body || {};
    const result = await runAutomatedCustomerReminders({
      dryRun: Boolean(dryRun),
      daysAhead: Number(daysAhead) || 2,
    });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/visas/reminders/send — Send a reminder via direct text or approved UTILITY template & log in whatsapp_messages
router.post('/reminders/send', async (req, res) => {
  try {
    const {
      phone,
      message,
      client_name,
      kind = 'reminder',
      useTemplate = false,
      templateName = '',
      templateParams = [],
      language = 'en',
    } = req.body || {};
    const cleanPhone = String(phone || '').trim();
    const cleanMsg = String(message || '').trim();
    if (!cleanPhone || (!cleanMsg && !useTemplate)) {
      return res.status(400).json({ ok: false, error: 'phone and message (or templateName) are required.' });
    }
    if (!isWhatsAppConfigured) {
      return res.status(400).json({ ok: false, error: 'WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are not configured.' });
    }

    const sent = useTemplate && templateName
      ? await sendWhatsAppTemplate(cleanPhone, templateName, templateParams, language)
      : await sendWhatsAppText(cleanPhone, cleanMsg);
    const waMessageId = sent?.messages?.[0]?.id || null;

    if (supabase) {
      try {
        await supabase.from('whatsapp_messages').insert({
          wa_message_id: waMessageId,
          phone_number: cleanPhone.startsWith('+') ? cleanPhone : `+${cleanPhone.replace(/\D/g, '')}`,
          client_name: client_name || `Client (${kind})`,
          lead_id: null,
          direction: 'Outbound',
          message_text: cleanMsg,
          replied_by_maya: false,
          delivery_status: 'Sent',
        });
      } catch {
        // non-blocking
      }
    }

    return res.json({ ok: true, waMessageId });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/visas — List visa applications
router.get('/', async (req, res) => {
  const { stage, search } = req.query || {};
  if (supabase) {
    try {
      let query = supabase.from('visa_applications').select('*').order('created_at', { ascending: false }).limit(200);
      if (stage && stage !== 'All') query = query.eq('stage', stage);
      if (search) {
        const q = String(search).replace(/[%_,.()*\\]/g, '').trim();
        if (q) query = query.or(`client_name.ilike.%${q}%,visa_ref.ilike.%${q}%,destination_country.ilike.%${q}%`);
      }
      const { data, error } = await query;
      if (!error) return res.json({ ok: true, tableReady: true, visas: data || [] });
      if (!isMissingTable(error)) return res.status(500).json({ ok: false, error: error.message });
    } catch (err) {
      if (!isMissingTable(err)) return res.status(500).json({ ok: false, error: err.message });
    }
  }
  let rows = Array.from(memoryVisas.values()).sort(
    (a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0)
  );
  if (stage && stage !== 'All') rows = rows.filter((r) => r.stage === stage);
  return res.json({
    ok: true,
    tableReady: false,
    migrationRequired: 'Run supabase/phase2_visas_reminders_migration.sql in Supabase SQL Editor.',
    visas: rows,
  });
});

// POST /api/visas — Create visa application
router.post('/', async (req, res) => {
  try {
    const body = req.body || {};
    const clientName = String(body.client_name || '').trim();
    if (!clientName) return res.status(400).json({ ok: false, error: 'client_name is required.' });
    const visaType = VISA_TYPES.includes(body.visa_type) ? body.visa_type : 'Visitor Visa';
    const fee = Math.max(0, Number(body.fee_cad || 0));
    const paid = Math.max(0, Number(body.amount_paid_cad || 0));
    const record = {
      visa_ref: body.visa_ref || makeVisaRef(),
      lead_id: body.lead_id || null,
      booking_id: body.booking_id || null,
      client_name: clientName,
      phone: body.phone ? String(body.phone).trim() : null,
      email: body.email ? String(body.email).trim() : null,
      visa_type: visaType,
      applying_from: String(body.applying_from || 'India').trim(),
      destination_country: String(body.destination_country || 'Canada').trim(),
      stage: VISA_STAGES.includes(body.stage) ? body.stage : 'Docs Pending',
      appointment_type: body.appointment_type ? String(body.appointment_type).trim() : null,
      appointment_date: body.appointment_date || null,
      submission_date: body.submission_date || null,
      decision_date: body.decision_date || null,
      fee_cad: fee,
      amount_paid_cad: paid,
      payment_status: body.payment_status || computePaymentStatus(fee, paid),
      checklist_json: Array.isArray(body.checklist_json) && body.checklist_json.length > 0
        ? body.checklist_json
        : defaultChecklistFor(visaType),
      notes: body.notes ? String(body.notes).trim() : null,
    };

    if (supabase) {
      const { data, error } = await supabase.from('visa_applications').insert(record).select('*').single();
      if (!error && data) return res.status(201).json({ ok: true, tableReady: true, visa: data });
      if (error && !isMissingTable(error)) return res.status(500).json({ ok: false, error: error.message });
    }
    const nowIso = new Date().toISOString();
    const mem = { id: crypto.randomUUID(), ...record, created_at: nowIso, updated_at: nowIso };
    memoryVisas.set(mem.id, mem);
    return res.status(201).json({
      ok: true,
      tableReady: false,
      migrationRequired: 'Run supabase/phase2_visas_reminders_migration.sql in Supabase SQL Editor.',
      visa: mem,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// PATCH /api/visas/:id — Update stage, checklist, appointment, or payments
router.patch('/:id', async (req, res) => {
  try {
    const body = req.body || {};
    const patch = {};
    for (const k of ['client_name', 'phone', 'email', 'applying_from', 'destination_country', 'appointment_type', 'appointment_date', 'submission_date', 'decision_date', 'notes', 'checklist_json']) {
      if (body[k] !== undefined) patch[k] = body[k];
    }
    if (body.visa_type && VISA_TYPES.includes(body.visa_type)) patch.visa_type = body.visa_type;
    if (body.stage && VISA_STAGES.includes(body.stage)) patch.stage = body.stage;
    if (body.fee_cad !== undefined) patch.fee_cad = Math.max(0, Number(body.fee_cad || 0));
    if (body.amount_paid_cad !== undefined) patch.amount_paid_cad = Math.max(0, Number(body.amount_paid_cad || 0));
    if (body.payment_status) {
      patch.payment_status = body.payment_status;
    } else if (patch.fee_cad !== undefined || patch.amount_paid_cad !== undefined) {
      patch.payment_status = computePaymentStatus(patch.fee_cad ?? body.current_fee ?? 0, patch.amount_paid_cad ?? body.current_paid ?? 0);
    }

    if (supabase) {
      const { data, error } = await supabase.from('visa_applications').update(patch).eq('id', req.params.id).select('*').single();
      if (!error && data) return res.json({ ok: true, visa: data });
      if (error && !isMissingTable(error)) return res.status(500).json({ ok: false, error: error.message });
    }
    const existing = memoryVisas.get(req.params.id);
    if (!existing) return res.status(404).json({ ok: false, error: 'Visa application not found.' });
    const next = { ...existing, ...patch, updated_at: new Date().toISOString() };
    memoryVisas.set(req.params.id, next);
    return res.json({ ok: true, visa: next });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

function getReqOrigin(req) {
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  const host = req.get('x-forwarded-host') || req.get('host');
  return host ? `${proto}://${host}` : '';
}

async function getVisaById(id) {
  if (supabase) {
    const { data, error } = await supabase.from('visa_applications').select('*').eq('id', id).maybeSingle();
    if (!error && data) return data;
    if (error && !isMissingTable(error)) throw new Error(error.message);
  }
  return memoryVisas.get(id) || null;
}

// GET /api/visas/:id/share-link — Authenticated helper returning signed client status tracker URL
router.get('/:id/share-link', async (req, res) => {
  try {
    const visa = await getVisaById(req.params.id);
    if (!visa) return res.status(404).json({ ok: false, error: 'Visa application not found.' });
    const urls = buildVisaTrackerUrl(visa, getReqOrigin(req));
    return res.json({ ok: true, visa_ref: visa.visa_ref, ...urls });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/visas/:id/public?sig=... — Public branded client visa status & checklist tracker (HMAC-signed)
router.get('/:id/public', async (req, res) => {
  try {
    const sig = String(req.query.sig || '');
    if (!verifyVisaAccessToken(req.params.id, sig)) {
      return res.status(403).send('Invalid or expired visa tracker link.');
    }
    const visa = await getVisaById(req.params.id);
    if (!visa) return res.status(404).send('Visa application not found.');
    const html = renderVisaTrackerHtml(visa);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(html);
  } catch (err) {
    return res.status(500).send(err.message || 'Could not load visa tracker.');
  }
});

// DELETE /api/visas/:id
router.delete('/:id', async (req, res) => {
  try {
    if (supabase) {
      const { error } = await supabase.from('visa_applications').delete().eq('id', req.params.id);
      if (!error) return res.json({ ok: true, deleted: req.params.id });
      if (!isMissingTable(error)) return res.status(500).json({ ok: false, error: error.message });
    }
    memoryVisas.delete(req.params.id);
    return res.json({ ok: true, deleted: req.params.id });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
