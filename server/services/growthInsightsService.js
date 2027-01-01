import { supabase } from '../supabaseClient.js';
import { getCommandCentreData } from './commandCentre.js';

const HOUR_MS = 3600 * 1000;

/**
 * Pure, deterministic growth & ad-waste analyzer.
 * Uses only real supplied CRM & Meta Ads records — never fabricates fares, spend, or ROAS.
 */
export function analyzeGrowthData({
  leads = [],
  quotes = [],
  bookings = [],
  campaigns = [],
  adSpendSummary = {},
  nowMs = Date.now(),
} = {}) {
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  const threeDaysIso = new Date(nowMs + 3 * 24 * HOUR_MS).toISOString().slice(0, 10);

  // 1. Hot leads waiting >= 2h without a quote/conversion
  const quotedLeadIds = new Set(
    (quotes || []).filter((q) => q.lead_id).map((q) => q.lead_id)
  );
  const staleHotLeads = (leads || [])
    .filter((l) => {
      if (String(l.temperature || '').toLowerCase() !== 'hot') return false;
      if (!['New', 'Contacted'].includes(l.status)) return false;
      if (quotedLeadIds.has(l.id)) return false;
      const createdMs = Date.parse(l.created_at || '');
      if (!Number.isFinite(createdMs)) return false;
      return nowMs - createdMs >= 2 * HOUR_MS;
    })
    .map((l) => ({
      id: l.id,
      client_name: l.client_name,
      phone: l.phone || '',
      source: l.source || 'Unknown',
      route: l.route_or_destination || l.service_interest || 'Travel enquiry',
      status: l.status,
      ageHours: Number(((nowMs - Date.parse(l.created_at)) / HOUR_MS).toFixed(1)),
    }))
    .sort((a, b) => b.ageHours - a.ageHours)
    .slice(0, 10);

  // 2. Sent quotes with no response after 24h (or expiring within 24h)
  const unansweredQuotes = (quotes || [])
    .filter((q) => q.status === 'Sent')
    .map((q) => {
      const sentMs = Date.parse(q.sent_at || q.updated_at || q.created_at || '');
      const validMs = Date.parse(q.valid_until || '');
      const ageHours = Number.isFinite(sentMs) ? Number(((nowMs - sentMs) / HOUR_MS).toFixed(1)) : 0;
      const expiringSoon = Number.isFinite(validMs) && validMs - nowMs <= 24 * HOUR_MS && validMs >= nowMs;
      return {
        id: q.id,
        quote_ref: q.quote_ref,
        client_name: q.client_name,
        destination: q.destination,
        phone: q.phone || '',
        ageHours,
        expiringSoon,
      };
    })
    .filter((q) => q.ageHours >= 24 || q.expiringSoon)
    .sort((a, b) => b.ageHours - a.ageHours)
    .slice(0, 10);

  // 3. Pending/partial bookings with real balance > 0
  const pendingPayments = (bookings || [])
    .filter((b) => b.booking_status !== 'Cancelled' && ['Pending', 'Partial'].includes(b.payment_status))
    .map((b) => {
      const total = Math.max(0, Number(b.amount_cad || 0));
      const paid = Math.max(0, Number(b.amount_paid_cad || 0));
      const balance = Number(Math.max(0, total - paid).toFixed(2));
      const due = b.payment_due_date || null;
      return {
        id: b.id,
        booking_ref: b.booking_ref,
        client_name: b.client_name,
        destination: b.destination,
        balanceCad: balance,
        paymentDueDate: due,
        overdue: Boolean(due && due < todayIso),
        dueSoon: Boolean(due && due >= todayIso && due <= threeDaysIso),
      };
    })
    .filter((b) => b.balanceCad > 0)
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || Number(b.dueSoon) - Number(a.dueSoon) || b.balanceCad - a.balanceCad)
    .slice(0, 10);

  // 4. Meta Ads wasted spend & scale candidates (strictly real 30d data)
  const wastedAdCampaigns = [];
  const scaleCandidates = [];
  for (const c of campaigns || []) {
    const spend = Number(c.spend || 0);
    const metaLeads = Number(c.leads || 0);
    const cpl = c.costPerLead !== undefined && c.costPerLead !== null ? Number(c.costPerLead) : (metaLeads > 0 ? Number((spend / metaLeads).toFixed(2)) : null);
    const isActive = String(c.effectiveStatus || c.status || '').toUpperCase() === 'ACTIVE';

    if (spend >= 50 && metaLeads === 0) {
      wastedAdCampaigns.push({
        id: c.id || null,
        name: c.name || 'Unnamed Campaign',
        effectiveStatus: c.effectiveStatus || c.status || 'UNKNOWN',
        spendCad: Number(spend.toFixed(2)),
        leads: metaLeads,
        costPerLead: null,
        reason: `Spent $${spend.toFixed(2)} with 0 reported Meta leads — review targeting/creative or request pause.`,
      });
    } else if (spend >= 50 && cpl !== null && cpl > 18) {
      wastedAdCampaigns.push({
        id: c.id || null,
        name: c.name || 'Unnamed Campaign',
        effectiveStatus: c.effectiveStatus || c.status || 'UNKNOWN',
        spendCad: Number(spend.toFixed(2)),
        leads: metaLeads,
        costPerLead: Number(cpl.toFixed(2)),
        reason: `High cost/lead at $${cpl.toFixed(2)} ($${spend.toFixed(2)} spend, ${metaLeads} leads) — test fresh creative/audience.`,
      });
    } else if (isActive && metaLeads > 0 && cpl !== null && cpl < 8) {
      scaleCandidates.push({
        id: c.id || null,
        name: c.name || 'Unnamed Campaign',
        spendCad: Number(spend.toFixed(2)),
        leads: metaLeads,
        costPerLead: Number(cpl.toFixed(2)),
        reason: `Efficient at $${cpl.toFixed(2)}/lead (${metaLeads} leads) — candidate for gradual budget scaling (requires owner approval).`,
      });
    }
  }

  // 5. Prioritized action feed for owner & OpenAI Dots MCP
  const actions = [];
  for (const l of staleHotLeads.slice(0, 3)) {
    actions.push({
      priority: 'HIGH',
      category: 'stale_hot_lead',
      title: `Send quote to ${l.client_name} (${l.ageHours}h waiting)`,
      detail: `${l.source} • ${l.route}`,
      targetId: l.id,
      aiPrompt: `Draft a warm quote follow-up message for hot lead ${l.client_name} (${l.route}) and remind Pankaj Ji to send live GDS options.`,
    });
  }
  for (const b of pendingPayments.filter((x) => x.overdue || x.dueSoon).slice(0, 3)) {
    actions.push({
      priority: b.overdue ? 'HIGH' : 'MEDIUM',
      category: 'pending_payment',
      title: `${b.overdue ? 'Overdue' : 'Due soon'}: ${b.booking_ref} — CAD $${b.balanceCad.toFixed(2)}`,
      detail: `${b.client_name} • ${b.destination}${b.paymentDueDate ? ` (due ${b.paymentDueDate})` : ''}`,
      targetId: b.id,
      aiPrompt: `Draft a polite payment reminder for ${b.client_name} on booking ${b.booking_ref} (balance CAD $${b.balanceCad.toFixed(2)}).`,
    });
  }
  for (const ad of wastedAdCampaigns.slice(0, 3)) {
    actions.push({
      priority: ad.leads === 0 ? 'HIGH' : 'MEDIUM',
      category: 'wasted_ad_spend',
      title: `Ad spend alert: ${ad.name}`,
      detail: ad.reason,
      targetId: ad.id,
      aiPrompt: `Analyze Meta campaign "${ad.name}" (${ad.reason}) and prepare a recommendation (do NOT modify budget without approval).`,
    });
  }
  for (const q of unansweredQuotes.slice(0, 3)) {
    actions.push({
      priority: q.expiringSoon ? 'HIGH' : 'MEDIUM',
      category: 'unanswered_quote',
      title: `Follow up on Quote ${q.quote_ref} (${q.client_name})`,
      detail: `${q.destination} • sent ${q.ageHours}h ago${q.expiringSoon ? ' • expiring soon' : ''}`,
      targetId: q.id,
      aiPrompt: `Draft a gentle WhatsApp follow-up checking if ${q.client_name} wants to hold an option on quote ${q.quote_ref} (${q.destination}).`,
    });
  }
  for (const ad of scaleCandidates.slice(0, 2)) {
    actions.push({
      priority: 'LOW',
      category: 'scale_campaign',
      title: `Scale candidate: ${ad.name}`,
      detail: ad.reason,
      targetId: ad.id,
      aiPrompt: `Prepare a conservative budget scaling proposal for Meta campaign "${ad.name}" ($${ad.costPerLead}/lead) for Pankaj Ji's approval.`,
    });
  }

  return {
    ok: true,
    generatedAt: new Date(nowMs).toISOString(),
    summary: {
      staleHotLeadsCount: staleHotLeads.length,
      unansweredQuotesCount: unansweredQuotes.length,
      pendingPaymentsCount: pendingPayments.length,
      pendingBalanceCad: Number(pendingPayments.reduce((s, b) => s + b.balanceCad, 0).toFixed(2)),
      wastedAdCampaignsCount: wastedAdCampaigns.length,
      scaleCandidatesCount: scaleCandidates.length,
      adSpend30dCad: Number(adSpendSummary?.amountSpent || 0),
    },
    staleHotLeads,
    unansweredQuotes,
    pendingPayments,
    wastedAdCampaigns,
    scaleCandidates,
    actions,
  };
}

