import { config } from '../config.js';
import { supabase } from '../supabaseClient.js';

function getWhatsAppAuth() {
  const token = config.whatsappToken || config.metaSystemUserToken || config.metaPageAccessToken;
  const wabaId = config.whatsappWabaId;
  const version = config.metaGraphApiVersion || 'v27.0';
  return { token, wabaId, version };
}

function normalizeStatusGroup(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'APPROVED') return 'APPROVED';
  if (s === 'PENDING' || s === 'IN_APPEAL' || s === 'PENDING_DELETION') return 'PENDING';
  if (s === 'REJECTED') return 'REJECTED';
  if (s === 'PAUSED' || s === 'LIMIT_EXCEEDED') return 'PAUSED';
  if (s === 'DISABLED' || s === 'DELETED' || s === 'ARCHIVED') return 'DISABLED';
  return 'PENDING';
}

/**
 * Retrieve all WhatsApp Cloud API message templates directly from Meta WABA API.
 * Grouped by Approved, Pending, Rejected, Paused, Disabled. Never simulates approval.
 */
export async function listWhatsAppTemplates({ status = 'all', limit = 100 } = {}) {
  const { token, wabaId, version } = getWhatsAppAuth();
  const nowIso = new Date().toISOString();

  if (!token || !wabaId) {
    return {
      ok: false,
      configured: false,
      error: 'WHATSAPP_TOKEN or WHATSAPP_WABA_ID is not configured.',
      templates: [],
      grouped: { APPROVED: [], PENDING: [], REJECTED: [], PAUSED: [], DISABLED: [] },
      counts: { total: 0, APPROVED: 0, PENDING: 0, REJECTED: 0, PAUSED: 0, DISABLED: 0 },
      timestamp: nowIso,
    };
  }

  const fields = 'id,name,status,category,language,components,rejected_reason,quality_score,last_updated_time';
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(wabaId)}/message_templates?fields=${encodeURIComponent(fields)}&limit=${Math.min(200, Math.max(1, Number(limit) || 100))}`;

  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        configured: true,
        waba_id: wabaId,
        error: data?.error?.message || `Meta Graph API HTTP ${res.status}`,
        error_code: data?.error?.code || null,
        templates: [],
        grouped: { APPROVED: [], PENDING: [], REJECTED: [], PAUSED: [], DISABLED: [] },
        counts: { total: 0, APPROVED: 0, PENDING: 0, REJECTED: 0, PAUSED: 0, DISABLED: 0 },
        timestamp: nowIso,
      };
    }

    const raw = Array.isArray(data.data) ? data.data : [];
    const normalized = raw.map((t) => {
      const group = normalizeStatusGroup(t.status);
      const bodyComp = (t.components || []).find((c) => String(c.type || '').toUpperCase() === 'BODY');
      const headerComp = (t.components || []).find((c) => String(c.type || '').toUpperCase() === 'HEADER');
      const footerComp = (t.components || []).find((c) => String(c.type || '').toUpperCase() === 'FOOTER');
      const buttonsComp = (t.components || []).find((c) => String(c.type || '').toUpperCase() === 'BUTTONS');
      return {
        id: t.id,
        name: t.name,
        status: String(t.status || 'UNKNOWN').toUpperCase(),
        status_group: group,
        category: String(t.category || 'UTILITY').toUpperCase(),
        language: t.language || 'en_US',
        rejected_reason: t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : null,
        quality_score: t.quality_score?.score || null,
        header: headerComp || null,
        body: bodyComp?.text || '',
        footer: footerComp?.text || '',
        buttons: buttonsComp?.buttons || [],
        components: t.components || [],
        last_updated_time: t.last_updated_time || null,
      };
    });

    const filterStatus = String(status || 'all').toUpperCase();
    const filtered =
      filterStatus === 'ALL'
        ? normalized
        : normalized.filter((t) => t.status === filterStatus || t.status_group === filterStatus);

    const grouped = { APPROVED: [], PENDING: [], REJECTED: [], PAUSED: [], DISABLED: [] };
    for (const t of normalized) {
      if (!grouped[t.status_group]) grouped[t.status_group] = [];
      grouped[t.status_group].push(t);
    }

    return {
      ok: true,
      configured: true,
      waba_id: wabaId,
      count: filtered.length,
      templates: filtered,
      grouped,
      counts: {
        total: normalized.length,
        APPROVED: grouped.APPROVED.length,
        PENDING: grouped.PENDING.length,
        REJECTED: grouped.REJECTED.length,
        PAUSED: grouped.PAUSED.length,
        DISABLED: grouped.DISABLED.length,
      },
      timestamp: nowIso,
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      waba_id: wabaId,
      error: `Failed to reach Meta WABA templates API: ${err.message}`,
      templates: [],
      grouped: { APPROVED: [], PENDING: [], REJECTED: [], PAUSED: [], DISABLED: [] },
      counts: { total: 0, APPROVED: 0, PENDING: 0, REJECTED: 0, PAUSED: 0, DISABLED: 0 },
      timestamp: nowIso,
    };
  }
}

/**
 * Submit a new WhatsApp template to Meta Cloud API for real Meta review & approval.
 * Never simulates approval.
 */
export async function createWhatsAppTemplate({
  name,
  language = 'en_US',
  category = 'UTILITY',
  body,
  variables = [],
  examples = [],
  header = null,
  footer = '',
  buttons = [],
} = {}) {
  const { token, wabaId, version } = getWhatsAppAuth();
  const nowIso = new Date().toISOString();

  const cleanName = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  const cleanBody = String(body || '').trim();
  const cleanCategory = String(category || 'UTILITY').toUpperCase();
  const cleanLang = String(language || 'en_US').trim();

  if (!cleanName || !cleanBody) {
    throw Object.assign(new Error('Template name (lowercase_snake_case) and body text are required.'), {
      statusCode: 400,
    });
  }
  if (!['MARKETING', 'UTILITY', 'AUTHENTICATION'].includes(cleanCategory)) {
    throw Object.assign(new Error('category must be MARKETING, UTILITY, or AUTHENTICATION.'), {
      statusCode: 400,
    });
  }
  if (!token || !wabaId) {
    return {
      ok: false,
      submitted: false,
      error: 'WHATSAPP_TOKEN or WHATSAPP_WABA_ID is not configured on the server.',
      timestamp: nowIso,
    };
  }

  const components = [];

  // Optional HEADER (TEXT, IMAGE, VIDEO, DOCUMENT)
  if (header && header.format) {
    const fmt = String(header.format).toUpperCase();
    const hComp = { type: 'HEADER', format: fmt };
    if (fmt === 'TEXT' && header.text) {
      hComp.text = String(header.text).slice(0, 60);
      if (/\{\{\d+\}\}/.test(hComp.text) && header.example) {
        hComp.example = { header_text: [String(header.example)] };
      }
      components.push(hComp);
    } else if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(fmt)) {
      if (header.example_handle || header.example_url) {
        hComp.example = { header_handle: [String(header.example_handle || header.example_url)] };
      }
      components.push(hComp);
    }
  }

  // Required BODY + variable examples if {{1}} placeholders exist
  const bodyComp = { type: 'BODY', text: cleanBody.slice(0, 1024) };
  const placeholderMatches = cleanBody.match(/\{\{\d+\}\}/g) || [];
  const exampleValues = (Array.isArray(examples) && examples.length > 0 ? examples : variables)
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  if (placeholderMatches.length > 0) {
    const needed = Math.max(
      ...placeholderMatches.map((m) => Number(m.replace(/\D/g, '')) || 1)
    );
    const padded = Array.from({ length: needed }, (_, idx) => exampleValues[idx] || `Sample ${idx + 1}`);
    bodyComp.example = { body_text: [padded] };
  }
  components.push(bodyComp);

  // Optional FOOTER
  if (footer && String(footer).trim()) {
    components.push({ type: 'FOOTER', text: String(footer).trim().slice(0, 60) });
  }

  // Optional BUTTONS (QUICK_REPLY, URL, PHONE_NUMBER)
  if (Array.isArray(buttons) && buttons.length > 0) {
    const normalizedButtons = buttons
      .slice(0, 3)
      .map((b) => {
        const bType = String(b.type || 'QUICK_REPLY').toUpperCase();
        if (bType === 'URL' && b.url) {
          return { type: 'URL', text: String(b.text || 'View').slice(0, 25), url: String(b.url) };
        }
        if (bType === 'PHONE_NUMBER' && b.phone_number) {
          return {
            type: 'PHONE_NUMBER',
            text: String(b.text || 'Call Us').slice(0, 25),
            phone_number: String(b.phone_number),
          };
        }
        return { type: 'QUICK_REPLY', text: String(b.text || 'Yes').slice(0, 25) };
      })
      .filter((b) => b.text);
    if (normalizedButtons.length > 0) {
      components.push({ type: 'BUTTONS', buttons: normalizedButtons });
    }
  }

  const payload = {
    name: cleanName,
    language: cleanLang,
    category: cleanCategory,
    components,
  };

  try {
    const res = await fetch(
      `https://graph.facebook.com/${version}/${encodeURIComponent(wabaId)}/message_templates`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        submitted: false,
        waba_id: wabaId,
        name: cleanName,
        error: data?.error?.error_user_msg || data?.error?.message || `Meta Graph API HTTP ${res.status}`,
        error_code: data?.error?.code || null,
        error_subcode: data?.error?.error_subcode || null,
        timestamp: nowIso,
      };
    }

    return {
      ok: true,
      submitted: true,
      record_id: data.id,
      template_id: data.id,
      name: cleanName,
      language: cleanLang,
      category: data.category || cleanCategory,
      status: String(data.status || 'PENDING').toUpperCase(),
      note: 'Submitted to Meta for real review. Status will update from Meta once reviewed.',
      timestamp: nowIso,
    };
  } catch (err) {
    return {
      ok: false,
      submitted: false,
      error: `Failed to submit template to Meta: ${err.message}`,
      timestamp: nowIso,
    };
  }
}

