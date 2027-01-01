import { config, isWhatsAppConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { getActiveOwnerAlertNumber, sendWhatsAppDirectText } from './socialLeadCapture.js';

function getTodayIsoDate(timeZone = 'America/Edmonton') {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    return `${map.year}-${map.month}-${map.day}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Compute Pankaj Ji's concise Daily Executive Briefing from live Supabase tables.
 * Gracefully degrades if `quotes` migration has not yet been applied.
 */
export async function buildDailyOwnerReport({ hours = 24, timeZone = 'America/Edmonton' } = {}) {
  const now = new Date();
  const sinceIso = new Date(now.getTime() - Number(hours || 24) * 60 * 60 * 1000).toISOString();
  const localDate = getTodayIsoDate(timeZone);

  const metrics = {
    localDate,
    timeZone,
    windowHours: Number(hours || 24),
    newEnquiries: 0,
    hotLeads: 0,
    quotesSent: 0,
    quotesPending: 0,
    quotesAccepted: 0,
    newBookings: 0,
    revenueCad: 0,
    profitCad: 0,
    pendingPaymentsCount: 0,
    pendingPaymentsCad: 0,
    overdueFollowUps: 0,
    activeVisas: 0,
    upcomingAppointments7d: 0,
    topHotLeads: [],
    quotesTableReady: true,
  };

  if (supabase) {
    const [leadsRes, bookingsRes, fuRes, quotesRes, visasRes] = await Promise.allSettled([
      supabase
        .from('leads')
        .select('id, client_name, phone, source, service_interest, route_or_destination, travel_month, temperature, status, created_at, updated_at')
        .gte('updated_at', sinceIso)
        .order('updated_at', { ascending: false })
        .limit(100),
      supabase
        .from('bookings')
        .select('id, booking_ref, client_name, amount_cad, profit_cad, payment_status, booking_status, created_at')
        .order('created_at', { ascending: false })
        .limit(500),
      supabase
        .from('follow_ups')
        .select('id, client_name, status, scheduled_for, due_date')
        .in('status', ['scheduled', 'pending', 'Pending'])
        .limit(200),
      supabase
        .from('quotes')
        .select('id, status, created_at, sent_at')
        .order('created_at', { ascending: false })
        .limit(300),
      supabase
        .from('visa_applications')
        .select('id, stage, appointment_date')
        .not('stage', 'in', '("Approved","Passport Stamped","Refused")')
        .limit(200),
    ]);

    if (leadsRes.status === 'fulfilled' && !leadsRes.value.error) {
      const recentLeads = leadsRes.value.data || [];
      metrics.newEnquiries = recentLeads.filter((l) => l.created_at >= sinceIso || l.updated_at >= sinceIso).length;
      const hot = recentLeads.filter((l) => l.temperature === 'Hot' && !['Converted', 'Lost'].includes(l.status));
      metrics.hotLeads = hot.length;
      metrics.topHotLeads = hot.slice(0, 5).map((l) => ({
        name: l.client_name,
        route: l.route_or_destination || l.service_interest || 'Travel enquiry',
        source: l.source,
        status: l.status,
      }));
    }

    if (bookingsRes.status === 'fulfilled' && !bookingsRes.value.error) {
      const allBookings = bookingsRes.value.data || [];
      const recentBookings = allBookings.filter((b) => b.created_at >= sinceIso && b.booking_status !== 'Cancelled');
      metrics.newBookings = recentBookings.length;
      metrics.revenueCad = Number(recentBookings.reduce((s, b) => s + Number(b.amount_cad || 0), 0).toFixed(2));
      metrics.profitCad = Number(recentBookings.reduce((s, b) => s + Number(b.profit_cad || 0), 0).toFixed(2));

      const pendingPay = allBookings.filter(
        (b) => ['Pending', 'Partial'].includes(b.payment_status) && b.booking_status !== 'Cancelled'
      );
      metrics.pendingPaymentsCount = pendingPay.length;
      metrics.pendingPaymentsCad = Number(pendingPay.reduce((s, b) => s + Number(b.amount_cad || 0), 0).toFixed(2));
    }

    if (fuRes.status === 'fulfilled' && !fuRes.value.error) {
      const nowMs = now.getTime();
      metrics.overdueFollowUps = (fuRes.value.data || []).filter((f) => {
        const dt = f.scheduled_for ? Date.parse(f.scheduled_for) : f.due_date ? Date.parse(f.due_date) : NaN;
        return !Number.isNaN(dt) && dt <= nowMs;
      }).length;
    }

    if (quotesRes.status === 'fulfilled') {
      if (quotesRes.value.error) {
        metrics.quotesTableReady = false;
      } else {
        const qs = quotesRes.value.data || [];
        metrics.quotesSent = qs.filter((q) => q.sent_at && q.sent_at >= sinceIso).length;
        metrics.quotesPending = qs.filter((q) => q.status === 'Sent' || q.status === 'Draft').length;
        metrics.quotesAccepted = qs.filter((q) => q.status === 'Accepted' && q.created_at >= sinceIso).length;
      }
    }

    if (visasRes.status === 'fulfilled' && !visasRes.value.error) {
      const vs = visasRes.value.data || [];
      metrics.activeVisas = vs.length;
      const futureIso = new Date(now.getTime() + 7 * 86400000).toISOString().slice(0, 10);
      metrics.upcomingAppointments7d = vs.filter(
        (v) => v.appointment_date && v.appointment_date >= localDate && v.appointment_date <= futureIso
      ).length;
    }
  }

  const lines = [
    `📊 Guruji Travel — Daily Briefing (${localDate})`,
    '',
    `• Enquiries (last ${metrics.windowHours}h): ${metrics.newEnquiries} (${metrics.hotLeads} hot)`,
    `• Quotes: ${metrics.quotesSent} sent | ${metrics.quotesPending} awaiting action`,
    `• Bookings: ${metrics.newBookings} | Revenue: CAD $${metrics.revenueCad.toFixed(2)} (Profit: $${metrics.profitCad.toFixed(2)})`,
    `• Pending Payments: ${metrics.pendingPaymentsCount} (CAD $${metrics.pendingPaymentsCad.toFixed(2)})`,
    `• Active Visas: ${metrics.activeVisas} (${metrics.upcomingAppointments7d} appointment${metrics.upcomingAppointments7d === 1 ? '' : 's'} in 7d)`,
    `• Overdue Follow-ups: ${metrics.overdueFollowUps}`,
  ];

  if (metrics.topHotLeads.length > 0) {
    lines.push('', 'Hot Leads Needing Action:');
    metrics.topHotLeads.forEach((l, i) => {
      lines.push(`${i + 1}. ${l.name} (${l.source}) — ${l.route} [${l.status}]`);
    });
  }

  if (!metrics.quotesTableReady) {
    lines.push('', 'Note: Run supabase/phase1_pipeline_quotes_migration.sql to enable persistent quote metrics.');
  }

  return {
    ok: true,
    metrics,
    message: lines.join('\n'),
    generatedAt: now.toISOString(),
  };
}

/**
 * Send the Daily Executive Briefing to Pankaj Ji's active office WhatsApp number (+1 587-306-2221).
 */
export async function sendDailyOwnerReport({ toPhone = '', hours = 24 } = {}) {
  const report = await buildDailyOwnerReport({ hours });
  if (!isWhatsAppConfigured) {
    return {
      ok: false,
      sent: false,
      status: 'whatsapp_not_configured',
      report,
    };
  }
  const target = String(toPhone || '').trim() || (await getActiveOwnerAlertNumber());
  const sendRes = await sendWhatsAppDirectText({
    toPhone: target,
    message: report.message,
    clientName: 'Pankaj Ji (Daily Report)',
  });
  return {
    ok: Boolean(sendRes.sent),
    ...sendRes,
    report,
  };
}
