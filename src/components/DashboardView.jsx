import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import {
  Users,
  MessageSquare,
  Megaphone,
  DollarSign,
  PhoneCall,
  CalendarClock,
  Bot,
  Sparkles,
  RefreshCw,
  Download,
  FileSpreadsheet,
  Play,
  Pause,
  AlertTriangle,
  CheckCircle2,
  Clock,
  XCircle,
  ArrowUpRight,
  Radio,
  Globe,
  Workflow,
} from 'lucide-react';
import { api } from '../api';
import { GoogleWorkspaceSection } from './GoogleWorkspaceSection';
import { SkillLibrarySection } from './SkillLibrarySection';

// Strict Semantic Color System
const COLORS = {
  green: '#22c55e',
  orange: '#f97316',
  red: '#ef4444',
  blue: '#3b82f6',
  purple: '#a855f7',
  teal: '#14b8a6',
};

const CHANNEL_COLORS = [COLORS.blue, COLORS.purple, COLORS.green, COLORS.orange, COLORS.teal, '#64748b'];

function AnimatedCounter({ value, prefix = '', suffix = '', decimals = 0 }) {
  const numeric = Number(value);
  const isValid = value !== null && value !== undefined && !Number.isNaN(numeric);
  const [display, setDisplay] = useState(isValid ? numeric : 0);
  const prevRef = useRef(isValid ? numeric : 0);

  useEffect(() => {
    if (!isValid) return;
    const from = prevRef.current;
    const to = numeric;
    prevRef.current = to;
    if (from === to) {
      setDisplay(to);
      return;
    }
    const duration = 550;
    const start = performance.now();
    let rafId;
    const tick = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(from + (to - from) * eased);
      if (progress < 1) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [numeric, isValid]);

  if (!isValid) return <span>—</span>;

  const formatted = display.toLocaleString('en-CA', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return (
    <span className="tabular-nums">
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

function StatusPill({ status, label }) {
  const s = String(status || '').toLowerCase();
  const styles =
    s === 'connected' || s === 'active' || s === 'completed' || s === 'sent'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : s === 'pending' || s === 'paused' || s === 'scheduled' || s === 'awaiting approval'
      ? 'bg-orange-500/15 text-orange-300 border-orange-500/30'
      : s === 'failed' || s === 'missed' || s === 'disconnected'
      ? 'bg-red-500/15 text-red-300 border-red-500/30'
      : s === 'sleeping' || s === 'idle'
      ? 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30'
      : 'bg-blue-500/15 text-blue-300 border-blue-500/30';

  const dot =
    s === 'connected' || s === 'active' || s === 'completed' || s === 'sent'
      ? 'bg-emerald-400'
      : s === 'pending' || s === 'paused' || s === 'scheduled' || s === 'awaiting approval'
      ? 'bg-orange-400'
      : s === 'failed' || s === 'missed' || s === 'disconnected'
      ? 'bg-red-400'
      : s === 'sleeping' || s === 'idle'
      ? 'bg-zinc-400'
      : 'bg-blue-400';

  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${styles}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      {label || status}
    </span>
  );
}

const DarkTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl bg-[#070d0a]/95 border border-white/15 px-3.5 py-2.5 shadow-2xl backdrop-blur-xl text-xs">
      {label && <div className="text-zinc-400 font-medium mb-1">{label}</div>}
      {payload.map((entry, idx) => (
        <div key={idx} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-zinc-300">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
            {entry.name}
          </span>
          <span className="font-semibold text-white tabular-nums">
            {String(entry.name || '').toLowerCase().includes('spend')
              ? `$${Number(entry.value || 0).toFixed(2)}`
              : entry.value}
          </span>
        </div>
      ))}
    </div>
  );
};

function formatDuration(sec) {
  const s = Number(sec || 0);
  if (s <= 0) return '0s';
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
}

function formatLatency(ms) {
  if (ms === null || ms === undefined) return '—';
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

const RANGE_OPTIONS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: 'custom', label: 'Custom' },
];

export function DashboardView({ onAskAI, onNavigate }) {
  const [range, setRange] = useState('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  // Sleep-by-default: no continuous polling; reads cached Supabase data until client clicks Live Sync
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [cc, setCc] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyCampaign, setBusyCampaign] = useState('');
  const [syncNotice, setSyncNotice] = useState(null);
  const [syncingSheets, setSyncingSheets] = useState(false);
  const [runningTriggerTest, setRunningTriggerTest] = useState(false);
  const [replyingSocial, setReplyingSocial] = useState(false);
  const [syncingLeads, setSyncingLeads] = useState(false);
  const [whatsappLinks, setWhatsappLinks] = useState([]);

  const loadData = useCallback(
    async (silent = false, forceLive = false) => {
      if (range === 'custom' && (!customFrom || !customTo)) return;
      if (!silent) setRefreshing(true);
      setError('');
      const storageKey = `jarvis_cc_cache_${range}_${customFrom}_${customTo}`;
      try {
        const params = { range, mode: forceLive ? 'live' : 'cached' };
        if (range === 'custom') {
          params.from = customFrom;
          params.to = customTo;
        }
        const res = await api.getCommandCentre(params);
        setCc(res);
        try {
          localStorage.setItem(storageKey, JSON.stringify(res));
        } catch {
          // ignore storage quota errors
        }
      } catch (err) {
        try {
          const cached = localStorage.getItem(storageKey);
          if (cached) {
            setCc(JSON.parse(cached));
            setError(`Live refresh failed (${err.message}) — showing last saved data.`);
          } else {
            setError(err.message || 'Failed to load real-time command centre');
          }
        } catch {
          setError(err.message || 'Failed to load real-time command centre');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [range, customFrom, customTo]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  // Automatic 30s refresh when enabled
  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => loadData(true), 30000);
    return () => clearInterval(id);
  }, [autoRefresh, loadData]);

  const handleToggleCampaign = async (campaign) => {
    const nextStatus = campaign.effectiveStatus === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    setBusyCampaign(campaign.id);
    try {
      await api.updateCampaignStatus(campaign.id, nextStatus);
      await loadData(false);
    } catch (err) {
      setSyncNotice({ type: 'error', text: err.message });
    } finally {
      setBusyCampaign('');
    }
  };

  const handleExport = () => {
    const params = { range, format: 'csv' };
    if (range === 'custom' && customFrom && customTo) {
      params.from = customFrom;
      params.to = customTo;
    }
    window.open(api.getCommandCentreExportUrl(params), '_blank');
  };

  const handleSyncSheets = async () => {
    setSyncingSheets(true);
    setSyncNotice(null);
    try {
      const body = { range };
      if (range === 'custom') {
        body.from = customFrom;
        body.to = customTo;
      }
      const res = await api.syncCommandCentreSheets(body);
      setSyncNotice({
        type: res.synced ? 'success' : 'pending',
        text: res.message,
      });
    } catch (err) {
      setSyncNotice({ type: 'error', text: err.message });
    } finally {
      setSyncingSheets(false);
    }
  };

  if (loading && !cc) {
    return (
      <div className="glass-panel rounded-[26px] p-12 flex items-center justify-center text-sm text-zinc-400 min-h-[540px]">
        <RefreshCw className="w-4 h-4 mr-2 animate-spin text-purple-400" />
        Loading real-time JARVIS Command Centre...
      </div>
    );
  }

  const handleRunTriggerTest = async () => {
    setRunningTriggerTest(true);
    setSyncNotice(null);
    try {
      const res = await api.runTriggerDevTest('Dashboard verification ping');
      setSyncNotice({
        type: res.triggered ? 'success' : 'error',
        text: res.triggered
          ? `Trigger.dev dev-test-task dispatched (Run ID: ${res.runId}). Refreshing runs...`
          : res.error || 'Failed to dispatch Trigger.dev test task.',
      });
      setTimeout(() => loadData(true), 1500);
    } catch (err) {
      setSyncNotice({ type: 'error', text: err.message });
    } finally {
      setRunningTriggerTest(false);
    }
  };

  const handleReplyAllPendingSocial = async () => {
    setReplyingSocial(true);
    setSyncNotice(null);
    try {
      const res = await api.replyAllPendingSocial({ maxReplies: 20 });
      const old24hNote =
        res.skippedOutside24h > 0
          ? ` (${res.skippedOutside24h} old DM(s) >24h skipped due to Meta 24h policy — reply manually in Meta Business Suite.)`
          : '';
      setSyncNotice({
        type: res.failed > 0 && res.sent === 0 ? 'error' : res.pendingFound === 0 && res.skippedOutside24h > 0 ? 'pending' : 'success',
        text:
          res.pendingFound === 0
            ? res.skippedOutside24h > 0
              ? `No replyable messages within Meta's 24h window.${old24hNote}`
              : 'All caught up! No pending FB/IG comments or DMs need a reply.'
            : `Replied to ${res.sent}/${res.pendingFound} pending FB/IG messages (${res.fastPathCount || 0} zero-token fast path, ${res.failed || 0} failed).${old24hNote}`,
      });
      setTimeout(() => loadData(true, true), 1200);
    } catch (err) {
      setSyncNotice({ type: 'error', text: err.message });
    } finally {
      setReplyingSocial(false);
    }
  };

  const handleSyncSocialLeads = async () => {
    setSyncingLeads(true);
    setSyncNotice(null);
    setWhatsappLinks([]);
    try {
      const res = await api.syncSocialLeads({ maxThreads: 35, sendWhatsApp: true });
      const links = Array.isArray(res.whatsappReadyLinks) ? res.whatsappReadyLinks : [];
      setWhatsappLinks(links);
      const waPart = res.whatsappConfigured
        ? `${res.whatsappSent || 0} WhatsApp Hello sent`
        : `${links.length} 1-click WhatsApp Hello link(s) ready below`;
      setSyncNotice({
        type: 'success',
        text: `CRM Sync complete: scanned ${res.scanned || 0} FB/IG enquiries → ${res.leadsCreated || 0} new leads, ${res.leadsUpdated || 0} updated, ${res.followUpsCreated || 0} follow-ups added, ${res.phonesFound || 0} phone numbers found (${waPart}).`,
      });
      setTimeout(() => loadData(true, true), 1200);
    } catch (err) {
      setSyncNotice({ type: 'error', text: err.message });
    } finally {
      setSyncingLeads(false);
    }
  };

  const overview = cc?.overview || {};
  const ads = cc?.ads || {
    status: 'disconnected',
    summary: {},
    campaigns: [],
    dailySpend: [],
    recommendations: [],
    demographics: { regions: [], ageGender: [], platforms: [] },
  };
  const comm = cc?.communication || { enquiries: {}, comments: {}, dms: {}, channelDistribution: [] };
  const fc = cc?.followUpCalling || { followUps: {}, calling: {}, interestedCustomers: [], attentionCustomers: [] };
  const ai = cc?.aiActivity || { agents: [], recentTasks: [] };
  const triggerDev = cc?.triggerDev || {
    projectRef: 'proj_znaedkisasrilkjdoktw',
    status: 'disconnected',
    summary: { running: 0, completed: 0, scheduled: 0, failed: 0, awaitingApproval: 0 },
    runs: [],
  };
  const integrations = cc?.integrations || {};

  return (
    <div className="space-y-5">
      {/* Command Bar: Title, Date Filters, Auto-Refresh, Export & Google Sheets Sync */}
      <div className="glass-panel rounded-[24px] p-5 sm:p-6 relative overflow-hidden">
        <div className="pointer-events-none absolute -top-24 right-1/4 w-80 h-80 rounded-full bg-purple-500/10 blur-[90px]" />
        <div className="relative z-10 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-purple-400">
                <Sparkles className="w-3.5 h-3.5" />
                Guruji Travel JARVIS • Real-Time Business Command Centre
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1 tracking-tight">
                Live Operations & Revenue
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setAutoRefresh((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium border transition cursor-pointer ${
                  autoRefresh
                    ? 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                    : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                }`}
                title="Sleep-by-default reads Supabase cache with 0 unnecessary API/AI calls"
              >
                <Radio className={`w-3.5 h-3.5 ${autoRefresh ? 'animate-pulse' : ''}`} />
                {autoRefresh ? 'Polling 30s' : 'Sleep Mode (Cached)'}
              </button>

              <button
                onClick={() => loadData(false, true)}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium bg-white/5 hover:bg-white/10 text-zinc-200 border border-white/10 transition cursor-pointer"
                title="Fetch fresh live Meta Ads & Social data and update Supabase cache"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Live Sync
              </button>

              <button
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-500/30 transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Excel / CSV
              </button>

              <button
                onClick={handleSyncSheets}
                disabled={syncingSheets}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                {syncingSheets ? 'Syncing...' : 'Sync Sheets'}
              </button>

              <button
                onClick={() =>
                  onAskAI(
                    'Analyze our live Guruji Travel Command Centre metrics: leads, bookings, ad performance, pending follow-ups, and recommend top 3 actions today.'
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-purple-500 to-blue-500 text-white font-semibold text-xs shadow-lg hover:brightness-110 transition cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Ask JARVIS
              </button>
            </div>
          </div>

          {/* Date Filter Bar + Integration Health Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
            <div className="flex flex-wrap items-center gap-1.5">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => setRange(opt.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                    range === opt.id
                      ? 'bg-blue-500 text-white shadow-[0_0_16px_rgba(59,130,246,0.35)]'
                      : 'bg-white/[0.04] text-zinc-400 hover:text-white border border-white/[0.07]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}

              {range === 'custom' && (
                <div className="flex items-center gap-1.5 ml-1">
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="bg-black/40 border border-white/15 rounded-lg px-2.5 py-1 text-xs text-zinc-200"
                  />
                  <span className="text-zinc-500 text-xs">to</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="bg-black/40 border border-white/15 rounded-lg px-2.5 py-1 text-xs text-zinc-200"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <StatusPill status={integrations.supabase} label="Supabase" />
              <StatusPill status={integrations.metaAds} label="Meta Ads" />
              <StatusPill status={integrations.metaSocialWebhook} label="FB/IG Auto-Reply" />
              <StatusPill status={integrations.whatsapp} label="WhatsApp" />
              <StatusPill status={integrations.email} label="Email" />
              <StatusPill status={integrations.aiCalling} label="AI Calling" />
              <StatusPill status={integrations.googleSheets} label="Sheets" />
              <StatusPill status={integrations.triggerDev} label="Trigger.dev" />
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          {syncNotice && (
            <div
              className={`rounded-xl px-3.5 py-2 text-xs border space-y-2 ${
                syncNotice.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : syncNotice.type === 'pending'
                  ? 'bg-orange-500/10 border-orange-500/30 text-orange-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span>{syncNotice.text}</span>
                <button
                  onClick={() => {
                    setSyncNotice(null);
                    setWhatsappLinks([]);
                  }}
                  className="text-[11px] underline ml-3 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
              {whatsappLinks.length > 0 && (
                <div className="pt-2 border-t border-white/10 flex flex-wrap gap-2">
                  {whatsappLinks.map((item) => (
                    <a
                      key={item.phone}
                      href={item.waUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-[11px] font-medium transition"
                    >
                      WhatsApp Hello → {item.clientName} ({item.phone})
                      <ArrowUpRight className="w-3 h-3" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* SECTION 1: BUSINESS OVERVIEW — KPI CARDS */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-zinc-300">
            1. Business Overview
          </h2>
          <span className="text-[11px] text-zinc-500">
            Window: {cc?.dateRange?.label || 'Last 30 Days'} • Updated{' '}
            {cc?.generatedAt ? new Date(cc.generatedAt).toLocaleTimeString() : '—'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* Leads KPI Card */}
          <div className="glass-card rounded-[22px] p-5 border border-emerald-500/20">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">Leads Pipeline</span>
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="font-display text-3xl font-bold text-white mt-2">
              <AnimatedCounter value={overview.totalLeads} />
            </div>
            <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-white/[0.06] text-xs">
              <div>
                <div className="text-[10px] text-zinc-500 uppercase">New</div>
                <div className="font-semibold text-blue-400 tabular-nums">{overview.newLeads ?? 0}</div>
              </div>
              <div>
                <div className="text-[10px] text-zinc-500 uppercase">Hot</div>
                <div className="font-semibold text-orange-400 tabular-nums">{overview.hotLeads ?? 0}</div>
              </div>
              <div>
                <div className="text-[10px] text-zinc-500 uppercase">Converted</div>
                <div className="font-semibold text-emerald-400 tabular-nums">{overview.convertedLeads ?? 0}</div>
              </div>
            </div>
          </div>

          {/* Today's Enquiries & AI Replies KPI Card */}
          <div className="glass-card rounded-[22px] p-5 border border-purple-500/20">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">Today&apos;s Enquiries & AI</span>
              <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400">
                <MessageSquare className="w-4 h-4" />
              </div>
            </div>
            <div className="font-display text-3xl font-bold text-white mt-2">
              <AnimatedCounter value={overview.todayEnquiries} />
            </div>
            <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-white/[0.06] text-xs">
              <div>
                <div className="text-[10px] text-zinc-500 uppercase">AI Replied</div>
                <div className="font-semibold text-emerald-400 tabular-nums">{overview.todayAiReplies ?? 0}</div>
              </div>
              <div>
                <div className="text-[10px] text-zinc-500 uppercase">Pending</div>
                <div className="font-semibold text-orange-400 tabular-nums">{overview.todayPendingReplies ?? 0}</div>
              </div>
              <div>
                <div className="text-[10px] text-zinc-500 uppercase">Missed</div>
                <div className="font-semibold text-red-400 tabular-nums">{overview.todayMissedEnquiries ?? 0}</div>
              </div>
            </div>
          </div>

          {/* Ad Budget & Spend KPI Card */}
          <div className="glass-card rounded-[22px] p-5 border border-blue-500/20">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">Meta Ad Spend</span>
              {ads.status === 'connected' ? (
                <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
                  <Megaphone className="w-4 h-4" />
                </div>
              ) : (
                <StatusPill status={ads.status} label="Disconnected" />
              )}
            </div>
            <div className="font-display text-3xl font-bold text-white mt-2">
              {ads.status === 'connected' ? (
                <AnimatedCounter value={overview.adAmountSpent} prefix="$" decimals={2} />
              ) : (
                <span className="text-lg text-zinc-500 font-medium">Not Connected</span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-white/[0.06] text-xs">
              <div>
                <div className="text-[10px] text-zinc-500 uppercase">Total Budget</div>
                <div className="font-semibold text-blue-400 tabular-nums">
                  {ads.status === 'connected' ? `$${Number(overview.totalAdBudget || 0).toFixed(2)}` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-zinc-500 uppercase">Remaining</div>
                <div className="font-semibold text-emerald-400 tabular-nums">
                  {ads.status === 'connected' ? `$${Number(overview.remainingAdBudget || 0).toFixed(2)}` : '—'}
                </div>
              </div>
            </div>
          </div>

          {/* Bookings & Revenue KPI Card */}
          <div className="glass-card rounded-[22px] p-5 border border-emerald-500/20">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">Revenue ({cc?.currency || 'CAD'})</span>
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <DollarSign className="w-4 h-4" />
              </div>
            </div>
            <div className="font-display text-3xl font-bold text-white mt-2">
              <AnimatedCounter value={overview.totalRevenue} prefix="$" />
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-white/[0.06] text-xs">
              <div>
                <div className="text-[10px] text-zinc-500 uppercase">Bookings</div>
                <div className="font-semibold text-white tabular-nums">{overview.totalBookings ?? 0}</div>
              </div>
              <div>
                <div className="text-[10px] text-zinc-500 uppercase">Conversion</div>
                <div className="font-semibold text-emerald-400 tabular-nums">{overview.conversionRate ?? 0}%</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: FACEBOOK & INSTAGRAM ADS */}
      <section className="glass-panel rounded-[24px] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-blue-400" />
              2. Facebook & Instagram Ads
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Live Meta Marketing API v27.0 • Ad Account <span className="text-zinc-300">act_9568449809871484</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill status="active" label={`Active: ${ads.summary?.activeCount ?? 0}`} />
            <StatusPill status="paused" label={`Paused: ${ads.summary?.pausedCount ?? 0}`} />
            <StatusPill status="completed" label={`Completed: ${ads.summary?.completedCount ?? 0}`} />
          </div>
        </div>

        {ads.status !== 'connected' ? (
          <div className="rounded-2xl bg-red-500/5 border border-red-500/20 p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-medium text-white">Meta Ads API Disconnected</div>
                <div className="text-xs text-zinc-400 mt-0.5">
                  {ads.reason || 'Grant ads_read & ads_management permissions to META_SYSTEM_USER_TOKEN in Meta Business Settings.'}
                </div>
              </div>
            </div>
            <StatusPill status="disconnected" label="No Fake Data Shown" />
          </div>
        ) : (
          <>
            {/* Ad Metrics Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
              {[
                { label: 'Budget', val: `$${Number(ads.summary.totalBudget || 0).toFixed(2)}`, cls: 'text-blue-400' },
                { label: 'Spent', val: `$${Number(ads.summary.amountSpent || 0).toFixed(2)}`, cls: 'text-white' },
                { label: 'Reach', val: Number(ads.summary.reach || 0).toLocaleString(), cls: 'text-white' },
                { label: 'Impressions', val: Number(ads.summary.impressions || 0).toLocaleString(), cls: 'text-white' },
                { label: 'Clicks', val: Number(ads.summary.clicks || 0).toLocaleString(), cls: 'text-blue-300' },
                { label: 'CPC', val: `$${Number(ads.summary.cpc || 0).toFixed(2)}`, cls: 'text-orange-300' },
                { label: 'CTR', val: `${Number(ads.summary.ctr || 0).toFixed(2)}%`, cls: 'text-emerald-300' },
                {
                  label: 'Cost / Lead',
                  val: ads.summary.costPerLead != null ? `$${Number(ads.summary.costPerLead).toFixed(2)}` : '—',
                  cls: 'text-purple-300',
                },
              ].map((m) => (
                <div key={m.label} className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3">
                  <div className="text-[10px] uppercase text-zinc-500">{m.label}</div>
                  <div className={`text-sm font-bold mt-1 tabular-nums ${m.cls}`}>{m.val}</div>
                </div>
              ))}
            </div>

            {/* Daily Spend Line Chart + Campaign Performance Bar Chart */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] p-4">
                <div className="text-xs font-semibold text-zinc-300 mb-3">Daily Ad Spending</div>
                {ads.dailySpend.length === 0 ? (
                  <div className="h-[200px] flex items-center justify-center text-xs text-zinc-500">
                    No daily spend recorded in this date range.
                  </div>
                ) : (
                  <div className="h-[200px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={ads.dailySpend}>
                        <CartesianGrid stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="date" stroke="#71717a" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis stroke="#71717a" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `$${v}`} />
                        <Tooltip content={<DarkTooltip />} />
                        <Line type="monotone" dataKey="spend" name="Spend" stroke={COLORS.blue} strokeWidth={2.5} dot={{ r: 3 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] p-4">
                <div className="text-xs font-semibold text-zinc-300 mb-3">Campaign Performance (Spend vs Clicks)</div>
                {ads.campaigns.length === 0 ? (
                  <div className="h-[200px] flex items-center justify-center text-xs text-zinc-500">
                    No campaigns found in this Ad Account.
                  </div>
                ) : (
                  <div className="h-[200px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={ads.campaigns.slice(0, 6)}>
                        <CartesianGrid stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" vertical={false} />
                        <XAxis
                          dataKey="name"
                          stroke="#71717a"
                          fontSize={10}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(v) => (String(v).length > 14 ? `${String(v).slice(0, 14)}…` : v)}
                        />
                        <YAxis stroke="#71717a" fontSize={11} tickLine={false} axisLine={false} />
                        <Tooltip content={<DarkTooltip />} />
                        <Bar dataKey="spend" name="Spend" fill={COLORS.blue} radius={[6, 6, 0, 0]} />
                        <Bar dataKey="clicks" name="Clicks" fill={COLORS.purple} radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            {/* Campaigns Management Table */}
            {ads.campaigns.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.07] text-zinc-400">
                      <th className="pb-2.5 font-medium">Campaign</th>
                      <th className="pb-2.5 font-medium">Status</th>
                      <th className="pb-2.5 font-medium text-right">Budget</th>
                      <th className="pb-2.5 font-medium text-right">Spent</th>
                      <th className="pb-2.5 font-medium text-right">Clicks</th>
                      <th className="pb-2.5 font-medium text-right">CTR</th>
                      <th className="pb-2.5 font-medium text-right">Leads</th>
                      <th className="pb-2.5 font-medium text-right">Control</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {ads.campaigns.map((c) => (
                      <tr key={c.id} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-white">{c.name}</div>
                          <div className="text-[10px] text-zinc-500">{c.objective}</div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <StatusPill status={c.effectiveStatus} />
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-zinc-300">
                          {c.budget != null ? `$${Number(c.budget).toFixed(2)}` : '—'}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-white font-semibold">
                          ${Number(c.spend || 0).toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-zinc-300">{c.clicks}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-emerald-300">{c.ctr}%</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-purple-300">{c.leads}</td>
                        <td className="py-2.5 text-right">
                          {['ACTIVE', 'PAUSED'].includes(c.effectiveStatus) ? (
                            <button
                              disabled={busyCampaign === c.id}
                              onClick={() => handleToggleCampaign(c)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition cursor-pointer ${
                                c.effectiveStatus === 'ACTIVE'
                                  ? 'bg-orange-500/15 text-orange-300 border-orange-500/30 hover:bg-orange-500/25'
                                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                              }`}
                            >
                              {c.effectiveStatus === 'ACTIVE' ? (
                                <>
                                  <Pause className="w-3 h-3" /> Pause
                                </>
                              ) : (
                                <>
                                  <Play className="w-3 h-3" /> Resume
                                </>
                              )}
                            </button>
                          ) : (
                            <span className="text-zinc-500">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Audience Demographics — Top Performing Regions, Age/Gender & Platform Split */}
            <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-emerald-400" /> Audience Demographics (Where Best Results Come From)
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    Live Meta Ads breakdowns by Region, Age/Gender & Platform — ranked by Leads & Clicks
                  </div>
                </div>
                <button
                  onClick={() =>
                    onAskAI(
                      'Maya, hamare top performing Meta Ads region ke liye ek naya AI Ad Campaign draft banao. Main poster attach karunga.'
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] text-emerald-300 hover:text-emerald-200 underline cursor-pointer"
                >
                  Create AI Campaign in MAYA Chat <ArrowUpRight className="w-3 h-3" />
                </button>
              </div>

              {(!ads.demographics?.regions?.length && !ads.demographics?.ageGender?.length && !ads.demographics?.platforms?.length) ? (
                <div className="text-xs text-zinc-500 py-5 text-center">
                  No demographic breakdown data returned by Meta Ads for this date range yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                  <div className="rounded-xl bg-black/30 border border-white/[0.05] p-3.5">
                    <div className="text-[11px] font-semibold text-emerald-300 uppercase tracking-wider mb-2.5">
                      Top Performing Regions
                    </div>
                    <div className="space-y-2">
                      {(ads.demographics?.regions || []).slice(0, 6).map((r) => (
                        <div key={r.label} className="flex items-center justify-between text-xs border-b border-white/[0.04] pb-1.5 last:border-0">
                          <div className="min-w-0 pr-2">
                            <div className="text-zinc-100 font-medium truncate">{r.label}</div>
                            <div className="text-[10px] text-zinc-500">
                              {r.clicks} clicks • {r.ctr}% CTR • ${Number(r.spend || 0).toFixed(2)}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-emerald-400 font-bold tabular-nums">{r.leads} leads</div>
                            <div className="text-[10px] text-zinc-400 tabular-nums">
                              {r.costPerLead != null ? `$${Number(r.costPerLead).toFixed(2)}/lead` : '—'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-black/30 border border-white/[0.05] p-3.5">
                    <div className="text-[11px] font-semibold text-blue-300 uppercase tracking-wider mb-2.5">
                      Age & Gender Performance
                    </div>
                    <div className="h-[185px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={(ads.demographics?.ageGender || []).slice(0, 6)} layout="vertical">
                          <CartesianGrid stroke="rgba(255,255,255,0.04)" horizontal={false} />
                          <XAxis type="number" stroke="#71717a" fontSize={10} tickLine={false} axisLine={false} />
                          <YAxis type="category" dataKey="label" stroke="#a1a1aa" fontSize={10} width={82} tickLine={false} axisLine={false} />
                          <Tooltip content={<DarkTooltip />} />
                          <Bar dataKey="clicks" name="Clicks" fill={COLORS.blue} radius={[0, 4, 4, 0]} />
                          <Bar dataKey="leads" name="Leads" fill={COLORS.green} radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="rounded-xl bg-black/30 border border-white/[0.05] p-3.5">
                    <div className="text-[11px] font-semibold text-purple-300 uppercase tracking-wider mb-2.5">
                      Platform Breakdown (FB vs IG)
                    </div>
                    <div className="space-y-2.5">
                      {(ads.demographics?.platforms || []).map((p) => (
                        <div key={p.label} className="rounded-lg bg-white/[0.025] border border-white/[0.05] p-2.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-white">{p.label}</span>
                            <span className="text-emerald-400 font-bold tabular-nums">{p.leads} leads</span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-zinc-400 mt-1">
                            <span>{p.clicks} clicks • {p.ctr}% CTR</span>
                            <span className="tabular-nums text-zinc-200">${Number(p.spend || 0).toFixed(2)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* AI Ad Recommendations */}
            <div className="rounded-2xl bg-purple-500/[0.06] border border-purple-500/20 p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-purple-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> AI Campaign Recommendations
                </span>
                <button
                  onClick={() => onAskAI('Review our Meta Ads performance and suggest budget and creative optimizations.')}
                  className="text-[11px] text-purple-300 hover:text-white underline cursor-pointer"
                >
                  Deep-dive with JARVIS
                </button>
              </div>
              {ads.recommendations.length === 0 ? (
                <p className="text-xs text-zinc-400">
                  No active optimization alerts for this date range. Recommendations appear automatically once campaigns accumulate spend and impressions.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {ads.recommendations.map((rec, i) => (
                    <li key={i} className="text-zinc-200 flex items-start gap-2">
                      <span
                        className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                          rec.severity === 'red'
                            ? 'bg-red-400'
                            : rec.severity === 'green'
                            ? 'bg-emerald-400'
                            : 'bg-orange-400'
                        }`}
                      />
                      <span>
                        <strong className="text-white">{rec.campaign}:</strong> {rec.text}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </section>

      {/* SECTION 3: COMMUNICATION ANALYTICS */}
      <section className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="glass-panel rounded-[24px] p-5 sm:p-6 xl:col-span-2 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-purple-400" />
                3. Communication Analytics
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Real enquiries, comments, DMs, AI response rate & speed
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleSyncSocialLeads}
                disabled={syncingLeads}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 text-emerald-200 text-xs font-medium transition cursor-pointer disabled:opacity-50"
                title="Capture all FB/IG DMs, Ad comments & phone numbers into CRM Leads, create Follow-ups & send/prepare WhatsApp Hello"
              >
                <Users className={`w-3.5 h-3.5 ${syncingLeads ? 'animate-spin' : ''}`} />
                {syncingLeads ? 'Syncing Leads...' : 'Sync Leads & Follow-ups (FB/IG)'}
              </button>
              <button
                onClick={handleReplyAllPendingSocial}
                disabled={replyingSocial}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/35 text-purple-200 text-xs font-medium transition cursor-pointer disabled:opacity-50"
                title="Send 1-line AI/fast-path replies to all unreplied Facebook & Instagram comments and DMs"
              >
                <Sparkles className={`w-3.5 h-3.5 ${replyingSocial ? 'animate-spin' : ''}`} />
                {replyingSocial ? 'Replying Pending...' : 'Reply All Pending (FB/IG)'}
              </button>
              {integrations.metaReplyLogsTable !== 'connected' && (
                <StatusPill status="pending" label="Run SQL for meta_reply_logs" />
              )}
            </div>
          </div>

          {/* 4 Channel Enquiry Boxes */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { name: 'Facebook', count: comm.enquiries.facebook ?? 0, status: integrations.metaSocialWebhook },
              { name: 'Instagram', count: comm.enquiries.instagram ?? 0, status: integrations.metaSocialWebhook },
              { name: 'WhatsApp', count: comm.enquiries.whatsapp ?? 0, status: integrations.whatsapp },
              { name: 'Email', count: comm.enquiries.email ?? 0, status: integrations.email },
            ].map((ch) => (
              <div key={ch.name} className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-400">{ch.name}</span>
                  <span
                    className={`w-2 h-2 rounded-full ${
                      ch.status === 'connected'
                        ? 'bg-emerald-400'
                        : ch.status === 'pending'
                        ? 'bg-orange-400'
                        : 'bg-red-400'
                    }`}
                    title={ch.status}
                  />
                </div>
                <div className="font-display text-2xl font-bold text-white mt-1.5 tabular-nums">{ch.count}</div>
                <div className="text-[10px] text-zinc-500 mt-0.5 capitalize">{ch.status || 'disconnected'}</div>
              </div>
            ))}
          </div>

          {/* Per-Platform Live Numbers: FB Comments, FB DMs, IG Comments, IG DMs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {[
              {
                title: 'Facebook Comments',
                accent: 'border-blue-500/25',
                data: comm.socialBreakdown?.fbComments || {},
                showThreads: false,
              },
              {
                title: 'Facebook DMs',
                accent: 'border-blue-500/25',
                data: comm.socialBreakdown?.fbDms || {},
                showThreads: true,
              },
              {
                title: 'Instagram Comments',
                accent: 'border-purple-500/25',
                data: comm.socialBreakdown?.igComments || {},
                showThreads: false,
              },
              {
                title: 'Instagram DMs',
                accent: 'border-purple-500/25',
                data: comm.socialBreakdown?.igDms || {},
                showThreads: true,
              },
            ].map((box) => (
              <div key={box.title} className={`rounded-xl bg-white/[0.025] border ${box.accent} p-3.5`}>
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs font-semibold text-white">{box.title}</span>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      box.data.status === 'connected' ? 'bg-emerald-400' : 'bg-orange-400'
                    }`}
                    title={box.data.status === 'connected' ? 'Live Meta Graph API' : box.data.reason || 'Webhook logs only'}
                  />
                </div>
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Received</span>
                    <span className="font-bold text-white tabular-nums">{box.data.received ?? 0}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Replied</span>
                    <span className="font-semibold text-emerald-400 tabular-nums">{box.data.replied ?? 0}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Pending</span>
                    <span className="font-semibold text-orange-400 tabular-nums">{box.data.pending ?? 0}</span>
                  </div>
                  {box.showThreads && (
                    <div className="flex justify-between pt-1 border-t border-white/[0.05]">
                      <span className="text-zinc-500 text-[11px]">Active Threads</span>
                      <span className="text-blue-300 font-medium tabular-nums text-[11px]">
                        {box.data.conversations ?? 0}
                      </span>
                    </div>
                  )}
                </div>
                {box.data.status !== 'connected' && box.data.reason && (
                  <div className="text-[10px] text-orange-300/80 mt-2 truncate" title={box.data.reason}>
                    API: {box.data.reason}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Totals: Comments vs DMs + AI Performance */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] p-4">
              <div className="text-xs font-semibold text-zinc-300 mb-2.5">Total Comments (FB + IG)</div>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-zinc-400">Received</span>
                  <span className="font-semibold text-white tabular-nums">{comm.comments.received ?? 0}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Replied</span>
                  <span className="font-semibold text-emerald-400 tabular-nums">{comm.comments.replied ?? 0}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Pending</span>
                  <span className="font-semibold text-orange-400 tabular-nums">{comm.comments.pending ?? 0}</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] p-4">
              <div className="text-xs font-semibold text-zinc-300 mb-2.5">Total Direct Messages</div>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-zinc-400">Received</span>
                  <span className="font-semibold text-white tabular-nums">{comm.dms.received ?? 0}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Replied</span>
                  <span className="font-semibold text-emerald-400 tabular-nums">{comm.dms.replied ?? 0}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Pending</span>
                  <span className="font-semibold text-orange-400 tabular-nums">{comm.dms.pending ?? 0}</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-purple-500/[0.07] border border-purple-500/20 p-4 flex flex-col justify-between">
              <div className="text-xs font-semibold text-purple-300">AI Performance</div>
              <div className="mt-2 space-y-2">
                <div>
                  <div className="text-[10px] uppercase text-zinc-400">AI Response Rate</div>
                  <div className="text-xl font-bold text-emerald-400 tabular-nums">
                    {comm.aiResponseRate !== null && comm.aiResponseRate !== undefined ? `${comm.aiResponseRate}%` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-zinc-400">Avg Response Time</div>
                  <div className="text-sm font-semibold text-purple-300 tabular-nums">
                    {formatLatency(comm.avgResponseTimeMs)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Channel-wise Lead Distribution Donut */}
        <div className="glass-panel rounded-[24px] p-5 sm:p-6 flex flex-col">
          <h3 className="font-display text-sm font-semibold text-white">Channel-wise Lead Distribution</h3>
          <p className="text-xs text-zinc-400 mt-0.5 mb-3">Live breakdown from Supabase leads</p>

          {comm.channelDistribution.length === 0 ? (
            <div className="flex-1 min-h-[210px] flex items-center justify-center text-xs text-zinc-500 text-center px-4">
              No leads recorded in this date range yet.
            </div>
          ) : (
            <>
              <div className="h-[180px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={comm.channelDistribution}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={50}
                      outerRadius={76}
                      paddingAngle={4}
                      stroke="none"
                    >
                      {comm.channelDistribution.map((entry, idx) => (
                        <Cell key={entry.name} fill={CHANNEL_COLORS[idx % CHANNEL_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip content={<DarkTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1.5 mt-auto pt-2">
                {comm.channelDistribution.map((item, idx) => (
                  <div key={item.name} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-zinc-300">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: CHANNEL_COLORS[idx % CHANNEL_COLORS.length] }}
                      />
                      {item.name}
                    </span>
                    <span className="font-semibold text-white tabular-nums">{item.value}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </section>

      {/* SECTION 4: FOLLOW-UP & AI CALLING */}
      <section className="glass-panel rounded-[24px] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <PhoneCall className="w-4 h-4 text-emerald-400" />
              4. Follow-up & AI Calling
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Live follow-up queue, Plivo/ElevenLabs AI call logs & priority customers
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onNavigate('followups')}
              className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 cursor-pointer"
            >
              Open Follow-ups <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Follow-up & Calling Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
          <div className="rounded-xl bg-orange-500/[0.07] border border-orange-500/20 p-3.5">
            <div className="text-[10px] uppercase text-orange-300 flex items-center gap-1">
              <CalendarClock className="w-3 h-3" /> Scheduled
            </div>
            <div className="text-xl font-bold text-white mt-1 tabular-nums">{fc.followUps.scheduled ?? 0}</div>
          </div>
          <div className="rounded-xl bg-emerald-500/[0.07] border border-emerald-500/20 p-3.5">
            <div className="text-[10px] uppercase text-emerald-300 flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" /> Completed
            </div>
            <div className="text-xl font-bold text-white mt-1 tabular-nums">{fc.followUps.completed ?? 0}</div>
          </div>
          <div className="rounded-xl bg-red-500/[0.07] border border-red-500/20 p-3.5">
            <div className="text-[10px] uppercase text-red-300 flex items-center gap-1">
              <XCircle className="w-3 h-3" /> Missed
            </div>
            <div className="text-xl font-bold text-white mt-1 tabular-nums">{fc.followUps.missed ?? 0}</div>
          </div>
          <div className="rounded-xl bg-blue-500/[0.07] border border-blue-500/20 p-3.5">
            <div className="text-[10px] uppercase text-blue-300">Total Calls</div>
            <div className="text-xl font-bold text-white mt-1 tabular-nums">{fc.calling.totalCalls ?? 0}</div>
          </div>
          <div className="rounded-xl bg-emerald-500/[0.07] border border-emerald-500/20 p-3.5">
            <div className="text-[10px] uppercase text-emerald-300">Answered</div>
            <div className="text-xl font-bold text-white mt-1 tabular-nums">{fc.calling.answeredCalls ?? 0}</div>
          </div>
          <div className="rounded-xl bg-red-500/[0.07] border border-red-500/20 p-3.5">
            <div className="text-[10px] uppercase text-red-300">Unanswered</div>
            <div className="text-xl font-bold text-white mt-1 tabular-nums">{fc.calling.unansweredCalls ?? 0}</div>
          </div>
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3.5">
            <div className="text-[10px] uppercase text-zinc-400 flex items-center gap-1">
              <Clock className="w-3 h-3" /> Duration
            </div>
            <div className="text-xl font-bold text-white mt-1 tabular-nums">
              {formatDuration(fc.calling.totalDurationSeconds)}
            </div>
          </div>
        </div>

        {/* Interested Customers & Immediate Attention Lists */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] p-4">
            <div className="text-xs font-semibold text-emerald-300 mb-3">
              Interested Customers (Hot / Quoted)
            </div>
            {fc.interestedCustomers.length === 0 ? (
              <div className="text-xs text-zinc-500 py-4 text-center">No hot or quoted leads right now.</div>
            ) : (
              <div className="space-y-2">
                {fc.interestedCustomers.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between text-xs rounded-xl bg-white/[0.02] px-3 py-2 border border-white/[0.05]"
                  >
                    <div>
                      <div className="font-medium text-white">{c.client_name}</div>
                      <div className="text-[11px] text-zinc-400">
                        {c.route_or_destination || c.service_interest} • {c.source}
                      </div>
                    </div>
                    <StatusPill status={c.temperature === 'Hot' ? 'pending' : 'active'} label={c.temperature || c.status} />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] p-4">
            <div className="text-xs font-semibold text-red-300 mb-3">
              Requiring Immediate Attention
            </div>
            {fc.attentionCustomers.length === 0 ? (
              <div className="text-xs text-zinc-500 py-4 text-center">
                All clear — no overdue follow-ups or unhandled new leads.
              </div>
            ) : (
              <div className="space-y-2">
                {fc.attentionCustomers.map((item) => (
                  <div
                    key={`${item.id}-${item.reason}`}
                    className="flex items-center justify-between text-xs rounded-xl bg-white/[0.02] px-3 py-2 border border-white/[0.05]"
                  >
                    <div>
                      <div className="font-medium text-white">{item.name}</div>
                      <div className="text-[11px] text-zinc-400">{item.reason}</div>
                    </div>
                    <StatusPill
                      status={item.severity === 'red' ? 'missed' : 'pending'}
                      label={item.severity === 'red' ? 'Overdue' : 'Action Needed'}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* SECTION 5: AI AGENT ACTIVITY */}
      <section className="glass-panel rounded-[24px] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <Bot className="w-4 h-4 text-purple-400" />
              5. AI Agent Activity
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Active agents, task execution, Creator/Critic reviews, approvals & real API usage
            </p>
          </div>
          {integrations.aiAgentTasksTable !== 'connected' && (
            <StatusPill status="pending" label="Run SQL for ai_agent_tasks" />
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
          <div className="rounded-xl bg-purple-500/[0.08] border border-purple-500/20 p-3.5">
            <div className="text-[10px] uppercase text-purple-300">Active Agents</div>
            <div className="text-2xl font-bold text-white mt-1 tabular-nums">{ai.activeAgentsCount ?? 0}</div>
          </div>
          <div className="rounded-xl bg-emerald-500/[0.08] border border-emerald-500/20 p-3.5">
            <div className="text-[10px] uppercase text-emerald-300">Completed Tasks</div>
            <div className="text-2xl font-bold text-white mt-1 tabular-nums">{ai.completedTasks ?? 0}</div>
          </div>
          <div className="rounded-xl bg-red-500/[0.08] border border-red-500/20 p-3.5">
            <div className="text-[10px] uppercase text-red-300">Failed Tasks</div>
            <div className="text-2xl font-bold text-white mt-1 tabular-nums">{ai.failedTasks ?? 0}</div>
          </div>
          <div className="rounded-xl bg-purple-500/[0.08] border border-purple-500/20 p-3.5">
            <div className="text-[10px] uppercase text-purple-300">Creator / Critic</div>
            <div className="text-2xl font-bold text-white mt-1 tabular-nums">
              {ai.creatorReviews ?? 0} / {ai.criticReviews ?? 0}
            </div>
          </div>
          <div className="rounded-xl bg-orange-500/[0.08] border border-orange-500/20 p-3.5">
            <div className="text-[10px] uppercase text-orange-300">Pending Approvals</div>
            <div className="text-2xl font-bold text-white mt-1 tabular-nums">{ai.pendingClientApprovals ?? 0}</div>
          </div>
          <div className="rounded-xl bg-blue-500/[0.08] border border-blue-500/20 p-3.5">
            <div className="text-[10px] uppercase text-blue-300">API Calls / Est. Cost</div>
            <div className="text-lg font-bold text-white mt-1 tabular-nums">
              {ai.totalAiApiCalls ?? 0}{' '}
              <span className="text-xs font-normal text-zinc-400">
                (${Number(ai.estimatedExpensesUsd || 0).toFixed(4)})
              </span>
            </div>
          </div>
        </div>

        {/* Event-Driven Core Principle & Token-Saving Bar */}
        <div className="rounded-xl bg-emerald-500/[0.06] border border-emerald-500/20 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-emerald-300 font-medium">
            Event-Driven Mode: No Event = No Agent Execution = Zero AI Tokens • Ads refresh every 6h or on Live Sync
          </span>
          <span className="text-zinc-300 tabular-nums">
            Fast-Path Replies: <strong className="text-white">{ai.fastPathReplies ?? 0}</strong> • Est. Tokens Saved:{' '}
            <strong className="text-emerald-400">{Number(ai.tokensSavedEstimate || 0).toLocaleString()}</strong>
          </span>
        </div>

        {/* Event-Driven Agent Status Roster (Sleeping / Processing / Completed / Failed / Awaiting Approval) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
          {ai.agents.map((ag) => (
            <div
              key={ag.name}
              className="rounded-xl bg-white/[0.025] border border-white/[0.06] p-3.5 flex flex-col justify-between gap-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs font-semibold text-white">{ag.name}</div>
                <StatusPill status={ag.status} />
              </div>
              <div className="text-[11px] text-zinc-400">{ag.detail}</div>
              {ag.lastRunAt && (
                <div className="text-[10px] text-zinc-500">
                  Last run: {new Date(ag.lastRunAt).toLocaleString()}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Trigger.dev Event-Driven Workflow Engine */}
        <div className="rounded-2xl bg-white/[0.02] border border-purple-500/20 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-white flex items-center gap-2">
                <Workflow className="w-4 h-4 text-purple-400" />
                Trigger.dev Background Workflows
                <span className="text-[10px] font-mono text-zinc-400 px-2 py-0.5 rounded bg-black/40 border border-white/[0.07]">
                  {triggerDev.projectRef}
                </span>
              </div>
              <div className="text-[11px] text-zinc-400 mt-0.5">
                Event-driven execution (idle when no work) • 6 AM America/Toronto daily reports • Automatic retries & idempotency
              </div>
            </div>
            <div className="flex items-center gap-2">
              <StatusPill
                status={triggerDev.status}
                label={triggerDev.status === 'connected' ? 'Trigger.dev Live' : 'Trigger.dev Pending'}
              />
              <button
                onClick={handleRunTriggerTest}
                disabled={runningTriggerTest}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/35 text-purple-200 text-xs font-medium transition cursor-pointer disabled:opacity-50"
              >
                <Play className="w-3 h-3" />
                {runningTriggerTest ? 'Triggering...' : 'Run Dev Test Task'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="rounded-xl bg-blue-500/[0.07] border border-blue-500/20 p-3">
              <div className="text-[10px] uppercase text-blue-300">Running</div>
              <div className="text-lg font-bold text-white mt-0.5 tabular-nums">{triggerDev.summary?.running ?? 0}</div>
            </div>
            <div className="rounded-xl bg-emerald-500/[0.07] border border-emerald-500/20 p-3">
              <div className="text-[10px] uppercase text-emerald-300">Completed</div>
              <div className="text-lg font-bold text-white mt-0.5 tabular-nums">{triggerDev.summary?.completed ?? 0}</div>
            </div>
            <div className="rounded-xl bg-purple-500/[0.07] border border-purple-500/20 p-3">
              <div className="text-[10px] uppercase text-purple-300">Scheduled</div>
              <div className="text-lg font-bold text-white mt-0.5 tabular-nums">{triggerDev.summary?.scheduled ?? 0}</div>
            </div>
            <div className="rounded-xl bg-red-500/[0.07] border border-red-500/20 p-3">
              <div className="text-[10px] uppercase text-red-300">Failed</div>
              <div className="text-lg font-bold text-white mt-0.5 tabular-nums">{triggerDev.summary?.failed ?? 0}</div>
            </div>
            <div className="rounded-xl bg-orange-500/[0.07] border border-orange-500/20 p-3">
              <div className="text-[10px] uppercase text-orange-300">Awaiting Approval</div>
              <div className="text-lg font-bold text-white mt-0.5 tabular-nums">{triggerDev.summary?.awaitingApproval ?? 0}</div>
            </div>
          </div>

          {triggerDev.status !== 'connected' ? (
            <div className="text-xs text-zinc-400 bg-black/30 rounded-xl p-3 border border-white/[0.05]">
              {triggerDev.reason || 'Add TRIGGER_SECRET_KEY in Vercel and run npx trigger.dev@latest dev to see live execution logs.'}
            </div>
          ) : triggerDev.runs?.length === 0 ? (
            <div className="text-xs text-zinc-500 text-center py-3">
              Connected to Trigger.dev. Click <strong>Run Dev Test Task</strong> above to verify your first background run.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.07] text-zinc-400">
                    <th className="pb-2 font-medium">Task</th>
                    <th className="pb-2 font-medium">Status</th>
                    <th className="pb-2 font-medium">Run ID</th>
                    <th className="pb-2 font-medium text-right">Duration</th>
                    <th className="pb-2 font-medium text-right">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {triggerDev.runs.slice(0, 8).map((r) => (
                    <tr key={r.id} className="hover:bg-white/[0.02]">
                      <td className="py-2 pr-3 text-white font-medium font-mono text-[11px]">{r.taskIdentifier}</td>
                      <td className="py-2 pr-3">
                        <StatusPill status={r.bucket === 'running' ? 'active' : r.bucket} label={r.status} />
                      </td>
                      <td className="py-2 pr-3 text-zinc-400 font-mono text-[11px]">{r.id}</td>
                      <td className="py-2 pr-3 text-right text-zinc-300 tabular-nums">
                        {r.durationMs ? formatLatency(r.durationMs) : '—'}
                      </td>
                      <td className="py-2 text-right text-zinc-400">
                        {r.createdAt ? new Date(r.createdAt).toLocaleString() : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* SECTION 6: GOOGLE WORKSPACE & GROWTH HUB */}
      <GoogleWorkspaceSection onAskAI={onAskAI} />

      {/* SECTION 7: MODULAR SKILL LIBRARY & ADMIN CONTROL */}
      <SkillLibrarySection />
    </div>
  );
}
