import {
  config,
  isComposioConfigured,
  isElevenLabsConfigured,
  isGeminiConfigured,
  isMetaAIConfigured,
  isPlivoConfigured,
  isSupabaseConfigured,
  isWhatsAppConfigured,
} from '../config.js';
import { supabase } from '../supabaseClient.js';

const META_TIMEOUT_MS = 8000;

export function resolveDateRange(range = '30d', fromParam = '', toParam = '') {
  const now = new Date();
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  let start = new Date(startOfToday);
  let end = new Date(endOfToday);
  let label = 'Last 30 Days';

  if (range === 'today') {
    label = 'Today';
  } else if (range === 'yesterday') {
    start.setDate(start.getDate() - 1);
    end = new Date(start);
    end.setHours(23, 59, 59, 999);
    label = 'Yesterday';
  } else if (range === '7d') {
    start.setDate(start.getDate() - 6);
    label = 'Last 7 Days';
  } else if (range === 'custom' && fromParam && toParam) {
    const parsedFrom = new Date(`${fromParam}T00:00:00`);
    const parsedTo = new Date(`${toParam}T23:59:59.999`);
    if (!Number.isNaN(parsedFrom.getTime()) && !Number.isNaN(parsedTo.getTime()) && parsedFrom <= parsedTo) {
      start = parsedFrom;
      end = parsedTo;
      label = `${fromParam} to ${toParam}`;
    } else {
      start.setDate(start.getDate() - 29);
      label = 'Last 30 Days';
    }
  } else {
    start.setDate(start.getDate() - 29);
    label = 'Last 30 Days';
  }

  const fmtDate = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  return {
    range,
    label,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    sinceDate: fmtDate(start),
    untilDate: fmtDate(end),
    todayStartIso: startOfToday.toISOString(),
    todayEndIso: endOfToday.toISOString(),
  };
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = META_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function safeSupabaseSelect(table, builderFn) {
  if (!supabase) return { available: false, rows: [], error: 'Supabase not configured' };
  try {
    let query = supabase.from(table).select('*');
    if (typeof builderFn === 'function') {
      query = builderFn(query);
    }
    const { data, error } = await query;
    if (error) {
      return { available: false, rows: [], error: error.message };
    }
    return { available: true, rows: data || [], error: null };
  } catch (err) {
    return { available: false, rows: [], error: err.message };
  }
}

async function fetchComposioConnectedSlugs() {
  if (!isComposioConfigured) {
    return { configured: false, connected: [], error: 'Composio API key not configured' };
  }
  try {
    const baseUrl = (process.env.COMPOSIO_BASE_URL || 'https://backend.composio.dev/api/v3.1').replace(/\/+$/, '');
    const { ok, data } = await fetchJsonWithTimeout(
      `${baseUrl}/connected_accounts?limit=100`,
      { headers: { 'x-api-key': config.composioApiKey, Accept: 'application/json' } },
      5000
    );
    if (!ok) return { configured: true, connected: [], error: 'Unable to reach Composio' };
    const items = Array.isArray(data?.items) ? data.items : [];
    const connected = items
      .filter((i) => ['ACTIVE', 'CONNECTED'].includes(String(i?.status || '').toUpperCase()))
      .map((i) => ({
        id: i.id,
        userId: i.user_id,
        slug: String(i?.toolkit?.slug || i?.appName || '').toLowerCase(),
      }));
    return { configured: true, connected, error: null };
  } catch (err) {
    return { configured: true, connected: [], error: err.message };
  }
}

function extractLeadCountFromActions(actions = []) {
  if (!Array.isArray(actions)) return 0;
  let total = 0;
  for (const a of actions) {
    const t = String(a?.action_type || '').toLowerCase();
    if (
      t === 'lead' ||
      t === 'onsite_conversion.lead_grouped' ||
      t === 'offsite_conversion.fb_pixel_lead' ||
      t === 'onsite_conversion.messaging_conversation_started_7d'
    ) {
      total += Number(a?.value || 0);
    }
  }
  return total;
}

async function fetchMetaAdsData(dateRange) {
  const token = config.metaSystemUserToken || config.metaPageAccessToken;
  const adAccountId = config.metaAdAccountId;
  const version = config.metaGraphApiVersion || 'v27.0';

  if (!token || !adAccountId) {
    return {
      status: 'disconnected',
      reason: 'META_SYSTEM_USER_TOKEN or META_AD_ACCOUNT_ID is not configured',
      summary: {
        totalBudget: null,
        amountSpent: null,
        remainingBudget: null,
        reach: null,
        impressions: null,
        clicks: null,
        cpc: null,
        ctr: null,
        leads: null,
        costPerLead: null,
        activeCount: 0,
        pausedCount: 0,
        completedCount: 0,
      },
      campaigns: [],
      dailySpend: [],
      recommendations: [],
    };
  }

  const headers = { Authorization: `Bearer ${token}` };
  const timeRangeParam = encodeURIComponent(
    JSON.stringify({ since: dateRange.sinceDate, until: dateRange.untilDate })
  );

  const campaignsUrl =
    `https://graph.facebook.com/${version}/${encodeURIComponent(adAccountId)}/campaigns` +
    `?fields=id,name,status,effective_status,objective,daily_budget,lifetime_budget,budget_remaining,start_time,stop_time&limit=50`;

  const campaignInsightsUrl =
    `https://graph.facebook.com/${version}/${encodeURIComponent(adAccountId)}/insights` +
    `?level=campaign&time_range=${timeRangeParam}&fields=campaign_id,campaign_name,spend,reach,impressions,clicks,cpc,ctr,actions&limit=50`;

  const dailyInsightsUrl =
    `https://graph.facebook.com/${version}/${encodeURIComponent(adAccountId)}/insights` +
    `?level=account&time_increment=1&time_range=${timeRangeParam}&fields=date_start,spend,impressions,clicks,reach,actions&limit=60`;

  try {
    const [campRes, insRes, dailyRes] = await Promise.all([
      fetchJsonWithTimeout(campaignsUrl, { headers }),
      fetchJsonWithTimeout(campaignInsightsUrl, { headers }),
      fetchJsonWithTimeout(dailyInsightsUrl, { headers }),
    ]);

    if (!campRes.ok) {
      const msg = campRes.data?.error?.message || `Meta Ads API HTTP ${campRes.status}`;
      return {
        status: 'disconnected',
        reason: msg,
        summary: {
          totalBudget: null,
          amountSpent: null,
          remainingBudget: null,
          reach: null,
          impressions: null,
          clicks: null,
          cpc: null,
          ctr: null,
          leads: null,
          costPerLead: null,
          activeCount: 0,
          pausedCount: 0,
          completedCount: 0,
        },
        campaigns: [],
        dailySpend: [],
        recommendations: [],
      };
    }

    const rawCampaigns = Array.isArray(campRes.data?.data) ? campRes.data.data : [];
    const rawInsights = insRes.ok && Array.isArray(insRes.data?.data) ? insRes.data.data : [];
    const rawDaily = dailyRes.ok && Array.isArray(dailyRes.data?.data) ? dailyRes.data.data : [];

    const insightByCampaign = new Map();
    for (const row of rawInsights) {
      if (row.campaign_id) insightByCampaign.set(row.campaign_id, row);
    }

    let totalBudget = 0;
    let totalRemaining = 0;
    let hasBudget = false;
    let hasRemaining = false;
    let activeCount = 0;
    let pausedCount = 0;
    let completedCount = 0;

    let totalSpend = 0;
    let totalReach = 0;
    let totalImpressions = 0;
    let totalClicks = 0;
    let totalAdLeads = 0;

    const campaigns = rawCampaigns.map((c) => {
      const eff = String(c.effective_status || c.status || 'UNKNOWN').toUpperCase();
      if (eff === 'ACTIVE') activeCount++;
      else if (eff === 'PAUSED' || eff === 'CAMPAIGN_PAUSED') pausedCount++;
      else if (eff === 'ARCHIVED' || eff === 'DELETED' || eff === 'COMPLETED') completedCount++;

      // Meta returns budgets in minor currency units (cents)
      const lifetime = c.lifetime_budget ? Number(c.lifetime_budget) / 100 : null;
      const daily = c.daily_budget ? Number(c.daily_budget) / 100 : null;
      const budget = lifetime ?? daily ?? null;
      const remaining = c.budget_remaining ? Number(c.budget_remaining) / 100 : null;

      if (budget !== null) {
        totalBudget += budget;
        hasBudget = true;
      }
      if (remaining !== null) {
        totalRemaining += remaining;
        hasRemaining = true;
      }

      const ins = insightByCampaign.get(c.id) || {};
      const spend = Number(ins.spend || 0);
      const reach = Number(ins.reach || 0);
      const impressions = Number(ins.impressions || 0);
      const clicks = Number(ins.clicks || 0);
      const cpc = clicks > 0 ? Number((spend / clicks).toFixed(2)) : Number(ins.cpc || 0);
      const ctr = impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : Number(ins.ctr || 0);
      const leads = extractLeadCountFromActions(ins.actions);
      const cpl = leads > 0 ? Number((spend / leads).toFixed(2)) : null;

      totalSpend += spend;
      totalReach += reach;
      totalImpressions += impressions;
      totalClicks += clicks;
      totalAdLeads += leads;

      return {
        id: c.id,
        name: c.name,
        status: c.status,
        effectiveStatus: eff,
        objective: c.objective || '—',
        budgetType: lifetime !== null ? 'Lifetime' : daily !== null ? 'Daily' : 'None',
        budget,
        remaining,
        spend: Number(spend.toFixed(2)),
        reach,
        impressions,
        clicks,
        cpc,
        ctr,
        leads,
        costPerLead: cpl,
      };
    });

    const dailySpend = rawDaily.map((d) => ({
      date: d.date_start,
      spend: Number(Number(d.spend || 0).toFixed(2)),
      clicks: Number(d.clicks || 0),
      impressions: Number(d.impressions || 0),
      reach: Number(d.reach || 0),
      leads: extractLeadCountFromActions(d.actions),
    }));

    // Real data-driven AI recommendations (never fabricated metrics)
    const recommendations = [];
    for (const c of campaigns) {
      if (c.effectiveStatus === 'ACTIVE' && c.impressions >= 500 && c.ctr < 1.0) {
        recommendations.push({
          severity: 'orange',
          campaign: c.name,
          text: `CTR is ${c.ctr}% across ${c.impressions.toLocaleString()} impressions — test a fresh creative hook or narrower Canada–India audience.`,
        });
      }
      if (c.effectiveStatus === 'ACTIVE' && c.spend > 25 && c.leads === 0) {
        recommendations.push({
          severity: 'red',
          campaign: c.name,
          text: `$${c.spend.toFixed(2)} spent with 0 recorded leads in this window — review lead form or pause underperforming ad sets.`,
        });
      }
      if (c.effectiveStatus === 'ACTIVE' && c.leads > 0 && c.costPerLead !== null && c.costPerLead < 8) {
        recommendations.push({
          severity: 'green',
          campaign: c.name,
          text: `Strong efficiency at $${c.costPerLead.toFixed(2)}/lead (${c.leads} leads) — candidate for gradual budget scaling.`,
        });
      }
    }

    const overallCpc = totalClicks > 0 ? Number((totalSpend / totalClicks).toFixed(2)) : 0;
    const overallCtr = totalImpressions > 0 ? Number(((totalClicks / totalImpressions) * 100).toFixed(2)) : 0;
    const overallCpl = totalAdLeads > 0 ? Number((totalSpend / totalAdLeads).toFixed(2)) : null;

    return {
      status: 'connected',
      reason: null,
      summary: {
        totalBudget: hasBudget ? Number(totalBudget.toFixed(2)) : 0,
        amountSpent: Number(totalSpend.toFixed(2)),
        remainingBudget: hasRemaining
          ? Number(totalRemaining.toFixed(2))
          : hasBudget
          ? Number(Math.max(0, totalBudget - totalSpend).toFixed(2))
          : 0,
        reach: totalReach,
        impressions: totalImpressions,
        clicks: totalClicks,
        cpc: overallCpc,
        ctr: overallCtr,
        leads: totalAdLeads,
        costPerLead: overallCpl,
        activeCount,
        pausedCount,
        completedCount,
      },
      campaigns,
      dailySpend,
      recommendations,
    };
  } catch (err) {
    return {
      status: 'disconnected',
      reason: err.message,
      summary: {
        totalBudget: null,
        amountSpent: null,
        remainingBudget: null,
        reach: null,
        impressions: null,
        clicks: null,
        cpc: null,
        ctr: null,
        leads: null,
        costPerLead: null,
        activeCount: 0,
        pausedCount: 0,
        completedCount: 0,
      },
      campaigns: [],
      dailySpend: [],
      recommendations: [],
    };
  }
}

export async function updateMetaCampaignStatus(campaignId, nextStatus) {
  const normalized = String(nextStatus || '').toUpperCase();
  if (!['ACTIVE', 'PAUSED'].includes(normalized)) {
    throw new Error('Status must be ACTIVE or PAUSED');
  }
  const token = config.metaSystemUserToken || config.metaPageAccessToken;
  if (!token) throw new Error('META_SYSTEM_USER_TOKEN is not configured');

  const version = config.metaGraphApiVersion || 'v27.0';
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(campaignId)}`;
  const { ok, status, data } = await fetchJsonWithTimeout(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ status: normalized }),
  });

  if (!ok) {
    throw new Error(data?.error?.message || `Meta campaign update failed (${status})`);
  }
  return { id: campaignId, status: normalized, success: true };
}

export async function getCommandCentreData({ range = '30d', from = '', to = '' } = {}) {
  const dateRange = resolveDateRange(range, from, to);

  // Fetch all real sources in parallel — ZERO fake/demo fallback data
  const [
    leadsRes,
    bookingsRes,
    followUpsRes,
    callLogsRes,
    whatsappRes,
    metaLogsRes,
    aiTasksRes,
    chatMsgsRes,
    metaAds,
    composioRes,
  ] = await Promise.all([
    safeSupabaseSelect('leads', (q) => q.order('created_at', { ascending: false })),
    safeSupabaseSelect('bookings', (q) => q.order('created_at', { ascending: false })),
    safeSupabaseSelect('follow_ups', (q) => q.order('scheduled_for', { ascending: true })),
    safeSupabaseSelect('call_logs', (q) => q.order('created_at', { ascending: false })),
    safeSupabaseSelect('whatsapp_messages', (q) => q.order('created_at', { ascending: false })),
    safeSupabaseSelect('meta_reply_logs', (q) => q.order('created_at', { ascending: false })),
    safeSupabaseSelect('ai_agent_tasks', (q) => q.order('created_at', { ascending: false })),
    safeSupabaseSelect('chat_messages', (q) =>
      q.eq('role', 'assistant').gte('created_at', dateRange.startIso).lte('created_at', dateRange.endIso)
    ),
    fetchMetaAdsData(dateRange),
    fetchComposioConnectedSlugs(),
  ]);

  const inRange = (iso) => {
    if (!iso) return false;
    const t = new Date(iso).getTime();
    return t >= new Date(dateRange.startIso).getTime() && t <= new Date(dateRange.endIso).getTime();
  };

  const isToday = (iso) => {
    if (!iso) return false;
    const t = new Date(iso).getTime();
    return t >= new Date(dateRange.todayStartIso).getTime() && t <= new Date(dateRange.todayEndIso).getTime();
  };

  // 1. Business Overview — Leads & Bookings (strictly filtered by selected date range)
  const leads = leadsRes.rows.filter((l) => inRange(l.created_at));
  const bookings = bookingsRes.rows.filter((b) => inRange(b.created_at));
  const activeBookings = bookings.filter((b) => b.booking_status !== 'Cancelled');

  const totalLeads = leads.length;
  const newLeads = leads.filter((l) => l.status === 'New').length;
  const hotLeads = leads.filter((l) => (l.temperature || '').toLowerCase() === 'hot').length;
  const convertedLeads = leads.filter((l) => l.status === 'Converted').length;
  const conversionRate = totalLeads > 0 ? Number(((convertedLeads / totalLeads) * 100).toFixed(1)) : 0;

  const totalBookings = activeBookings.length;
  const totalRevenue = Number(activeBookings.reduce((s, b) => s + Number(b.amount_cad || 0), 0).toFixed(2));
  const totalProfit = Number(activeBookings.reduce((s, b) => s + Number(b.profit_cad || 0), 0).toFixed(2));

  // Today's enquiries, AI replies, pending & missed
  const metaLogsInRange = metaLogsRes.rows.filter((m) => inRange(m.created_at));
  const metaLogsToday = metaLogsRes.rows.filter((m) => isToday(m.created_at));
  const waInRange = whatsappRes.rows.filter((w) => inRange(w.created_at));
  const waToday = whatsappRes.rows.filter((w) => isToday(w.created_at));
  const leadsToday = leadsRes.rows.filter((l) => isToday(l.created_at));

  const todayEnquiries =
    leadsToday.length +
    metaLogsToday.filter((m) => m.status !== 'skipped').length +
    waToday.filter((w) => w.direction === 'Inbound').length;

  const todayAiReplies =
    metaLogsToday.filter((m) => m.status === 'sent').length +
    waToday.filter((w) => w.direction === 'Outbound' && w.replied_by_maya).length;

  const todayPendingReplies =
    metaLogsToday.filter((m) => m.status === 'pending').length +
    leadsToday.filter((l) => l.status === 'New').length;

  const todayMissedEnquiries =
    metaLogsToday.filter((m) => m.status === 'failed').length +
    callLogsRes.rows.filter((c) => isToday(c.created_at) && ['Missed', 'Failed'].includes(c.status)).length;

  // 3. Communication Analytics
  const fbEnquiries =
    leads.filter((l) => l.source === 'Facebook').length +
    metaLogsInRange.filter((m) => m.platform === 'facebook' && m.status !== 'skipped').length;
  const igEnquiries =
    leads.filter((l) => l.source === 'Instagram').length +
    metaLogsInRange.filter((m) => m.platform === 'instagram' && m.status !== 'skipped').length;
  const waEnquiries =
    leads.filter((l) => l.source === 'WhatsApp').length +
    waInRange.filter((w) => w.direction === 'Inbound').length;
  const emailEnquiries = leads.filter((l) => (l.source || '').toLowerCase() === 'email').length;

  const commentLogs = metaLogsInRange.filter((m) =>
    ['fb_comment', 'fb_ad_comment', 'ig_comment', 'ig_ad_comment'].includes(m.channel)
  );
  const dmLogs = metaLogsInRange.filter((m) => ['fb_dm', 'ig_dm'].includes(m.channel));

  const commentsReceived = commentLogs.filter((m) => m.status !== 'skipped').length;
  const commentsReplied = commentLogs.filter((m) => m.status === 'sent').length;
  const commentsPending = commentLogs.filter((m) => m.status === 'pending' || m.status === 'failed').length;

  const dmsReceived =
    dmLogs.filter((m) => m.status !== 'skipped').length +
    waInRange.filter((w) => w.direction === 'Inbound').length;
  const dmsReplied =
    dmLogs.filter((m) => m.status === 'sent').length +
    waInRange.filter((w) => w.direction === 'Outbound' && w.replied_by_maya).length;
  const dmsPending = Math.max(0, dmsReceived - dmsReplied);

  const totalHandled = commentsReceived + dmsReceived;
  const totalReplied = commentsReplied + dmsReplied;
  const aiResponseRate = totalHandled > 0 ? Number(((totalReplied / totalHandled) * 100).toFixed(1)) : null;

  const latencies = metaLogsInRange
    .filter((m) => m.status === 'sent' && Number(m.duration_ms) > 0)
    .map((m) => Number(m.duration_ms));
  const avgResponseTimeMs =
    latencies.length > 0 ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null;

  const channelSources = ['Facebook', 'Instagram', 'WhatsApp', 'Website', 'Referral', 'Walk-in'];
  const channelDistribution = channelSources
    .map((src) => ({
      name: src,
      value: leads.filter((l) => l.source === src).length,
    }))
    .filter((d) => d.value > 0);

  // 4. Follow-up & AI Calling
  const nowMs = Date.now();
  const allFollowUps = followUpsRes.rows;
  const followUpsInRange = allFollowUps.filter((f) => inRange(f.scheduled_for || f.created_at));
  const scheduledFollowUps = followUpsInRange.filter(
    (f) => f.status === 'Pending' && new Date(f.scheduled_for).getTime() >= nowMs
  ).length;
  const completedFollowUps = followUpsInRange.filter((f) => ['Completed', 'Sent'].includes(f.status)).length;
  const missedFollowUps = allFollowUps.filter(
    (f) => f.status === 'Pending' && new Date(f.scheduled_for).getTime() < nowMs
  ).length;
  const upcomingFollowUps = allFollowUps
    .filter((f) => f.status === 'Pending' && new Date(f.scheduled_for).getTime() >= nowMs)
    .slice(0, 5);

  const callsInRange = callLogsRes.rows.filter((c) => inRange(c.created_at));
  const totalCalls = callsInRange.length;
  const answeredCalls = callsInRange.filter((c) => ['Completed', 'In Progress'].includes(c.status)).length;
  const unansweredCalls = callsInRange.filter((c) => ['Missed', 'Failed'].includes(c.status)).length;
  const totalCallDurationSec = callsInRange.reduce((s, c) => s + Number(c.duration_seconds || 0), 0);

  const interestedCustomers = leadsRes.rows
    .filter((l) => (l.temperature || '').toLowerCase() === 'hot' || l.status === 'Quoted')
    .slice(0, 6);

  const attentionCustomers = [
    ...allFollowUps
      .filter((f) => f.status === 'Pending' && new Date(f.scheduled_for).getTime() < nowMs)
      .map((f) => ({
        id: f.id,
        name: f.client_name,
        phone: f.phone,
        reason: `Overdue ${f.channel} follow-up`,
        severity: 'red',
      })),
    ...leadsRes.rows
      .filter((l) => l.status === 'New')
      .map((l) => ({
        id: l.id,
        name: l.client_name,
        phone: l.phone,
        reason: `New ${l.source} lead awaiting response`,
        severity: 'orange',
      })),
  ].slice(0, 6);

  // 5. AI Agent Activity
  const activeAgentsList = [
    {
      name: 'JARVIS / MAYA CRM Agent',
      status: isMetaAIConfigured || isGeminiConfigured ? 'Active' : 'Disconnected',
      detail: isMetaAIConfigured ? config.metaAiModel : isGeminiConfigured ? config.geminiModel : 'No AI key',
    },
    {
      name: 'Meta Social Auto-Reply Agent',
      status:
        (config.metaPageAccessToken || config.instagramAccessToken) && config.metaAppSecret
          ? 'Active'
          : 'Pending',
      detail: 'FB/IG Comments, Ad Comments & DMs',
    },
    {
      name: 'AI Voice Calling Agent',
      status: isPlivoConfigured || isElevenLabsConfigured ? 'Active' : 'Disconnected',
      detail: isPlivoConfigured ? `Plivo ${config.plivoPhoneNumber}` : 'Voice telephony',
    },
    {
      name: 'WhatsApp Automation Agent',
      status: isWhatsAppConfigured ? 'Pending' : 'Disconnected',
      detail: 'Paused by configuration (not enabled yet)',
    },
  ];

  const aiTasksInRange = aiTasksRes.rows.filter((t) => inRange(t.created_at));
  const completedTasks =
    aiTasksInRange.filter((t) => t.status === 'Completed').length +
    metaLogsInRange.filter((m) => m.status === 'sent').length +
    chatMsgsRes.rows.length;
  const failedTasks =
    aiTasksInRange.filter((t) => t.status === 'Failed').length +
    metaLogsInRange.filter((m) => m.status === 'failed').length;

  const creatorReviews = aiTasksInRange.filter((t) => t.agent_role === 'Creator').length;
  const criticReviews = aiTasksInRange.filter((t) => t.agent_role === 'Critic').length;
  const pendingClientApprovals = aiTasksRes.rows.filter((t) => t.status === 'Pending Approval').length;

  const totalAiApiCalls = chatMsgsRes.rows.length + metaLogsInRange.filter((m) => m.status === 'sent').length + aiTasksInRange.length;
  const loggedTaskCostUsd = aiTasksInRange.reduce((s, t) => s + Number(t.estimated_cost_usd || 0), 0);
  // Transparent conservative estimate only for real executed API calls ($0.0004/call avg for flash/spark models)
  const estimatedExpensesUsd = Number((loggedTaskCostUsd + (chatMsgsRes.rows.length + metaLogsInRange.filter((m) => m.status === 'sent').length) * 0.0004).toFixed(4));

  // Integration statuses (never fake connected!)
  const connectedSlugs = new Set((composioRes.connected || []).map((c) => c.slug));
  const integrations = {
    supabase: isSupabaseConfigured && leadsRes.available ? 'connected' : 'disconnected',
    metaAds: metaAds.status,
    metaSocialWebhook:
      (config.metaPageAccessToken || config.instagramAccessToken) && config.metaAppSecret
        ? 'connected'
        : 'pending',
    whatsapp: isWhatsAppConfigured ? 'pending' : 'disconnected',
    email: connectedSlugs.has('gmail') ? 'connected' : 'disconnected',
    googleSheets: connectedSlugs.has('googlesheets') ? 'connected' : 'disconnected',
    aiCalling: isPlivoConfigured || isElevenLabsConfigured ? 'connected' : 'disconnected',
    metaReplyLogsTable: metaLogsRes.available ? 'connected' : 'pending',
    aiAgentTasksTable: aiTasksRes.available ? 'connected' : 'pending',
  };

  return {
    generatedAt: new Date().toISOString(),
    currency: config.agencyCurrency || 'CAD',
    dateRange,
    integrations,
    overview: {
      totalLeads,
      newLeads,
      hotLeads,
      convertedLeads,
      todayEnquiries,
      todayAiReplies,
      todayPendingReplies,
      todayMissedEnquiries,
      totalAdBudget: metaAds.summary.totalBudget,
      adAmountSpent: metaAds.summary.amountSpent,
      remainingAdBudget: metaAds.summary.remainingBudget,
      totalBookings,
      totalRevenue,
      totalProfit,
      conversionRate,
    },
    ads: metaAds,
    communication: {
      enquiries: {
        facebook: fbEnquiries,
        instagram: igEnquiries,
        whatsapp: waEnquiries,
        email: emailEnquiries,
      },
      comments: {
        received: commentsReceived,
        replied: commentsReplied,
        pending: commentsPending,
      },
      dms: {
        received: dmsReceived,
        replied: dmsReplied,
        pending: dmsPending,
      },
      aiResponseRate,
      avgResponseTimeMs,
      channelDistribution,
    },
    followUpCalling: {
      followUps: {
        scheduled: scheduledFollowUps,
        completed: completedFollowUps,
        missed: missedFollowUps,
        upcoming: upcomingFollowUps,
      },
      calling: {
        totalCalls,
        answeredCalls,
        unansweredCalls,
        totalDurationSeconds: totalCallDurationSec,
        avgDurationSeconds: totalCalls > 0 ? Math.round(totalCallDurationSec / totalCalls) : 0,
      },
      interestedCustomers,
      attentionCustomers,
    },
    aiActivity: {
      activeAgentsCount: activeAgentsList.filter((a) => a.status === 'Active').length,
      agents: activeAgentsList,
      completedTasks,
      failedTasks,
      creatorReviews,
      criticReviews,
      pendingClientApprovals,
      totalAiApiCalls,
      estimatedExpensesUsd,
      recentTasks: aiTasksRes.rows.slice(0, 6),
    },
  };
}

function csvEscape(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildCommandCentreCsv(data) {
  const rows = [
    ['Guruji Travel JARVIS Command Centre Report', data.dateRange.label],
    ['Generated At', data.generatedAt],
    [],
    ['Section', 'Metric', 'Value'],
    ['Business Overview', 'Total Leads', data.overview.totalLeads],
    ['Business Overview', 'New Leads', data.overview.newLeads],
    ['Business Overview', 'Hot Leads', data.overview.hotLeads],
    ['Business Overview', 'Converted Leads', data.overview.convertedLeads],
    ['Business Overview', 'Today Enquiries', data.overview.todayEnquiries],
    ['Business Overview', 'Today AI Replies', data.overview.todayAiReplies],
    ['Business Overview', 'Today Pending Replies', data.overview.todayPendingReplies],
    ['Business Overview', 'Today Missed Enquiries', data.overview.todayMissedEnquiries],
    ['Business Overview', 'Total Ad Budget', data.overview.totalAdBudget ?? 'Disconnected'],
    ['Business Overview', 'Ad Amount Spent', data.overview.adAmountSpent ?? 'Disconnected'],
    ['Business Overview', 'Remaining Ad Budget', data.overview.remainingAdBudget ?? 'Disconnected'],
    ['Business Overview', 'Total Bookings', data.overview.totalBookings],
    ['Business Overview', `Revenue (${data.currency})`, data.overview.totalRevenue],
    ['Business Overview', 'Conversion Rate (%)', data.overview.conversionRate],
    [],
    ['Communication', 'Facebook Enquiries', data.communication.enquiries.facebook],
    ['Communication', 'Instagram Enquiries', data.communication.enquiries.instagram],
    ['Communication', 'WhatsApp Enquiries', data.communication.enquiries.whatsapp],
    ['Communication', 'Email Enquiries', data.communication.enquiries.email],
    ['Communication', 'Comments Received', data.communication.comments.received],
    ['Communication', 'Comments Replied', data.communication.comments.replied],
    ['Communication', 'Comments Pending', data.communication.comments.pending],
    ['Communication', 'DMs Received', data.communication.dms.received],
    ['Communication', 'DMs Replied', data.communication.dms.replied],
    ['Communication', 'DMs Pending', data.communication.dms.pending],
    ['Communication', 'AI Response Rate (%)', data.communication.aiResponseRate ?? 'N/A'],
    ['Communication', 'Avg Response Time (ms)', data.communication.avgResponseTimeMs ?? 'N/A'],
    [],
    ['Follow-ups & Calling', 'Scheduled Follow-ups', data.followUpCalling.followUps.scheduled],
    ['Follow-ups & Calling', 'Completed Follow-ups', data.followUpCalling.followUps.completed],
    ['Follow-ups & Calling', 'Missed Follow-ups', data.followUpCalling.followUps.missed],
    ['Follow-ups & Calling', 'Total Calls', data.followUpCalling.calling.totalCalls],
    ['Follow-ups & Calling', 'Answered Calls', data.followUpCalling.calling.answeredCalls],
    ['Follow-ups & Calling', 'Unanswered Calls', data.followUpCalling.calling.unansweredCalls],
    ['Follow-ups & Calling', 'Total Call Duration (sec)', data.followUpCalling.calling.totalDurationSeconds],
    [],
    ['AI Agent Activity', 'Active Agents', data.aiActivity.activeAgentsCount],
    ['AI Agent Activity', 'Completed Tasks', data.aiActivity.completedTasks],
    ['AI Agent Activity', 'Failed Tasks', data.aiActivity.failedTasks],
    ['AI Agent Activity', 'Creator Reviews', data.aiActivity.creatorReviews],
    ['AI Agent Activity', 'Critic Reviews', data.aiActivity.criticReviews],
    ['AI Agent Activity', 'Pending Client Approvals', data.aiActivity.pendingClientApprovals],
    ['AI Agent Activity', 'AI API Calls', data.aiActivity.totalAiApiCalls],
    ['AI Agent Activity', 'Estimated AI Spend (USD)', data.aiActivity.estimatedExpensesUsd],
  ];

  if (data.ads.campaigns.length > 0) {
    rows.push(
      [],
      ['Meta Campaigns', 'Status', 'Budget', 'Spent', 'Reach', 'Impressions', 'Clicks', 'CPC', 'CTR (%)', 'Leads', 'CPL']
    );
    for (const c of data.ads.campaigns) {
      rows.push([
        c.name,
        c.effectiveStatus,
        c.budget ?? '',
        c.spend,
        c.reach,
        c.impressions,
        c.clicks,
        c.cpc,
        c.ctr,
        c.leads,
        c.costPerLead ?? '',
      ]);
    }
  }

  // UTF-8 BOM so Microsoft Excel opens Unicode cleanly
  return '\uFEFF' + rows.map((r) => r.map(csvEscape).join(',')).join('\r\n');
}

export async function syncCommandCentreToGoogleSheets(data, spreadsheetId = '') {
  const composio = await fetchComposioConnectedSlugs();
  const sheetsAccount = (composio.connected || []).find((c) => c.slug === 'googlesheets');

  if (!sheetsAccount) {
    return {
      synced: false,
      status: 'disconnected',
      message: 'Google Sheets is not connected yet. Connect Google Sheets in the Apps tab first.',
    };
  }

  const targetSheetId = (spreadsheetId || process.env.GOOGLE_SHEETS_SPREADSHEET_ID || '').trim();
  if (!targetSheetId) {
    return {
      synced: false,
      status: 'pending',
      message: 'Google Sheets is connected. Provide a Spreadsheet ID (or set GOOGLE_SHEETS_SPREADSHEET_ID in Vercel) to append live snapshots.',
    };
  }

  const baseUrl = (process.env.COMPOSIO_BASE_URL || 'https://backend.composio.dev/api/v3.1').replace(/\/+$/, '');
  const rowValues = [
    data.generatedAt,
    data.dateRange.label,
    data.overview.totalLeads,
    data.overview.newLeads,
    data.overview.hotLeads,
    data.overview.convertedLeads,
    data.overview.totalBookings,
    data.overview.totalRevenue,
    data.overview.conversionRate,
    data.overview.adAmountSpent ?? '',
    data.communication.comments.replied,
    data.communication.dms.replied,
    data.followUpCalling.calling.totalCalls,
    data.aiActivity.completedTasks,
  ];

  const execBody = {
    connected_account_id: sheetsAccount.id,
    arguments: {
      spreadsheet_id: targetSheetId,
      sheet_name: 'Sheet1',
      values: [rowValues],
    },
  };
  if (sheetsAccount.userId) execBody.user_id = sheetsAccount.userId;

  const { ok, status, data: resp } = await fetchJsonWithTimeout(`${baseUrl}/tools/execute/GOOGLESHEETS_BATCH_UPDATE`, {
    method: 'POST',
    headers: {
      'x-api-key': config.composioApiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(execBody),
  });

  if (!ok) {
    return {
      synced: false,
      status: 'failed',
      message: resp?.error?.message || `Google Sheets sync failed (${status})`,
    };
  }

  return {
    synced: true,
    status: 'connected',
    message: 'Synced live Command Centre snapshot to Google Sheets.',
  };
}