/**
 * Retrieve real template status and rejection reason directly from Meta Cloud API.
 */
export async function getWhatsAppTemplateStatus(templateId) {
  const id = String(templateId || '').trim();
  const nowIso = new Date().toISOString();
  if (!id) {
    throw Object.assign(new Error('template_id is required.'), { statusCode: 400 });
  }
  const { token, wabaId, version } = getWhatsAppAuth();
  if (!token || !wabaId) {
    return {
      ok: false,
      found: false,
      template_id: id,
      error: 'WHATSAPP_TOKEN or WHATSAPP_WABA_ID is not configured.',
      timestamp: nowIso,
    };
  }

  // If numeric Meta template ID, fetch node directly; otherwise look up by name on WABA
  const isNumericId = /^\d+$/.test(id);
  const fields = 'id,name,status,category,language,rejected_reason,quality_score,components,last_updated_time';
  const url = isNumericId
    ? `https://graph.facebook.com/${version}/${encodeURIComponent(id)}?fields=${encodeURIComponent(fields)}`
    : `https://graph.facebook.com/${version}/${encodeURIComponent(wabaId)}/message_templates?name=${encodeURIComponent(id)}&fields=${encodeURIComponent(fields)}`;

  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        found: false,
        template_id: id,
        error: data?.error?.message || `Meta Graph API HTTP ${res.status}`,
        error_code: data?.error?.code || null,
        timestamp: nowIso,
      };
    }

    const item = isNumericId ? data : Array.isArray(data.data) ? data.data[0] : null;
    if (!item || !item.id) {
      return {
        ok: false,
        found: false,
        template_id: id,
        error: `Template "${id}" not found on WABA ${wabaId}.`,
        timestamp: nowIso,
      };
    }

    return {
      ok: true,
      found: true,
      record_id: item.id,
      template_id: item.id,
      name: item.name,
      status: String(item.status || 'UNKNOWN').toUpperCase(),
      status_group: normalizeStatusGroup(item.status),
      category: String(item.category || '').toUpperCase(),
      language: item.language,
      rejected_reason: item.rejected_reason && item.rejected_reason !== 'NONE' ? item.rejected_reason : null,
      quality_score: item.quality_score?.score || null,
      last_updated_time: item.last_updated_time || null,
      components: item.components || [],
      timestamp: nowIso,
    };
  } catch (err) {
    return {
      ok: false,
      found: false,
      template_id: id,
      error: `Failed to fetch template status from Meta: ${err.message}`,
      timestamp: nowIso,
    };
  }
}