export async function getGrowthInsights() {
  if (!supabase) {
    return analyzeGrowthData({});
  }
  const [leadsRes, quotesRes, bookingsRes, ccData] = await Promise.all([
    supabase
      .from('leads')
      .select('id, client_name, phone, source, service_interest, route_or_destination, temperature, status, created_at')
      .order('created_at', { ascending: false })
      .limit(500),
    supabase
      .from('quotes')
      .select('id, quote_ref, lead_id, client_name, phone, destination, status, sent_at, valid_until, updated_at, created_at')
      .order('created_at', { ascending: false })
      .limit(300),
    supabase
      .from('bookings')
      .select('id, booking_ref, client_name, destination, amount_cad, amount_paid_cad, payment_status, payment_due_date, booking_status')
      .neq('booking_status', 'Cancelled')
      .limit(400),
    getCommandCentreData({ range: '30d', mode: 'cached' }).catch(() => null),
  ]);

  return analyzeGrowthData({
    leads: leadsRes.error ? [] : leadsRes.data || [],
    quotes: quotesRes.error ? [] : quotesRes.data || [],
    bookings: bookingsRes.error ? [] : bookingsRes.data || [],
    campaigns: ccData?.ads?.campaigns || [],
    adSpendSummary: ccData?.ads?.summary || {},
  });
}
