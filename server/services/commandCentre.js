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
import { listTriggerRuns } from './triggerClient.js';

const META_TIMEOUT_MS = 8000;

function zonedWallTimeToUtcIso(ymd, hour, minute, second, ms, timeZone) {
  const [y, m, d] = ymd.split('-').map(Number);
  const utcGuessMs = Date.UTC(y, m - 1, d, hour, minute, second, ms);
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(fmt.formatToParts(new Date(utcGuessMs)).map((p) => [p.type, p.value]));
    const zonedAsUtcMs = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour === '24' ? 0 : parts.hour),
      Number(parts.minute),
      Number(parts.second),
      ms
    );
    const offsetMs = zonedAsUtcMs - utcGuessMs;
    return new Date(utcGuessMs - offsetMs).toISOString();
  } catch {
    return new Date(utcGuessMs).toISOString();
  }
}

export function resolveDateRange(range = '30d', fromParam = '', toParam = '') {
  // Anchor "Today" to Canada (America/Toronto) business day, not UTC server time
  const tz = process.env.AGENCY_TIMEZONE || 'America/Toronto';
  const now = new Date();
  const fmtInTz = (d) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d); // YYYY-MM-DD

  const todayYmd = fmtInTz(now);
  const shiftDays = (ymd, deltaDays) => {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
    return dt.toISOString().slice(0, 10);
  };

  let sinceDate = todayYmd;
  let untilDate = todayYmd;
  let label = 'Last 30 Days';

  if (range === 'today') {
    sinceDate = todayYmd;
    untilDate = todayYmd;
    label = `Today (${todayYmd})`;
  } else if (range === 'yesterday') {
    const yest = shiftDays(todayYmd, -1);
    sinceDate = yest;
    untilDate = yest;
    label = `Yesterday (${yest})`;
  } else if (range === '7d') {
    sinceDate = shiftDays(todayYmd, -6);
    untilDate = todayYmd;
    label = 'Last 7 Days';
  } else if (range === 'custom' && fromParam && toParam) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(fromParam) && /^\d{4}-\d{2}-\d{2}$/.test(toParam) && fromParam <= toParam) {
      sinceDate = fromParam;
      untilDate = toParam;
      label = `${fromParam} to ${toParam}`;
    } else {
      sinceDate = shiftDays(todayYmd, -29);
      untilDate = todayYmd;
      label = 'Last 30 Days';
    }
  } else {
    sinceDate = shiftDays(todayYmd, -29);
    untilDate = todayYmd;
    label = 'Last 30 Days';
  }

  const startIso = zonedWallTimeToUtcIso(sinceDate, 0, 0, 0, 0, tz);
  const endIso = zonedWallTimeToUtcIso(untilDate, 23, 59, 59, 999, tz);
  const todayStartIso = zonedWallTimeToUtcIso(todayYmd, 0, 0, 0, 0, tz);
  const todayEndIso = zonedWallTimeToUtcIso(todayYmd, 23, 59, 59, 999, tz);

  return {
    range,
    label,
    timezone: tz,
    startIso,
    endIso,
    sinceDate,
    untilDate,
    todayStartIso,
    todayEndIso,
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
      demographics: { regions: [], ageGender: [], platforms: [] },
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

  const regionInsightsUrl =
    `https://graph.facebook.com/${version}/${encodeURIComponent(adAccountId)}/insights` +
    `?level=account&breakdowns=region&time_range=${timeRangeParam}&fields=spend,impressions,clicks,reach,actions&limit=25`;

  const ageGenderInsightsUrl =
    `https://graph.facebook.com/${version}/${encodeURIComponent(adAccountId)}/insights` +
    `?level=account&breakdowns=age,gender&time_range=${timeRangeParam}&fields=spend,impressions,clicks,reach,actions&limit=30`;

  const platformInsightsUrl =
    `https://graph.facebook.com/${version}/${encodeURIComponent(adAccountId)}/insights` +
    `?level=account&breakdowns=publisher_platform&time_range=${timeRangeParam}&fields=spend,impressions,clicks,reach,actions&limit=10`;

  try {
    const [campRes, insRes, dailyRes, regionRes, ageGenderRes, platformRes] = await Promise.all([
      fetchJsonWithTimeout(campaignsUrl, { headers }),
      fetchJsonWithTimeout(campaignInsightsUrl, { headers }),
      fetchJsonWithTimeout(dailyInsightsUrl, { headers }),
      fetchJsonWithTimeout(regionInsightsUrl, { headers }),
      fetchJsonWithTimeout(ageGenderInsightsUrl, { headers }),
      fetchJsonWithTimeout(platformInsightsUrl, { headers }),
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
        demographics: { regions: [], ageGender: [], platforms: [] },
      };
    }

    const rawCampaigns = Array.isArray(campRes.data?.data) ? campRes.data.data : [];
    const rawInsights = insRes.ok && Array.isArray(insRes.data?.data) ? insRes.data.data : [];
    const rawDaily = dailyRes.ok && Array.isArray(dailyRes.data?.data) ? dailyRes.data.data : [];
    const rawRegions = regionRes.ok && Array.isArray(regionRes.data?.data) ? regionRes.data.data : [];
    const rawAgeGender = ageGenderRes.ok && Array.isArray(ageGenderRes.data?.data) ? ageGenderRes.data.data : [];
    const rawPlatforms = platformRes.ok && Array.isArray(platformRes.data?.data) ? platformRes.data.data : [];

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

    const formatDemoRow = (row, label) => {
      const spend = Number(Number(row.spend || 0).toFixed(2));
      const impressions = Number(row.impressions || 0);
      const clicks = Number(row.clicks || 0);
      const reach = Number(row.reach || 0);
      const leads = extractLeadCountFromActions(row.actions);
      return {
        label,
        spend,
        impressions,
        clicks,
        reach,
        leads,
        ctr: impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0,
        costPerLead: leads > 0 ? Number((spend / leads).toFixed(2)) : null,
      };
    };

    const sortBest = (a, b) => b.leads - a.leads || b.clicks - a.clicks || b.impressions - a.impressions;

    const regions = rawRegions
      .map((r) => formatDemoRow(r, r.region ? (r.country ? `${r.region}, ${r.country}` : r.region) : 'Unknown'))
      .sort(sortBest)
      .slice(0, 10);

    const ageGender = rawAgeGender
      .map((r) => {
        const g = r.gender ? r.gender.charAt(0).toUpperCase() + r.gender.slice(1) : 'All';
        return {
          ...formatDemoRow(r, `${r.age || 'Unknown'} (${g})`),
          age: r.age || 'Unknown',
          gender: g,
        };
      })
      .sort(sortBest)
      .slice(0, 12);

    const platforms = rawPlatforms
      .map((r) => {
        const rawName = String(r.publisher_platform || 'unknown').replace(/_/g, ' ');
        const label = rawName.charAt(0).toUpperCase() + rawName.slice(1);
        return formatDemoRow(r, label);
      })
      .sort(sortBest);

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
      demographics: { regions, ageGender, platforms },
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
      demographics: { regions: [], ageGender: [], platforms: [] },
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

// Fetch live Facebook & Instagram Comment and DM counts directly from Meta Graph API v27.0
export async function fetchMetaSocialCounts(dateRange) {
  const version = config.metaGraphApiVersion || 'v27.0';
  const pageId = config.metaFacebookPageId;
  const igAccountId = config.metaInstagramAccountId;
  const igUsername = (config.metaInstagramUsername || '').toLowerCase();
  const pageToken = config.metaPageAccessToken;
  const igToken = config.instagramAccessToken || config.metaPageAccessToken;

  const startMs = new Date(dateRange.startIso).getTime();
  const endMs = new Date(dateRange.endIso).getTime();
  const inWindow = (iso) => {
    if (!iso) return false;
    const t = new Date(iso).getTime();
    return !Number.isNaN(t) && t >= startMs && t <= endMs;
  };

  const emptyChannel = (reason) => ({
    status: 'disconnected',
    reason,
    received: 0,
    replied: 0,
    pending: 0,
    conversations: 0,
  });

  const fetchFbComments = async () => {
    if (!pageToken || !pageId) return emptyChannel('META_PAGE_ACCESS_TOKEN not configured');
    try {
      const seenIds = new Set();
      let received = 0;
      let replied = 0;
      let pending = 0;

      const countComment = (c) => {
        const cid = String(c?.id || '').trim();
        if (!cid || seenIds.has(cid)) return;
        seenIds.add(cid);
        if (String(c?.from?.id || '') === pageId) return;
        if (!inWindow(c.created_time)) return;
        received++;
        const replies = Array.isArray(c?.comments?.data) ? c.comments.data : [];
        if (replies.some((r) => String(r?.from?.id || '') === pageId)) replied++;
        else pending++;
      };

      const url =
        `https://graph.facebook.com/${version}/${encodeURIComponent(pageId)}/posts` +
        `?fields=id,created_time,comments.limit(50){id,from,created_time,comments.limit(10){id,from,created_time}}&limit=25`;
      const { ok, status, data } = await fetchJsonWithTimeout(url, {
        headers: { Authorization: `Bearer ${pageToken}` },
      });
      if (!ok) return emptyChannel(data?.error?.message || `FB Comments API HTTP ${status}`);

      for (const post of Array.isArray(data?.data) ? data.data : []) {
        for (const c of Array.isArray(post?.comments?.data) ? post.comments.data : []) {
          countComment(c);
        }
      }

      // Also include comments on active Facebook Ad posts (dark posts)
      const adToken = config.metaSystemUserToken || pageToken;
      const adAccountId = String(config.metaAdAccountId || '').trim();
      if (adToken && adAccountId) {
        const adsUrl = `https://graph.facebook.com/${version}/${encodeURIComponent(adAccountId)}/ads?fields=id,creative{effective_object_story_id}&limit=25`;
        const adsResp = await fetchJsonWithTimeout(adsUrl, { headers: { Authorization: `Bearer ${adToken}` } });
        if (adsResp.ok) {
          const storyIds = Array.from(
            new Set(
              (adsResp.data?.data || [])
                .map((a) => String(a.creative?.effective_object_story_id || '').trim())
                .filter(Boolean)
            )
          );
          await Promise.all(
            storyIds.map(async (sid) => {
              const sUrl =
                `https://graph.facebook.com/${version}/${encodeURIComponent(sid)}/comments` +
                `?fields=id,from,created_time,comments.limit(10){id,from,created_time}&order=reverse_chronological&limit=50`;
              const sResp = await fetchJsonWithTimeout(sUrl, { headers: { Authorization: `Bearer ${pageToken}` } });
              if (sResp.ok) {
                for (const c of Array.isArray(sResp.data?.data) ? sResp.data.data : []) {
                  countComment(c);
                }
              }
            })
          );
        }
      }

      return { status: 'connected', reason: null, received, replied, pending, conversations: 0 };
    } catch (err) {
      return emptyChannel(err.message);
    }
  };

  const fetchFbDms = async () => {
    if (!pageToken || !pageId) return emptyChannel('META_PAGE_ACCESS_TOKEN not configured');
    try {
      const url =
        `https://graph.facebook.com/${version}/${encodeURIComponent(pageId)}/conversations` +
        `?platform=messenger&fields=id,updated_time,unread_count,messages.limit(20){id,from,created_time}&limit=25`;
      const { ok, status, data } = await fetchJsonWithTimeout(url, {
        headers: { Authorization: `Bearer ${pageToken}` },
      });
      if (!ok) return emptyChannel(data?.error?.message || `FB DMs API HTTP ${status}`);

      let received = 0;
      let replied = 0;
      let pending = 0;
      let conversations = 0;
      for (const t of Array.isArray(data?.data) ? data.data : []) {
        const msgs = Array.isArray(t?.messages?.data) ? t.messages.data : [];
        const inRangeMsgs = msgs.filter((m) => inWindow(m.created_time));
        if (inRangeMsgs.length === 0 && !inWindow(t.updated_time)) continue;
        conversations++;
        for (const m of inRangeMsgs) {
          if (String(m?.from?.id || '') === pageId) replied++;
          else received++;
        }
        const latest = msgs[0];
        if (latest && String(latest?.from?.id || '') !== pageId && inWindow(latest.created_time)) {
          pending++;
        }
      }
      return { status: 'connected', reason: null, received, replied, pending, conversations };
    } catch (err) {
      return emptyChannel(err.message);
    }
  };

  const fetchIgComments = async () => {
    if (!igToken || !igAccountId) return emptyChannel('INSTAGRAM_ACCESS_TOKEN not configured');
    try {
      const url =
        `https://graph.facebook.com/${version}/${encodeURIComponent(igAccountId)}/media` +
        `?fields=id,timestamp,comments_count,comments.limit(50){id,username,timestamp,replies.limit(10){id,username,timestamp}}&limit=25`;
      const { ok, status, data } = await fetchJsonWithTimeout(url, {
        headers: { Authorization: `Bearer ${igToken}` },
      });
      if (!ok) return emptyChannel(data?.error?.message || `IG Comments API HTTP ${status}`);

      let received = 0;
      let replied = 0;
      let pending = 0;
      for (const media of Array.isArray(data?.data) ? data.data : []) {
        for (const c of Array.isArray(media?.comments?.data) ? media.comments.data : []) {
          if (igUsername && String(c?.username || '').toLowerCase() === igUsername) continue;
          if (!inWindow(c.timestamp)) continue;
          received++;
          const replies = Array.isArray(c?.replies?.data) ? c.replies.data : [];
          if (replies.some((r) => igUsername && String(r?.username || '').toLowerCase() === igUsername)) replied++;
          else pending++;
        }
      }
      return { status: 'connected', reason: null, received, replied, pending, conversations: 0 };
    } catch (err) {
      return emptyChannel(err.message);
    }
  };

  const fetchIgDms = async () => {
    if (!igToken || (!pageId && !igAccountId)) return emptyChannel('INSTAGRAM_ACCESS_TOKEN not configured');
    const targets = [
      { id: pageId, token: pageToken || igToken },
      { id: igAccountId, token: igToken },
    ].filter((x) => x.id && x.token);

    let lastReason = 'Unable to read Instagram DMs';
    for (const target of targets) {
      try {
        const url =
          `https://graph.facebook.com/${version}/${encodeURIComponent(target.id)}/conversations` +
          `?platform=instagram&fields=id,updated_time,messages.limit(20){id,from,created_time}&limit=25`;
        const { ok, status, data } = await fetchJsonWithTimeout(url, {
          headers: { Authorization: `Bearer ${target.token}` },
        });
        if (!ok) {
          lastReason = data?.error?.message || `IG DMs API HTTP ${status}`;
          continue;
        }

        let received = 0;
        let replied = 0;
        let pending = 0;
        let conversations = 0;
        const isSelf = (fromObj) => {
          const fid = String(fromObj?.id || '');
          const funame = String(fromObj?.username || '').toLowerCase();
          return fid === pageId || fid === igAccountId || (igUsername && funame === igUsername);
        };
        for (const t of Array.isArray(data?.data) ? data.data : []) {
          const msgs = Array.isArray(t?.messages?.data) ? t.messages.data : [];
          const inRangeMsgs = msgs.filter((m) => inWindow(m.created_time));
          if (inRangeMsgs.length === 0 && !inWindow(t.updated_time)) continue;
          conversations++;
          for (const m of inRangeMsgs) {
            if (isSelf(m.from)) replied++;
            else received++;
          }
          const latest = msgs[0];
          if (latest && !isSelf(latest.from) && inWindow(latest.created_time)) {
            pending++;
          }
        }
        return { status: 'connected', reason: null, received, replied, pending, conversations };
      } catch (err) {
        lastReason = err.message;
      }
    }
    return emptyChannel(lastReason);
  };

  const [fbComments, fbDms, igComments, igDms] = await Promise.all([
    fetchFbComments(),
    fetchFbDms(),
    fetchIgComments(),
    fetchIgDms(),
  ]);
  return { fbComments, fbDms, igComments, igDms };
}

async function loadCommandCentreCache(cacheKey) {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('command_centre_cache')
      .select('snapshot_json, synced_at')
      .eq('cache_key', cacheKey)
      .maybeSingle();
    if (!error && data?.snapshot_json) return data;
    // CRITICAL: Only allow 'latest' fallback for the default 30d view — NEVER return 30d cache for 'today', 'yesterday', or '7d'!
    if (cacheKey === 'range_30d') {
      const { data: latest, error: latestErr } = await supabase
        .from('command_centre_cache')
        .select('snapshot_json, synced_at')
        .eq('cache_key', 'latest')
        .maybeSingle();
      if (!latestErr && latest?.snapshot_json) return latest;
    }
    return null;
  } catch {
    return null;
  }
}

async function saveCommandCentreCache(cacheKey, snapshot, isDefaultRange = false) {
  if (!supabase || !snapshot) return;
  try {
    const syncedAt = new Date().toISOString();
    const rows = [{ cache_key: cacheKey, snapshot_json: snapshot, synced_at: syncedAt }];
    if (isDefaultRange && cacheKey !== 'latest') {
      rows.push({ cache_key: 'latest', snapshot_json: snapshot, synced_at: syncedAt });
    }
    await supabase.from('command_centre_cache').upsert(rows, { onConflict: 'cache_key' });
  } catch {
    // Table may not be created yet; never break live dashboard response
  }
}

export async function getCommandCentreData({ range = '30d', from = '', to = '', mode = 'cached' } = {}) {
  const dateRange = resolveDateRange(range, from, to);
  const cacheKey =
    range === 'custom' && dateRange.sinceDate && dateRange.untilDate
      ? `custom_${dateRange.sinceDate}_${dateRange.untilDate}`
      : `range_${range}`;

  // Sleep-by-default: read Supabase cache first so dashboard views avoid unnecessary external API calls
  const cachedRow = await loadCommandCentreCache(cacheKey);
  const cachedSnap = cachedRow?.snapshot_json || null;
  const hasCachedMeta = Boolean(cachedSnap?.ads?.status === 'connected');
  const shouldFetchLiveMeta = mode === 'live' || !hasCachedMeta;

  const [
    leadsRes,
    bookingsRes,
    followUpsRes,
    callLogsRes,
    whatsappRes,
    metaLogsRes,
    aiTasksRes,
    chatMsgsRes,
    agentStateRes,
    execLogsRes,
    liveMetaAds,
    liveMetaSocial,
    composioRes,
    triggerRes,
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
    safeSupabaseSelect('jarvis_agent_state', (q) => q.order('agent_id', { ascending: true })),
    safeSupabaseSelect('agent_execution_logs', (q) => q.order('created_at', { ascending: false }).limit(50)),
    shouldFetchLiveMeta ? fetchMetaAdsData(dateRange) : Promise.resolve({ status: 'cached_skip' }),
    shouldFetchLiveMeta ? fetchMetaSocialCounts(dateRange) : Promise.resolve({}),
    fetchComposioConnectedSlugs(),
    listTriggerRuns(20),
  ]);

  let usedSupabaseCache = !shouldFetchLiveMeta;

  const metaAds =
    shouldFetchLiveMeta && liveMetaAds.status === 'connected'
      ? liveMetaAds
      : cachedSnap?.ads?.status === 'connected'
      ? ((usedSupabaseCache = true),
        {
          ...cachedSnap.ads,
          cached: true,
          lastSyncedAt: cachedRow.synced_at,
          liveError: shouldFetchLiveMeta ? liveMetaAds.reason || null : null,
        })
      : liveMetaAds;

  const fallbackSocialChannel = (ch) => {
    const live = liveMetaSocial[ch];
    if (shouldFetchLiveMeta && live?.status === 'connected') return live;
    const cachedCh = cachedSnap?.communication?.socialBreakdown?.[ch];
    if (cachedCh?.status === 'connected') {
      usedSupabaseCache = true;
      return {
        ...cachedCh,
        cached: true,
        lastSyncedAt: cachedRow.synced_at,
      };
    }
    return live || { status: 'disconnected', reason: 'Not synced yet', received: 0, replied: 0, pending: 0, conversations: 0 };
  };

  const metaSocial = {
    fbComments: fallbackSocialChannel('fbComments'),
    fbDms: fallbackSocialChannel('fbDms'),
    igComments: fallbackSocialChannel('igComments'),
    igDms: fallbackSocialChannel('igDms'),
  };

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

  const todayWaSenders = new Set(
    waToday
      .filter((w) => w.direction === 'Inbound')
      .map((w) => String(w.phone_number || '').replace(/\D/g, '').slice(-10))
      .filter(Boolean)
  ).size;
  const todaySocialLogs = metaLogsToday.filter((m) => m.status !== 'skipped').length;
  const todayWaLeads = leadsToday.filter((l) => l.source === 'WhatsApp').length;
  const todaySocialLeads = leadsToday.filter((l) => l.source === 'Facebook' || l.source === 'Instagram').length;
  const todayOtherLeads = leadsToday.filter((l) => !['WhatsApp', 'Facebook', 'Instagram'].includes(l.source)).length;

  // Use per-channel max instead of summing overlapping leads + raw messages/logs
  const todayEnquiries =
    todayOtherLeads +
    Math.max(todayWaLeads, todayWaSenders) +
    Math.max(todaySocialLeads, todaySocialLogs);

  const todayAiReplies =
    metaLogsToday.filter((m) => m.status === 'sent').length +
    waToday.filter((w) => w.direction === 'Outbound' && w.replied_by_maya).length;

  const todayPendingReplies =
    metaLogsToday.filter((m) => m.status === 'pending').length +
    leadsToday.filter((l) => l.status === 'New').length;

  const todayMissedEnquiries =
    metaLogsToday.filter((m) => m.status === 'failed').length +
    callLogsRes.rows.filter((c) => isToday(c.created_at) && ['Missed', 'Failed'].includes(c.status)).length;

  // 3. Communication Analytics (merged from live Meta Graph API v27.0 + Supabase logs)
  const fbCmtLogs = metaLogsInRange.filter((m) => ['fb_comment', 'fb_ad_comment'].includes(m.channel));
  const igCmtLogs = metaLogsInRange.filter((m) => ['ig_comment', 'ig_ad_comment'].includes(m.channel));
  const fbDmLogs = metaLogsInRange.filter((m) => m.channel === 'fb_dm');
  const igDmLogs = metaLogsInRange.filter((m) => m.channel === 'ig_dm');

  const mergeChannel = (graphObj, logs) => {
    const logRec = logs.filter((m) => m.status !== 'skipped').length;
    const logRep = logs.filter((m) => m.status === 'sent').length;
    const logPen = logs.filter((m) => m.status === 'pending' || m.status === 'failed').length;
    if (graphObj.status === 'connected') {
      const received = Math.max(graphObj.received, logRec);
      const replied = Math.max(graphObj.replied, logRep);
      const pending = graphObj.pending;
      return { ...graphObj, received, replied, pending };
    }
    return {
      ...graphObj,
      received: logRec,
      replied: logRep,
      pending: logPen,
    };
  };

  const socialBreakdown = {
    fbComments: mergeChannel(metaSocial.fbComments, fbCmtLogs),
    fbDms: mergeChannel(metaSocial.fbDms, fbDmLogs),
    igComments: mergeChannel(metaSocial.igComments, igCmtLogs),
    igDms: mergeChannel(metaSocial.igDms, igDmLogs),
  };

  const fbEnquiries = Math.max(
    leads.filter((l) => l.source === 'Facebook').length,
    socialBreakdown.fbComments.received + socialBreakdown.fbDms.received
  );
  const igEnquiries = Math.max(
    leads.filter((l) => l.source === 'Instagram').length,
    socialBreakdown.igComments.received + socialBreakdown.igDms.received
  );
  const waInboundUnique = new Set(
    waInRange
      .filter((w) => w.direction === 'Inbound')
      .map((w) => String(w.phone_number || '').replace(/\D/g, '').slice(-10))
      .filter(Boolean)
  ).size;
  const waEnquiries = Math.max(
    leads.filter((l) => l.source === 'WhatsApp').length,
    waInboundUnique
  );
  const emailEnquiries = leads.filter((l) => (l.source || '').toLowerCase() === 'email').length;

  const commentsReceived = socialBreakdown.fbComments.received + socialBreakdown.igComments.received;
  const commentsReplied = socialBreakdown.fbComments.replied + socialBreakdown.igComments.replied;
  const commentsPending = socialBreakdown.fbComments.pending + socialBreakdown.igComments.pending;

  const dmsReceived =
    socialBreakdown.fbDms.received +
    socialBreakdown.igDms.received +
    waInRange.filter((w) => w.direction === 'Inbound').length;
  const dmsReplied =
    socialBreakdown.fbDms.replied +
    socialBreakdown.igDms.replied +
    waInRange.filter((w) => w.direction === 'Outbound' && w.replied_by_maya).length;
  const dmsPending =
    socialBreakdown.fbDms.pending +
    socialBreakdown.igDms.pending +
    Math.max(
      0,
      waInRange.filter((w) => w.direction === 'Inbound').length -
        waInRange.filter((w) => w.direction === 'Outbound' && w.replied_by_maya).length
    );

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
  // Event-driven agent roster (Sleeping by default — wakes only on events)
  const defaultEventAgents = [
    {
      agent_id: 'social-reply-agent',
      name: 'Social Auto-Reply Agent (FB/IG/WA)',
      status: 'Sleeping',
      detail: 'Wakes on FB/IG/WA webhook • Zero-token fast path',
      last_run_at: null,
    },
    {
      agent_id: 'ads-monitor-agent',
      name: 'Meta Ads Monitor & Auditor',
      status: 'Sleeping',
      detail: 'Wakes every 6h or on client Live Sync',
      last_run_at: cachedRow?.synced_at || null,
    },
    {
      agent_id: 'followup-calling-agent',
      name: 'Follow-up & AI Calling Agent',
      status: 'Sleeping',
      detail: 'Wakes on scheduled follow-up or call trigger',
      last_run_at: null,
    },
    {
      agent_id: 'creator-critic-agent',
      name: 'Creator & Critic Campaign Agent',
      status: aiTasksRes.rows.some((t) => t.status === 'Pending Approval') ? 'Awaiting Approval' : 'Sleeping',
      detail: 'Dynamic Skill Loader • Client approval required',
      last_run_at: null,
    },
    {
      agent_id: 'daily-report-agent',
      name: 'Daily 6 AM Report Agent',
      status: 'Sleeping',
      detail: 'Scheduled 6:00 AM America/Toronto',
      last_run_at: null,
    },
  ];

  const stateById = new Map((agentStateRes.rows || []).map((r) => [r.agent_id, r]));
  const activeAgentsList = defaultEventAgents.map((def) => {
    const dbState = stateById.get(def.agent_id);
    return {
      agentId: def.agent_id,
      name: dbState?.agent_name || def.name,
      status: dbState?.status || def.status,
      detail: dbState?.last_summary || def.detail,
      lastSkillId: dbState?.last_skill_id || null,
      lastRunAt: dbState?.last_run_at || def.last_run_at,
    };
  });

  const execLogs = execLogsRes.rows || [];
  const fastPathReplies = execLogs.filter((l) => l.used_fast_path).length;
  const tokensSavedEstimate = execLogs.reduce((s, l) => s + Number(l.tokens_saved_estimate || 0), 0);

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
    triggerDev: triggerRes.status,
  };

  const triggerDev = {
    projectRef: config.triggerProjectRef || 'proj_znaedkisasrilkjdoktw',
    workflowsEnabled: config.triggerWorkflowsEnabled,
    status: triggerRes.status,
    reason: triggerRes.reason || null,
    summary: {
      running: triggerRes.counts?.running || 0,
      completed: triggerRes.counts?.completed || 0,
      scheduled: triggerRes.counts?.scheduled || 0,
      failed: triggerRes.counts?.failed || 0,
      awaitingApproval: pendingClientApprovals,
    },
    runs: triggerRes.runs || [],
  };

  const payload = {
    generatedAt: new Date().toISOString(),
    cacheMeta: {
      mode,
      fromSupabaseCache: usedSupabaseCache,
      lastSyncedAt: usedSupabaseCache ? cachedRow?.synced_at || null : new Date().toISOString(),
      adsRefreshCadence: 'Every 6 hours or on-demand',
    },
    triggerDev,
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
      socialBreakdown,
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
      activeAgentsCount: activeAgentsList.length,
      sleepingAgentsCount: activeAgentsList.filter((a) => a.status === 'Sleeping').length,
      processingAgentsCount: activeAgentsList.filter((a) => a.status === 'Processing').length,
      agents: activeAgentsList,
      completedTasks,
      failedTasks,
      creatorReviews,
      criticReviews,
      pendingClientApprovals,
      totalAiApiCalls,
      estimatedExpensesUsd,
      fastPathReplies,
      tokensSavedEstimate,
      recentTasks: aiTasksRes.rows.slice(0, 6),
      recentExecLogs: execLogs.slice(0, 8),
    },
  };

  // Persist real live snapshot to Supabase whenever Meta Ads or any Social channel succeeded
  const hasFreshLiveData =
    shouldFetchLiveMeta &&
    (liveMetaAds.status === 'connected' ||
      liveMetaSocial.fbComments?.status === 'connected' ||
      liveMetaSocial.fbDms?.status === 'connected' ||
      liveMetaSocial.igComments?.status === 'connected' ||
      liveMetaSocial.igDms?.status === 'connected');

  if (hasFreshLiveData) {
    await saveCommandCentreCache(cacheKey, payload, range === '30d');
  }

  return payload;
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
