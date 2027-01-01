import React, { useEffect, useState } from 'react';
import {
  Plus,
  Search,
  Trash2,
  X,
  Sparkles,
  Flame,
  MessageSquare,
  PhoneCall,
  CalendarClock,
  Plane,
  FileText,
  Clock,
  CheckCircle2,
  Globe,
  Copy,
  Check,
  ChevronRight,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api';

const SOURCES = ['All', 'WhatsApp', 'Facebook', 'Instagram', 'Website', 'Referral', 'Walk-in'];
const TEMPERATURES = ['All', 'Hot', 'Warm', 'Cold'];
const LEAD_STATUSES = ['New', 'Contacted', 'Quoted', 'Converted', 'Lost'];
const JOURNEY_STAGES = ['New', 'Contacted', 'Quoted', 'Converted'];
const SERVICES = ['Flight', 'Holiday Package', 'Visa', 'Hotel'];
const NOTE_TAGS = ['Note', 'Call', 'WhatsApp', 'Quote Sent', 'Email', 'Meeting'];

const EMPTY_LEAD = {
  client_name: '',
  phone: '',
  email: '',
  source: 'WhatsApp',
  service_interest: 'Flight',
  route_or_destination: '',
  travel_month: '',
  budget_cad: '',
  temperature: 'Hot',
  status: 'New',
  notes: '',
};

const TEMP_STYLES = {
  Hot: 'bg-rose-500/15 text-rose-300 border-rose-400/35',
  Warm: 'bg-amber-500/15 text-amber-300 border-amber-400/35',
  Cold: 'bg-sky-500/15 text-sky-300 border-sky-400/35',
};

const CHANNEL_LABELS = {
  fb_comment: 'FB Comments',
  fb_ad_comment: 'FB Ad Comments',
  fb_dm: 'FB DMs',
  ig_comment: 'IG Comments',
  ig_ad_comment: 'IG Ad Comments',
  ig_dm: 'IG DMs',
};

function formatDateTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString('en-CA', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildWhatsAppHref(phone, name) {
  const digits = String(phone || '').replace(/[^\d]/g, '');
  if (!digits) return null;
  const text = encodeURIComponent(
    `Namaste ${name || ''} ji! This is Guruji Travel regarding your travel enquiry.`
  );
  return ['https:', '', 'wa.me', digits].join('/') + `?text=${text}`;
}

function TimelineIcon({ type }) {
  switch (type) {
    case 'whatsapp':
      return <MessageSquare className="w-3.5 h-3.5 text-emerald-300" />;
    case 'followup':
      return <CalendarClock className="w-3.5 h-3.5 text-amber-300" />;
    case 'call':
      return <PhoneCall className="w-3.5 h-3.5 text-sky-300" />;
    case 'booking':
      return <Plane className="w-3.5 h-3.5 text-lime-300" />;
    case 'invoice':
      return <FileText className="w-3.5 h-3.5 text-violet-300" />;
    case 'lead_created':
      return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />;
    default:
      return <Clock className="w-3.5 h-3.5 text-zinc-300" />;
  }
}

export function LeadsView({ onDataMutated, onAskAI }) {
  const [rows, setRows] = useState([]);
  const [stats, setStats] = useState(null);
  const [sourceFilter, setSourceFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [tempFilter, setTempFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [showModal, setShowModal] = useState(false);
  const [showWebModal, setShowWebModal] = useState(false);
  const [showReplyLogs, setShowReplyLogs] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const [form, setForm] = useState(EMPTY_LEAD);
  const [saving, setSaving] = useState(false);

  const [selectedLeadId, setSelectedLeadId] = useState(null);
  const [journey, setJourney] = useState(null);
  const [loadingJourney, setLoadingJourney] = useState(false);
  const [noteTag, setNoteTag] = useState('Note');
  const [noteText, setNoteText] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [followUpChannel, setFollowUpChannel] = useState('WhatsApp');
  const [savingNote, setSavingNote] = useState(false);
  const [converting, setConverting] = useState(false);
  const [drawerNotice, setDrawerNotice] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [leadsRes, statsRes] = await Promise.allSettled([
        api.getLeads({
          source: sourceFilter,
          status: statusFilter,
          temperature: tempFilter,
          ...(search.trim() ? { search: search.trim() } : {}),
        }),
        api.getCrmStats(),
      ]);
      if (leadsRes.status === 'fulfilled') setRows(leadsRes.value);
      if (statsRes.status === 'fulfilled') setStats(statsRes.value);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [sourceFilter, statusFilter, tempFilter]);

  const openJourney = async (leadId) => {
    setSelectedLeadId(leadId);
    setDrawerNotice('');
    setLoadingJourney(true);
    try {
      const data = await api.getLeadJourney(leadId);
      setJourney(data);
    } catch (err) {
      setDrawerNotice(err.message);
    } finally {
      setLoadingJourney(false);
    }
  };

  const handleSearch = (e) => {
    e.preventDefault();
    load();
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.createLead(form);
      setShowModal(false);
      setForm(EMPTY_LEAD);
      await load();
      onDataMutated?.();
    } catch (err) {
      window.alert(err.message || 'Could not create lead.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (id, patch) => {
    try {
      await api.updateLead(id, patch);
      await load();
      if (selectedLeadId === id) {
        const updatedJourney = await api.getLeadJourney(id);
        setJourney(updatedJourney);
      }
      onDataMutated?.();
    } catch (err) {
      window.alert(err.message || 'Could not update lead.');
    }
  };

  const handleDelete = async (id, name) => {
    if (!window.confirm(`Delete client ${name} from CRM?`)) return;
    try {
      await api.deleteLead(id);
      if (selectedLeadId === id) {
        setSelectedLeadId(null);
        setJourney(null);
      }
      await load();
      onDataMutated?.();
    } catch (err) {
      window.alert(err.message || 'Could not delete lead.');
    }
  };

  const handleAddJourneyNote = async (e) => {
    e.preventDefault();
    if (!selectedLeadId || (!noteText.trim() && !followUpDate)) return;
    setSavingNote(true);
    setDrawerNotice('');
    try {
      await api.addLeadJourneyNote(selectedLeadId, {
        tag: noteTag,
        note: noteText.trim(),
        ...(followUpDate ? { followUpFor: followUpDate, followUpChannel } : {}),
      });
      setNoteText('');
      setFollowUpDate('');
      const updated = await api.getLeadJourney(selectedLeadId);
      setJourney(updated);
      await load();
      setDrawerNotice('Journey updated & saved to Supabase.');
    } catch (err) {
      setDrawerNotice(err.message);
    } finally {
      setSavingNote(false);
    }
  };

  const handleConvert = async () => {
    if (!selectedLeadId || !journey?.lead) return;
    if (!window.confirm(`Convert ${journey.lead.client_name} into a confirmed Booking?`)) return;
    setConverting(true);
    setDrawerNotice('');
    try {
      const res = await api.convertLeadToBooking(selectedLeadId);
      const updated = await api.getLeadJourney(selectedLeadId);
      setJourney(updated);
      await load();
      onDataMutated?.();
      setDrawerNotice(`Converted to Booking ${res.booking?.booking_ref || ''}!`);
    } catch (err) {
      setDrawerNotice(err.message);
    } finally {
      setConverting(false);
    }
  };

  const websiteEndpoint =
    typeof window !== 'undefined' ? `${window.location.origin}/api/leads/website` : '/api/leads/website';

  const copyWebsiteSnippet = () => {
    const snippet = `const params = new URLSearchParams(window.location.search);
fetch('${websiteEndpoint}', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    client_name: 'Customer Name',
    phone: '+1 780-555-0199',
    email: 'client@example.com',
    service_interest: 'Flight',
    route_or_destination: 'Edmonton (YEG) -> Delhi (DEL)',
    travel_month: 'January 2027',
    budget_cad: 1800,
    campaign_id: params.get('campaign_id') || params.get('utm_campaign') || '',
    ad_id: params.get('ad_id') || params.get('utm_content') || '',
    message: 'Need 2 round-trip tickets'
  })
});`;
    navigator.clipboard?.writeText(snippet);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
  };

  const totalReplies =
    (stats?.replies?.totalSent || 0) + (stats?.replies?.whatsappMayaReplied || 0);

  return (
    <div className="space-y-5">
      {/* Live Auto-Replies & CRM Overview Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setShowReplyLogs((v) => !v)}
          className="glass-panel rounded-2xl p-4 text-left hover:border-emerald-400/40 transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>MAYA Auto-Replies</span>
            <MessageSquare className="w-3.5 h-3.5 text-lime-300" />
          </div>
          <div className="text-2xl font-display font-bold text-white mt-1 tabular-nums">
            {totalReplies}
          </div>
          <div className="text-[11px] text-emerald-300/80 mt-0.5">
            FB/IG: {stats?.replies?.totalSent ?? 0} • WA: {stats?.replies?.whatsappMayaReplied ?? 0}
          </div>
        </button>

        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Total CRM Clients</span>
            <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
          </div>
          <div className="text-2xl font-display font-bold text-white mt-1 tabular-nums">
            {stats?.crm?.totalLeads ?? rows.length}
          </div>
          <div className="text-[11px] text-zinc-400 mt-0.5">
            New: {stats?.crm?.byStatus?.New ?? 0} • Quoted: {stats?.crm?.byStatus?.Quoted ?? 0}
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Hot Leads</span>
            <Flame className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <div className="text-2xl font-display font-bold text-rose-300 mt-1 tabular-nums">
            {stats?.crm?.hotLeads ?? 0}
          </div>
          <div className="text-[11px] text-zinc-400 mt-0.5">
            Pending Follow-ups: {stats?.crm?.pendingFollowUps ?? 0}
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Converted Clients</span>
            <Plane className="w-3.5 h-3.5 text-lime-300" />
          </div>
          <div className="text-2xl font-display font-bold text-lime-300 mt-1 tabular-nums">
            {stats?.crm?.byStatus?.Converted ?? 0}
          </div>
          <div className="text-[11px] text-zinc-400 mt-0.5">
            Active Bookings: {stats?.crm?.totalBookings ?? 0}
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Active Pipeline</span>
            <Globe className="w-3.5 h-3.5 text-sky-300" />
          </div>
          <div className="text-2xl font-display font-bold text-white mt-1 tabular-nums">
            ${Number(stats?.crm?.pipelineCad || 0).toLocaleString()}
          </div>
          <div className="text-[11px] text-zinc-400 mt-0.5">
            Website: {stats?.crm?.bySource?.Website ?? 0} • Social:{' '}
            {(stats?.crm?.bySource?.Facebook ?? 0) + (stats?.crm?.bySource?.Instagram ?? 0)}
          </div>
        </div>
      </div>

      {/* Expandable Live Reply Breakdown */}
      {showReplyLogs && (
        <div className="glass-panel rounded-[22px] p-5 space-y-3 border border-emerald-400/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">
                MAYA Auto-Reply Breakdown (Live from Supabase)
              </h2>
              <p className="text-[11px] text-zinc-400">
                Sent: {stats?.replies?.totalSent ?? 0} • Failed: {stats?.replies?.totalFailed ?? 0} •
                Skipped: {stats?.replies?.totalSkipped ?? 0} • WhatsApp Inbound:{' '}
                {stats?.replies?.whatsappInbound ?? 0}
              </p>
            </div>
            <button
              onClick={() => setShowReplyLogs(false)}
              className="text-xs text-zinc-400 hover:text-white cursor-pointer"
            >
              Hide
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {Object.entries(CHANNEL_LABELS).map(([key, label]) => (
              <span
                key={key}
                className="px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.08] text-xs text-zinc-200"
              >
                {label}:{' '}
                <strong className="text-lime-300">{stats?.replies?.byChannel?.[key] ?? 0}</strong>
              </span>
            ))}
          </div>

          {(stats?.replies?.recentMetaLogs || []).length > 0 && (
            <div className="max-h-48 overflow-y-auto divide-y divide-white/[0.05] text-xs">
              {stats.replies.recentMetaLogs.map((log) => (
                <div key={log.id} className="py-2 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                        log.status === 'sent'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : log.status === 'failed'
                          ? 'bg-rose-500/15 text-rose-300'
                          : 'bg-zinc-500/20 text-zinc-300'
                      }`}
                    >
                      {log.status}
                    </span>
                    <span className="text-zinc-200 font-medium">
                      {CHANNEL_LABELS[log.channel] || log.channel}
                    </span>
                    {log.error_message && (
                      <span className="text-rose-300/80 truncate">{log.error_message}</span>
                    )}
                  </div>
                  <span className="text-[11px] text-zinc-500 shrink-0">
                    {formatDateTime(log.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Client CRM Panel */}
      <div className="glass-panel rounded-[26px] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Client Journey CRM</h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              Click any client to view full journey timeline (Enquiry → Replies → Follow-ups → Calls
              → Bookings → Invoices)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowWebModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.04] border border-white/[0.1] hover:border-sky-400/40 text-xs font-medium text-sky-200 transition cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-sky-300" />
              Website Form API
            </button>
            <button
              onClick={() =>
                onAskAI('Maya, saari Hot leads dikhao aur batao kisko aaj follow-up karna chahiye.')
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.04] border border-white/[0.1] hover:border-emerald-400/40 text-xs font-medium text-zinc-200 transition cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-lime-300" />
              Ask MAYA
            </button>
            <button
              onClick={load}
              className="p-2 rounded-full bg-white/[0.04] border border-white/[0.1] hover:border-emerald-400/40 text-zinc-300 transition cursor-pointer"
              title="Refresh CRM"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 font-semibold text-xs shadow-[0_0_24px_rgba(74,222,128,0.35)] hover:brightness-110 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Client
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {SOURCES.map((src) => (
                <button
                  key={src}
                  onClick={() => setSourceFilter(src)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                    sourceFilter === src
                      ? 'emerald-glow-border bg-emerald-950/60 text-white'
                      : 'bg-white/[0.03] border border-white/[0.07] text-zinc-400 hover:text-white'
                  }`}
                >
                  {src}
                </button>
              ))}
            </div>

            <span className="text-white/15 hidden sm:inline">|</span>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 rounded-full bg-[#09100C] border border-white/[0.1] text-xs text-zinc-200 focus:outline-none focus:border-emerald-400/40 cursor-pointer"
            >
              <option value="All">All Stages</option>
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>
                  Stage: {s}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1">
              {TEMPERATURES.map((t) => (
                <button
                  key={t}
                  onClick={() => setTempFilter(t)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                    tempFilter === t
                      ? 'emerald-glow-border bg-emerald-950/60 text-white'
                      : 'bg-white/[0.03] border border-white/[0.07] text-zinc-400 hover:text-white'
                  }`}
                >
                  {t === 'Hot' && <Flame className="w-3 h-3 text-rose-400" />}
                  {t === 'All' ? 'All Temps' : t}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSearch} className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, route..."
              className="w-full pl-10 pr-4 py-2 rounded-full bg-[#09100C] border border-white/[0.08] text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-400/40"
            />
          </form>
        </div>

        {/* Client Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.08] text-zinc-400">
                <th className="pb-3 font-medium">Client</th>
                <th className="pb-3 font-medium">Channel</th>
                <th className="pb-3 font-medium">Priority</th>
                <th className="pb-3 font-medium">Interest & Route</th>
                <th className="pb-3 font-medium">Month</th>
                <th className="pb-3 font-medium text-right">Budget (CAD)</th>
                <th className="pb-3 font-medium">Journey Stage</th>
                <th className="pb-3 font-medium text-right">Journey</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-zinc-500">
                    Loading CRM clients...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-zinc-500">
                    No clients found yet. Click &ldquo;Add Client&rdquo; or run &ldquo;Sync Leads
                    &amp; Follow-ups (FB/IG)&rdquo; on Dashboard.
                  </td>
                </tr>
              ) : (
                rows.map((l) => {
                  const temp = l.temperature || 'Warm';
                  return (
                    <tr
                      key={l.id}
                      onClick={() => openJourney(l.id)}
                      className="hover:bg-white/[0.03] transition cursor-pointer"
                    >
                      <td className="py-3.5 pr-3">
                        <div className="font-semibold text-white">{l.client_name}</div>
                        <div className="text-[11px] text-zinc-500">
                          {l.phone || l.email || '—'}
                        </div>
                      </td>
                      <td className="py-3.5 pr-3">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                            l.source === 'WhatsApp'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                              : l.source === 'Facebook'
                              ? 'bg-sky-500/15 text-sky-300 border-sky-400/30'
                              : l.source === 'Instagram'
                              ? 'bg-pink-500/15 text-pink-300 border-pink-400/30'
                              : l.source === 'Website'
                              ? 'bg-violet-500/15 text-violet-300 border-violet-400/30'
                              : 'bg-white/10 text-zinc-300 border-white/15'
                          }`}
                        >
                          {l.source}
                        </span>
                      </td>
                      <td className="py-3.5 pr-3" onClick={(e) => e.stopPropagation()}>
                        <select
                          value={temp}
                          onChange={(e) => handleUpdate(l.id, { temperature: e.target.value })}
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border focus:outline-none cursor-pointer ${
                            TEMP_STYLES[temp] || TEMP_STYLES.Warm
                          }`}
                        >
                          <option value="Hot" className="bg-[#09100C] text-rose-300">
                            Hot
                          </option>
                          <option value="Warm" className="bg-[#09100C] text-amber-300">
                            Warm
                          </option>
                          <option value="Cold" className="bg-[#09100C] text-sky-300">
                            Cold
                          </option>
                        </select>
                      </td>
                      <td className="py-3.5 pr-3">
                        <div className="text-zinc-200">{l.service_interest}</div>
                        <div className="text-[11px] text-zinc-500">
                          {l.route_or_destination || '—'}
                        </div>
                      </td>
                      <td className="py-3.5 pr-3 text-zinc-400">{l.travel_month || 'Flexible'}</td>
                      <td className="py-3.5 pr-3 text-right font-semibold text-white tabular-nums">
                        ${Number(l.budget_cad || 0).toLocaleString()}
                      </td>
                      <td className="py-3.5 pr-3" onClick={(e) => e.stopPropagation()}>
                        <select
                          value={l.status}
                          onChange={(e) => handleUpdate(l.id, { status: e.target.value })}
                          className="bg-[#0A120D] border border-white/[0.1] rounded-lg px-2 py-1 text-[11px] text-zinc-200 focus:outline-none focus:border-emerald-400/40"
                        >
                          {LEAD_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => openJourney(l.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[11px] text-emerald-200 hover:bg-emerald-500/25 transition cursor-pointer"
                          >
                            Journey
                            <ChevronRight className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => handleDelete(l.id, l.client_name)}
                            className="p-1.5 text-zinc-500 hover:text-red-400 transition cursor-pointer"
                            title="Delete client"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Client Journey Slide-Over Drawer */}
      {selectedLeadId && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end"
          onClick={() => {
            setSelectedLeadId(null);
            setJourney(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl h-full overflow-y-auto bg-[#070E0A] border-l border-white/[0.1] p-6 space-y-5"
          >
            {loadingJourney || !journey ? (
              <div className="py-20 text-center text-sm text-zinc-400">
                Loading full client journey...
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="font-display text-xl font-bold text-white">
                        {journey.lead.client_name}
                      </h2>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                          TEMP_STYLES[journey.lead.temperature] || TEMP_STYLES.Warm
                        }`}
                      >
                        {journey.lead.temperature || 'Warm'}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 mt-1">
                      {journey.lead.phone || 'No phone'} • {journey.lead.email || 'No email'} •
                      Source: <span className="text-emerald-300">{journey.lead.source}</span>
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setSelectedLeadId(null);
                      setJourney(null);
                    }}
                    className="p-1.5 rounded-full bg-white/[0.05] text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="glass-panel rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span>Client Journey Stage</span>
                    <span className="text-emerald-300 font-medium">{journey.lead.status}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {JOURNEY_STAGES.map((stage, idx) => {
                      const currentIdx = JOURNEY_STAGES.indexOf(journey.lead.status);
                      const active = currentIdx >= idx;
                      return (
                        <button
                          key={stage}
                          onClick={() => handleUpdate(journey.lead.id, { status: stage })}
                          className={`py-2 px-2 rounded-xl text-xs font-medium border transition cursor-pointer ${
                            active
                              ? 'bg-emerald-500/20 border-emerald-400/50 text-lime-200'
                              : 'bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-white'
                          }`}
                        >
                          {idx + 1}. {stage}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2.5 text-center">
                  <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                    <div className="text-lg font-bold text-white">
                      {journey.summary.touchpoints}
                    </div>
                    <div className="text-[10px] text-zinc-400">Touchpoints</div>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                    <div className="text-lg font-bold text-emerald-300">
                      {journey.summary.whatsappCount}
                    </div>
                    <div className="text-[10px] text-zinc-400">WhatsApp Msgs</div>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                    <div className="text-lg font-bold text-amber-300">
                      {journey.summary.followUpsCount}
                    </div>
                    <div className="text-[10px] text-zinc-400">Follow-ups</div>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                    <div className="text-lg font-bold text-lime-300">
                      ${Number(journey.summary.totalRevenueCad || 0).toLocaleString()}
                    </div>
                    <div className="text-[10px] text-zinc-400">Booked CAD</div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {buildWhatsAppHref(journey.lead.phone, journey.lead.client_name) && (
                    <a
                      href={buildWhatsAppHref(journey.lead.phone, journey.lead.client_name)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-xs font-medium text-emerald-200 hover:bg-emerald-500/30 transition"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      Open WhatsApp
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {journey.lead.status !== 'Converted' && (
                    <button
                      onClick={handleConvert}
                      disabled={converting}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 font-semibold text-xs cursor-pointer hover:brightness-110 transition"
                    >
                      <Plane className="w-3.5 h-3.5" />
                      {converting ? 'Converting...' : 'Convert to Booking'}
                    </button>
                  )}
                  <button
                    onClick={() => {
                      const name = journey.lead.client_name;
                      setSelectedLeadId(null);
                      onAskAI(
                        `Maya, ${name} (${journey.lead.phone || journey.lead.source}) ki journey dekho aur best follow-up message + quote suggestion do.`
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.05] border border-white/[0.1] text-xs text-zinc-200 hover:border-emerald-400/40 transition cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-lime-300" />
                    Ask MAYA
                  </button>
                </div>

                {drawerNotice && (
                  <div className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-xs text-emerald-200">
                    {drawerNotice}
                  </div>
                )}

                <form
                  onSubmit={handleAddJourneyNote}
                  className="glass-panel rounded-2xl p-4 space-y-3"
                >
                  <div className="text-xs font-semibold text-white">
                    Log Client Journey Update / Follow-up
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {NOTE_TAGS.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setNoteTag(t)}
                        className={`px-2.5 py-1 rounded-full text-[11px] transition cursor-pointer ${
                          noteTag === t
                            ? 'bg-emerald-500/25 border border-emerald-400/50 text-lime-200'
                            : 'bg-white/[0.04] border border-white/[0.08] text-zinc-400 hover:text-white'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={2}
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="e.g. Sent Air India $1,480 CAD quote on WhatsApp, client will confirm tomorrow..."
                    className="w-full px-3 py-2 rounded-xl bg-[#09100C] border border-white/[0.1] text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-400/40"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <input
                        type="datetime-local"
                        value={followUpDate}
                        onChange={(e) => setFollowUpDate(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#09100C] border border-white/[0.1] text-[11px] text-zinc-200"
                        title="Optional: schedule next follow-up"
                      />
                      {followUpDate && (
                        <select
                          value={followUpChannel}
                          onChange={(e) => setFollowUpChannel(e.target.value)}
                          className="px-2 py-1.5 rounded-lg bg-[#09100C] border border-white/[0.1] text-[11px] text-zinc-200"
                        >
                          <option value="WhatsApp">WhatsApp</option>
                          <option value="Call">Call</option>
                          <option value="Email">Email</option>
                        </select>
                      )}
                    </div>
                    <button
                      type="submit"
                      disabled={savingNote}
                      className="px-4 py-1.5 rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 font-semibold text-xs cursor-pointer"
                    >
                      {savingNote ? 'Saving...' : 'Save to Journey'}
                    </button>
                  </div>
                </form>

                <div className="space-y-3">
                  <div className="text-xs font-semibold text-zinc-300">
                    Complete Client Journey Timeline ({journey.timeline.length})
                  </div>
                  <div className="space-y-2.5">
                    {journey.timeline.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex gap-3 p-3.5 rounded-2xl bg-white/[0.025] border border-white/[0.07]"
                      >
                        <div className="w-8 h-8 rounded-full bg-white/[0.05] border border-white/[0.1] flex items-center justify-center shrink-0 mt-0.5">
                          <TimelineIcon type={ev.type} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-white">{ev.title}</span>
                            <span className="text-[10px] text-zinc-500 shrink-0">
                              {formatDateTime(ev.timestamp)}
                            </span>
                          </div>
                          {ev.detail && (
                            <p className="text-xs text-zinc-300 mt-1 whitespace-pre-wrap break-words">
                              {ev.detail}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Website Lead Integration Modal */}
      {showWebModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowWebModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-panel rounded-[24px] w-full max-w-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-lg text-white">
                Connect Website Form to Client CRM
              </h2>
              <button
                onClick={() => setShowWebModal(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-zinc-300">
              Send any contact / quote form submission from your website directly to this endpoint.
              It auto-saves the client with source <strong className="text-violet-300">Website</strong>,
              deduplicates by phone/email, and schedules a 2-hour follow-up.
            </p>
            <div className="p-3 rounded-xl bg-[#09100C] border border-white/[0.1] text-xs font-mono text-emerald-300 break-all">
              POST {websiteEndpoint}
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={copyWebsiteSnippet}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 font-semibold text-xs cursor-pointer"
              >
                {copiedWebhook ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedWebhook ? 'Copied JS Snippet!' : 'Copy Website JS Snippet'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Client Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="glass-panel rounded-[24px] w-full max-w-lg p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-lg text-white">Add New Client</h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <input
                required
                placeholder="Client Name *"
                value={form.client_name}
                onChange={(e) => setForm({ ...form, client_name: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <input
                placeholder="Phone (+1 ...)"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <input
                placeholder="Email (optional)"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <select
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              >
                {SOURCES.filter((s) => s !== 'All').map((s) => (
                  <option key={s} value={s}>
                    Source: {s}
                  </option>
                ))}
              </select>
              <select
                value={form.temperature}
                onChange={(e) => setForm({ ...form, temperature: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              >
                <option value="Hot">Priority: Hot</option>
                <option value="Warm">Priority: Warm</option>
                <option value="Cold">Priority: Cold</option>
              </select>
              <select
                value={form.service_interest}
                onChange={(e) => setForm({ ...form, service_interest: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              >
                {SERVICES.map((s) => (
                  <option key={s} value={s}>
                    Interest: {s}
                  </option>
                ))}
              </select>
              <input
                placeholder="Travel Month (e.g. Feb 2027)"
                value={form.travel_month}
                onChange={(e) => setForm({ ...form, travel_month: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <input
                placeholder="Route / Destination"
                value={form.route_or_destination}
                onChange={(e) => setForm({ ...form, route_or_destination: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <input
                type="number"
                placeholder="Budget (CAD)"
                value={form.budget_cad}
                onChange={(e) => setForm({ ...form, budget_cad: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white sm:col-span-2"
              />
            </div>

            <textarea
              rows={2}
              placeholder="Initial enquiry notes..."
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-xs text-white"
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-full bg-white/[0.05] text-xs text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 font-semibold text-xs cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Client'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