/**
 * Retrieve WhatsApp Business Account pricing & expense analytics using Meta's WABA pricing_analytics API.
 * Strictly separated from Meta Ads spend and reconciled against local outbound logs when available.
 */
export async function getWhatsAppPricingAnalytics({
  startDate = '',
  endDate = '',
  granularity = 'DAILY',
} = {}) {
  const { token, wabaId, version } = getWhatsAppAuth();
  const now = new Date();
  const nowIso = now.toISOString();

  const endDt = endDate ? new Date(`${String(endDate).slice(0, 10)}T23:59:59Z`) : now;
  const startDt = startDate
    ? new Date(`${String(startDate).slice(0, 10)}T00:00:00Z`)
    : new Date(endDt.getTime() - 29 * 86400000);

  const startUnix = Math.floor(startDt.getTime() / 1000);
  const endUnix = Math.floor(endDt.getTime() / 1000);
  const gran = String(granularity || 'DAILY').toUpperCase() === 'MONTHLY' ? 'MONTHLY' : 'DAILY';
  const startIso = startDt.toISOString().slice(0, 10);
  const endIso = endDt.toISOString().slice(0, 10);

  // Reconcile against Supabase outbound WhatsApp logs in same date window
  let localOutboundCount = 0;
  if (supabase) {
    try {
      const { count } = await supabase
        .from('whatsapp_messages')
        .select('id', { count: 'exact', head: true })
        .eq('direction', 'Outbound')
        .gte('created_at', startDt.toISOString())
        .lte('created_at', endDt.toISOString());
      localOutboundCount = Number(count || 0);
    } catch {
      // non-blocking
    }
  }

  if (!token || !wabaId) {
    return {
      ok: false,
      configured: false,
      separate_from_meta_ads: true,
      date_range: { start_date: startIso, end_date: endIso, granularity: gran },
      currency: config.agencyCurrency || 'CAD',
      totals: { total_spend: 0, total_volume: 0, billable_volume: 0, free_volume: 0 },
      by_category: [],
      series: [],
      reconciliation: {
        local_outbound_logged: localOutboundCount,
        meta_billing_source: 'unconfigured',
        status: 'unconfigured',
      },
      error: 'WHATSAPP_TOKEN or WHATSAPP_WABA_ID is not configured.',
      timestamp: nowIso,
    };
  }

  // Query Meta WABA pricing_analytics API + WABA currency metadata
  const pricingField = `pricing_analytics.start(${startUnix}).end(${endUnix}).granularity(${gran}).dimensions(["PRICING_CATEGORY","PRICING_TYPE","COUNTRY"])`;
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(wabaId)}?fields=currency,name,${encodeURIComponent(pricingField)}`;

  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      return {
        ok: false,
        configured: true,
        waba_id: wabaId,
        separate_from_meta_ads: true,
        date_range: { start_date: startIso, end_date: endIso, granularity: gran },
        currency: data?.currency || config.agencyCurrency || 'USD',
        totals: { total_spend: 0, total_volume: 0, billable_volume: 0, free_volume: 0 },
        by_category: [],
        series: [],
        reconciliation: {
          local_outbound_logged: localOutboundCount,
          meta_billing_source: 'pricing_analytics_api_error',
          status: 'api_error',
        },
        error: data?.error?.message || `Meta pricing_analytics HTTP ${res.status}`,
        error_code: data?.error?.code || null,
        timestamp: nowIso,
      };
    }

    const currency = data?.currency || 'USD';
    const dataPoints = data?.pricing_analytics?.data?.[0]?.data_points || [];

    const byCategoryMap = new Map();
    const byPeriodMap = new Map();
    let totalSpend = 0;
    let totalVolume = 0;
    let billableVolume = 0;
    let freeVolume = 0;

    for (const dp of dataPoints) {
      const cat = String(dp.pricing_category || 'SERVICE').toUpperCase();
      const pType = String(dp.pricing_type || 'REGULAR').toUpperCase();
      const vol = Number(dp.volume || 0);
      const cost = Number(dp.cost || 0);
      const periodStart = dp.start ? new Date(Number(dp.start) * 1000).toISOString().slice(0, gran === 'MONTHLY' ? 7 : 10) : startIso;

      totalVolume += vol;
      totalSpend += cost;
      const isFree = pType.includes('FREE') || cost === 0;
      if (isFree) freeVolume += vol;
      else billableVolume += vol;

      if (!byCategoryMap.has(cat)) {
        byCategoryMap.set(cat, { category: cat, volume: 0, billable_volume: 0, free_volume: 0, cost: 0 });
      }
      const cEntry = byCategoryMap.get(cat);
      cEntry.volume += vol;
      cEntry.cost = Number((cEntry.cost + cost).toFixed(4));
      if (isFree) cEntry.free_volume += vol;
      else cEntry.billable_volume += vol;

      if (!byPeriodMap.has(periodStart)) {
        byPeriodMap.set(periodStart, { period: periodStart, volume: 0, billable_volume: 0, cost: 0 });
      }
      const pEntry = byPeriodMap.get(periodStart);
      pEntry.volume += vol;
      if (!isFree) pEntry.billable_volume += vol;
      pEntry.cost = Number((pEntry.cost + cost).toFixed(4));
    }

    const byCategory = Array.from(byCategoryMap.values()).sort((a, b) => b.cost - a.cost || b.volume - a.volume);
    const series = Array.from(byPeriodMap.values()).sort((a, b) => a.period.localeCompare(b.period));

    return {
      ok: true,
      configured: true,
      waba_id: wabaId,
      waba_name: data?.name || 'Guruji Travel WABA',
      separate_from_meta_ads: true,
      date_range: { start_date: startIso, end_date: endIso, granularity: gran },
      currency,
      totals: {
        total_spend: Number(totalSpend.toFixed(4)),
        total_volume: totalVolume,
        billable_volume: billableVolume,
        free_volume: freeVolume,
      },
      by_category: byCategory,
      series,
      reconciliation: {
        meta_billing_source: 'meta_waba_pricing_analytics',
        meta_reported_volume: totalVolume,
        local_outbound_logged: localOutboundCount,
        delta: totalVolume - localOutboundCount,
        status: dataPoints.length > 0 ? 'reconciled_with_meta_billing' : 'no_billable_activity_in_range',
      },
      timestamp: nowIso,
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      waba_id: wabaId,
      separate_from_meta_ads: true,
      date_range: { start_date: startIso, end_date: endIso, granularity: gran },
      currency: config.agencyCurrency || 'USD',
      totals: { total_spend: 0, total_volume: 0, billable_volume: 0, free_volume: 0 },
      by_category: [],
      series: [],
      reconciliation: {
        local_outbound_logged: localOutboundCount,
        meta_billing_source: 'network_error',
        status: 'error',
      },
      error: `Failed to fetch Meta pricing_analytics: ${err.message}`,
      timestamp: nowIso,
    };
  }
}
