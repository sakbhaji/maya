import { isWhatsAppConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { isEmergencyStopped } from './mayaPolicy.js';
import { listWhatsAppTemplates } from './whatsappMetaService.js';
import { sendWhatsAppTemplate } from '../routes/whatsapp.js';

function getLocalIsoDate(daysAhead = 0, timeZone = 'America/Edmonton') {
  const dt = new Date(Date.now() + daysAhead * 86400000);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt);
    const m = {};
    for (const p of parts) m[p.type] = p.value;
    return `${m.year}-${m.month}-${m.day}`;
  } catch {
    return dt.toISOString().slice(0, 10);
  }
}

async function alreadySentRecently(phoneDigits, refCode, templateName) {
  if (!supabase || !phoneDigits || !refCode) return false;
  const tail10 = String(phoneDigits).replace(/\D/g, '').slice(-10);
  if (tail10.length < 10) return false;
  const sinceIso = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString();
  try {
    const { data } = await supabase
      .from('whatsapp_messages')
      .select('id')
      .eq('direction', 'Outbound')
      .neq('delivery_status', 'Failed')
      .ilike('phone_number', `%${tail10}%`)
      .ilike('message_text', `%${refCode}%`)
      .ilike('message_text', `%${templateName}%`)
      .gte('created_at', sinceIso)
      .limit(1);
    return Boolean(data && data.length > 0);
  } catch {
    return false;
  }
}

/**
 * Automated daily customer reminder runner for:
 *  - payment_due_reminder (bookings due within 2 days or overdue)
 *  - journey_checkin_reminder (flights departing within 2 days)
 *  - visa_appointment_reminder (biometrics/medical appointments within 2 days)
 *
 * Strictly sends ONLY when the exact Meta UTILITY template is APPROVED
 * (never sends unapproved templates or duplicates within 72h).
 */
export async function runAutomatedCustomerReminders({
  dryRun = false,
  daysAhead = 2,
  timeZone = 'America/Edmonton',
} = {}) {
  const stop = await isEmergencyStopped().catch(() => ({ on: false }));
  if (stop.on && !dryRun) {
    return { ok: true, skipped: true, reason: 'emergency_stop', sent: 0, candidates: [] };
  }

  const todayIso = getLocalIsoDate(0, timeZone);
  const horizonIso = getLocalIsoDate(Math.max(1, Math.min(7, Number(daysAhead) || 2)), timeZone);

  const metaRes = await listWhatsAppTemplates({ status: 'all', limit: 100 }).catch(() => ({
    ok: false,
    templates: [],
  }));
  const approvedMap = new Map();
  for (const t of metaRes?.templates || []) {
    if (String(t.status || '').toUpperCase() === 'APPROVED') {
      if (!approvedMap.has(t.name) || t.language === 'en') {
        approvedMap.set(t.name, t.language || 'en');
      }
    }
  }

  const candidates = [];
  if (supabase) {
    const [bookingsRes, visasRes] = await Promise.allSettled([
      supabase
        .from('bookings')
        .select('*')
        .neq('booking_status', 'Cancelled')
        .limit(400),
      supabase
        .from('visa_applications')
        .select('*')
        .not('stage', 'in', '("Approved","Passport Stamped","Refused")')
        .limit(200),
    ]);

    if (bookingsRes.status === 'fulfilled' && !bookingsRes.value.error) {
      for (const b of bookingsRes.value.data || []) {
        const phone = String(b.phone || '').trim();
        if (!phone) continue;
        const first = String(b.client_name || 'there').trim().split(/\s+/)[0] || 'there';
        const balance = Math.max(0, Number((Number(b.amount_cad || 0) - Number(b.amount_paid_cad || 0)).toFixed(2)));

        if (
          ['Pending', 'Partial'].includes(b.payment_status) &&
          balance > 0 &&
          b.payment_due_date &&
          b.payment_due_date <= horizonIso
        ) {
          candidates.push({
            kind: 'payment',
            templateName: 'payment_due_reminder',
            ref: b.booking_ref,
            client_name: b.client_name,
            phone,
            params: [first, b.booking_ref, b.destination || 'your booking', balance.toFixed(2), b.payment_due_date],
          });
        }

        if (b.travel_date && b.travel_date >= todayIso && b.travel_date <= horizonIso) {
          candidates.push({
            kind: 'journey',
            templateName: 'journey_checkin_reminder',
            ref: b.booking_ref,
            client_name: b.client_name,
            phone,
            params: [first, b.destination || 'your destination', b.travel_date, b.booking_ref],
          });
        }
      }
    }

    if (visasRes.status === 'fulfilled' && !visasRes.value.error) {
      for (const v of visasRes.value.data || []) {
        const phone = String(v.phone || '').trim();
        if (!phone || !v.appointment_date) continue;
        if (v.appointment_date >= todayIso && v.appointment_date <= horizonIso) {
          const first = String(v.client_name || 'there').trim().split(/\s+/)[0] || 'there';
          candidates.push({
            kind: 'visa',
            templateName: 'visa_appointment_reminder',
            ref: v.visa_ref,
            client_name: v.client_name,
            phone,
            params: [first, v.visa_type || 'Visa', v.appointment_type || v.stage || 'Appointment', v.appointment_date, v.visa_ref],
          });
        }
      }
    }
  }

  let sent = 0;
  let skippedPendingApproval = 0;
  let skippedDuplicate = 0;
  const outcomes = [];

  for (const c of candidates) {
    const lang = approvedMap.get(c.templateName);
    if (!lang) {
      skippedPendingApproval += 1;
      outcomes.push({ ...c, status: 'skipped_template_not_approved' });
      continue;
    }
    const isDup = await alreadySentRecently(c.phone, c.ref, c.templateName);
    if (isDup) {
      skippedDuplicate += 1;
      outcomes.push({ ...c, status: 'skipped_duplicate_72h' });
      continue;
    }
    if (dryRun || !isWhatsAppConfigured) {
      outcomes.push({ ...c, status: dryRun ? 'would_send' : 'whatsapp_not_configured', language: lang });
      continue;
    }
    try {
      const resp = await sendWhatsAppTemplate(c.phone, c.templateName, c.params, lang);
      const msgId = resp?.messages?.[0]?.id || null;
      sent += 1;
      if (supabase) {
        try {
          await supabase.from('whatsapp_messages').insert({
            wa_message_id: msgId,
            phone_number: c.phone.startsWith('+') ? c.phone : `+${c.phone.replace(/\D/g, '')}`,
            client_name: c.client_name,
            lead_id: null,
            direction: 'Outbound',
            message_text: `[Template: ${c.templateName} (${lang})] ${c.ref} — ${c.params.join(' | ')}`,
            replied_by_maya: true,
            delivery_status: 'Sent',
          });
        } catch {
          // non-blocking
        }
      }
      outcomes.push({ ...c, status: 'sent', messageId: msgId, language: lang });
    } catch (err) {
      outcomes.push({ ...c, status: 'failed', error: err.message });
    }
  }

  return {
    ok: true,
    dryRun,
    window: { todayIso, horizonIso, timeZone },
    approvedTemplates: Array.from(approvedMap.keys()).filter((n) =>
      ['payment_due_reminder', 'journey_checkin_reminder', 'visa_appointment_reminder'].includes(n)
    ),
    counts: {
      totalCandidates: candidates.length,
      sent,
      skippedPendingApproval,
      skippedDuplicate,
    },
    outcomes,
  };
}
