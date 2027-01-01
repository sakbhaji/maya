import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Brain,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  KeyRound,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Scale,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { api } from '../api';

const TABS = [
  { id: 'memory', label: 'AI Memory', icon: Brain },
  { id: 'decisions', label: 'AI Decisions', icon: Scale },
  { id: 'tasks', label: 'Scheduled Tasks', icon: CalendarClock },
  { id: 'creative', label: 'Creative Studio', icon: ImageIcon },
  { id: 'approvals', label: 'Approvals', icon: ShieldCheck },
  { id: 'logs', label: 'Activity Logs', icon: Activity },
  { id: 'settings', label: 'Integration Settings', icon: Settings2 },
];

const STATUS_BADGE = {
  active: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  approved: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  executed: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  pending: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
  pending_approval: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
  paused: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
  revoked: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  rejected: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  denied: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  failed: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  cancelled: 'bg-zinc-500/12 text-zinc-600 dark:text-zinc-300 border-zinc-500/25',
};

function badgeClass(status) {
  return STATUS_BADGE[String(status || '').toLowerCase()] || 'bg-zinc-500/10 text-[var(--text-secondary)] border-[var(--border-hairline)]';
}

function fmtTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-CA', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function AgentHubView({ onDataMutated }) {
  const [subTab, setSubTab] = useState('memory');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  const [overview, setOverview] = useState(null);
  const [memory, setMemory] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [creatives, setCreatives] = useState([]);
  const [approvals, setApprovals] = useState([]);
  const [logs, setLogs] = useState([]);
  const [agents, setAgents] = useState([]);

  // Forms
  const [memSearch, setMemSearch] = useState('');
  const [newMem, setNewMem] = useState({ memory_type: 'fact', title: '', content: '', verified: true });
  const [newDecision, setNewDecision] = useState({ title: '', content: '' });
  const [newJob, setNewJob] = useState({
    job_key: '',
    name: '',
    job_type: 'daily_branded_poster',
    timezone: 'America/Edmonton',
    run_time_local: '07:00',
    cadence: 'daily',
    webhook_url: '',
  });
  const [posterPrompt, setPosterPrompt] = useState({
    occasion: 'Canada-India Direct Flight Specials',
    headline: 'Fly Home With Ease',
    subheadline: 'Exclusive Canada to India Fares • Guruji Travel',
  });
  const [newAgent, setNewAgent] = useState({
    name: 'ChatGPT Remote MCP Agent',
    scopes: ['read', 'write', 'schedule'],
  });
  const [freshToken, setFreshToken] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [runtimePrompt, setRuntimePrompt] = useState('');
  const [runtimeResult, setRuntimeResult] = useState(null);
  const [waSendTarget, setWaSendTarget] = useState(null);
  const [waPhone, setWaPhone] = useState('+1 587-306-2221');
  const [waCaption, setWaCaption] = useState('');
  const [waTemplate, setWaTemplate] = useState('');
  const [waSendStatus, setWaSendStatus] = useState(null);

  const notify = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ov, mem, jb, cr, ap, lg, ag] = await Promise.all([
        api.jarvisOverview(),
        api.jarvisListMemory({ limit: 100 }),
        api.jarvisListJobs(),
        api.jarvisListCreatives('all'),
        api.jarvisListApprovals('all'),
        api.jarvisListAuditLogs(80),
        api.jarvisListAgents(),
      ]);
      setOverview(ov);
      setMemory(mem.items || []);
      setJobs(jb.jobs || []);
      setCreatives(cr.drafts || []);
      setApprovals(ap.approvals || []);
      setLogs(lg.logs || []);
      setAgents(ag.credentials || []);
    } catch (err) {
      setError(err.message || 'Failed to load AI Agent Hub');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const copyText = async (key, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 2000);
    } catch {
      notify('Copy failed — please select and copy manually.');
    }
  };

  const handleCreateMemory = async (e, isDecision = false) => {
    e.preventDefault();
    const payload = isDecision
      ? { memory_type: 'decision_log', title: newDecision.title, content: newDecision.content, verified: true }
      : newMem;
    if (!payload.title.trim() || !payload.content.trim()) return;
    setBusy('memory');
    try {
      await api.jarvisCreateMemory(payload);
      if (isDecision) setNewDecision({ title: '', content: '' });
      else setNewMem({ memory_type: 'fact', title: '', content: '', verified: true });
      notify(isDecision ? 'Decision logged.' : 'Memory saved.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const handleVerifyMemory = async (item) => {
    setBusy(`verify-${item.id}`);
    try {
      await api.jarvisUpdateMemory(item.id, { verified: !item.verified });
      notify(item.verified ? 'Marked unverified.' : 'Fact verified for AI agents.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const handleDeleteMemory = async (id) => {
    setBusy(`del-${id}`);
    try {
      await api.jarvisDeleteMemory(id);
      notify('Memory record deleted.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const handleCreateJob = async (e) => {
    e.preventDefault();
    if (!newJob.name.trim()) return;
    setBusy('create-job');
    try {
      const [hh, mm] = String(newJob.run_time_local || '07:00').split(':').map((n) => Number(n) || 0);
      await api.jarvisCreateJob({
        job_key:
          newJob.job_key.trim() ||
          `${newJob.job_type}_${Date.now().toString(36)}`,
        name: newJob.name,
        job_type: newJob.job_type,
        timezone: newJob.timezone || 'America/Edmonton',
        schedule_hour: hh,
        schedule_minute: mm,
        schedule_cron:
          newJob.cadence === 'once'
            ? 'once'
            : newJob.cadence === 'weekly'
              ? `${mm} ${hh} * * 1`
              : `${mm} ${hh} * * *`,
        recurring: newJob.cadence !== 'once',
        webhook_url: newJob.webhook_url || undefined,
      });
      setNewJob({
        job_key: '',
        name: '',
        job_type: 'daily_branded_poster',
        timezone: 'America/Edmonton',
        run_time_local: '07:00',
        cadence: 'daily',
        webhook_url: '',
      });
      notify('Scheduled task created.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const handleJobAction = async (job, action) => {
    setBusy(`job-${job.id}`);
    try {
      if (action === 'run') {
        await api.jarvisRunJobNow(job.id);
        notify(`Manual override executed "${job.name}".`);
      } else {
        await api.jarvisUpdateJob(job.id, { action });
        notify(`Job "${job.name}" ${action}d.`);
      }
      await loadAll();
      if (onDataMutated) onDataMutated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const handleGeneratePoster = async (e) => {
    e.preventDefault();
    setBusy('gen-poster');
    try {
      await api.jarvisGenerateCreative({
        topic: posterPrompt.occasion,
        headline: posterPrompt.headline,
        subheadline: posterPrompt.subheadline,
        caption: `${posterPrompt.headline} — ${posterPrompt.subheadline}`,
        hashtags: '#GurujiTravel #CanadaToIndiaFlights #EdmontonTravel',
      });
      notify('Branded poster draft saved & queued for owner approval.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const openWaSend = (creative) => {
    setWaSendTarget(creative);
    setWaSendStatus(null);
    setWaTemplate('');
    const baseCaption = [creative.body || creative.caption || creative.title || '', creative.hashtags || '']
      .filter(Boolean)
      .join('\n\n')
      .trim();
    const signedCaption = /MAYA/i.test(baseCaption)
      ? baseCaption
      : `${baseCaption}${baseCaption ? '\n\n' : ''}— MAYA, Guruji Travel's AI Business Assistant`;
    setWaCaption(signedCaption);
  };

  const handleSendPosterWhatsApp = async (e) => {
    e.preventDefault();
    if (!waSendTarget || !waPhone.trim()) return;
    setBusy('wa-send');
    setWaSendStatus(null);
    setError('');
    try {
      const payload = {
        phone: waPhone.trim(),
        caption: waCaption.trim(),
      };
      if (waSendTarget.asset_id) {
        payload.asset_id = waSendTarget.asset_id;
      } else if (waSendTarget.asset_url && /^https:\/\//i.test(waSendTarget.asset_url)) {
        payload.image_url = waSendTarget.asset_url;
      }
      if (waTemplate.trim()) {
        payload.template_name = waTemplate.trim();
      }
      const res = await api.jarvisInvokeTool('send_whatsapp_media', payload);
      setWaSendStatus(res);
      if (res?.provider_accepted || res?.sent) {
        notify(`WhatsApp poster accepted by Meta (${res.delivery_status || 'sent'}).`);
      } else {
        setError(res?.error || 'WhatsApp send was not accepted by Meta.');
      }
    } catch (err) {
      setWaSendStatus({ ok: false, error: err.message });
      setError(err.message || 'Failed to send poster on WhatsApp');
    } finally {
      setBusy('');
    }
  };

  const handleResolveApproval = async (approval, decision, executePublish = false) => {
    setBusy(`app-${approval.id}`);
    try {
      await api.jarvisResolveApproval(approval.id, { decision, executePublish });
      notify(
        executePublish
          ? 'Approved & published to Instagram.'
          : `Request marked ${decision}.`
      );
      await loadAll();
      if (onDataMutated) onDataMutated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const handleCreateAgent = async (e) => {
    e.preventDefault();
    if (!newAgent.name.trim()) return;
    setBusy('create-agent');
    try {
      const res = await api.jarvisCreateAgent(newAgent);
      setFreshToken(res.credential);
      notify('New AI Agent credential minted. Copy token now — it will not be shown again.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const handleUpdateAgent = async (agent, patch) => {
    setBusy(`agent-${agent.id}`);
    try {
      await api.jarvisUpdateAgent(agent.id, patch);
      notify(`Updated ${agent.name}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const handleToggleAgentScope = (agent, scope) => {
    const current = Array.isArray(agent.scopes) ? agent.scopes : [];
    const next = current.includes(scope)
      ? current.filter((s) => s !== scope)
      : [...current, scope];
    handleUpdateAgent(agent, { scopes: next });
  };

  const handleRunRuntime = async (e) => {
    e.preventDefault();
    if (!runtimePrompt.trim()) return;
    setBusy('runtime');
    setRuntimeResult(null);
    try {
      const res = await api.jarvisRunOpenAiRuntime({ prompt: runtimePrompt });
      setRuntimeResult(res);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const memoryItems = memory
    .filter((m) => m.memory_type !== 'decision_log')
    .filter((m) => {
      if (!memSearch.trim()) return true;
      const q = memSearch.toLowerCase();
      return (
        String(m.title || '').toLowerCase().includes(q) ||
        String(m.content || '').toLowerCase().includes(q) ||
        String(m.memory_type || '').toLowerCase().includes(q)
      );
    });
  const decisionItems = memory.filter((m) => m.memory_type === 'decision_log');
  const pendingApprovalsCount = approvals.filter((a) => a.status === 'pending').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Bot className="w-5 h-5 text-[var(--accent)]" />
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              JARVIS AI Agent Hub
            </h1>
          </div>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Remote MCP Server, Scoped OAuth Controls, Persistent Client Memory, Durable Scheduler & Approval Governance
          </p>
        </div>
        <button
          onClick={loadAll}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {[
          { label: 'Active Agents', value: overview?.stats?.activeAgents ?? agents.filter((a) => a.status === 'active').length },
          { label: 'MCP Tools', value: overview?.integration?.toolsCount ?? 20 },
          { label: 'Memory Facts', value: overview?.stats?.memoryItems ?? memoryItems.length },
          { label: 'Decisions', value: overview?.stats?.decisionsLogged ?? decisionItems.length },
          { label: 'Active Jobs', value: overview?.stats?.activeJobs ?? jobs.filter((j) => j.status === 'active').length },
          { label: 'Pending Approvals', value: pendingApprovalsCount, highlight: pendingApprovalsCount > 0 },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] px-4 py-3"
          >
            <div className="text-[11px] font-medium text-[var(--text-muted)]">{kpi.label}</div>
            <div
              className={`text-xl font-semibold mt-0.5 ${
                kpi.highlight ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--text-primary)]'
              }`}
            >
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Notifications */}
      {toast && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 7 Sub-Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[var(--border-hairline)] pb-3">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition cursor-pointer ${
                active
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
              {t.id === 'approvals' && pendingApprovalsCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-400 text-black">
                  {pendingApprovalsCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: AI MEMORY */}
      {subTab === 'memory' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-3">
            <div className="flex items-center gap-2">
              <input
                value={memSearch}
                onChange={(e) => setMemSearch(e.target.value)}
                placeholder="Search client-isolated memory (facts, preferences, instructions, tasks)..."
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3.5 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>

            {memoryItems.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-muted)]">
                No memory records yet for this client. Add verified facts or approved instructions on the right.
              </div>
            ) : (
              memoryItems.map((m) => (
                <div
                  key={m.id}
                  className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[var(--text-primary)]">{m.title}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--border-hairline)] text-[var(--text-muted)]">
                          {m.memory_type}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                            m.verified ? badgeClass('approved') : badgeClass('pending')
                          }`}
                        >
                          {m.verified ? 'Verified Fact' : 'Unverified (Needs Review)'}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] mt-1.5 whitespace-pre-wrap leading-relaxed">
                        {m.content}
                      </p>
                      <div className="text-[11px] text-[var(--text-muted)] mt-2">
                        Source: {m.source || 'dashboard'} · Updated {fmtTime(m.updated_at || m.created_at)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => handleVerifyMemory(m)}
                        disabled={busy === `verify-${m.id}`}
                        className="px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        {m.verified ? 'Unverify' : 'Verify'}
                      </button>
                      <button
                        onClick={() => handleDeleteMemory(m.id)}
                        disabled={busy === `del-${m.id}`}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                        title="Delete memory"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => handleCreateMemory(e, false)}
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 space-y-3 h-fit"
          >
            <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Plus className="w-4 h-4" /> Add Business Memory
            </h3>
            <select
              value={newMem.memory_type}
              onChange={(e) => setNewMem({ ...newMem, memory_type: e.target.value })}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="fact">Verified Fact</option>
              <option value="preference">Owner Preference</option>
              <option value="approved_instruction">Approved Instruction</option>
              <option value="task">Open Task</option>
            </select>
            <input
              value={newMem.title}
              onChange={(e) => setNewMem({ ...newMem, title: e.target.value })}
              placeholder="Title (e.g., Brand Voice & WhatsApp Tone)"
              required
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <textarea
              rows={4}
              value={newMem.content}
              onChange={(e) => setNewMem({ ...newMem, content: e.target.value })}
              placeholder="Exact business rule, preference, or verified fact..."
              required
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={newMem.verified}
                onChange={(e) => setNewMem({ ...newMem, verified: e.target.checked })}
              />
              Mark as owner-verified fact
            </label>
            <button
              type="submit"
              disabled={busy === 'memory'}
              className="w-full rounded-xl bg-[var(--accent)] text-white py-2 text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              Save Memory
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: AI DECISIONS */}
      {subTab === 'decisions' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-3">
            {decisionItems.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-muted)]">
                No AI decision logs recorded yet. Decisions logged by JARVIS or external MCP agents appear here with full rationale.
              </div>
            ) : (
              decisionItems.map((d) => (
                <div
                  key={d.id}
                  className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">{d.title}</span>
                    <span className="text-[11px] text-[var(--text-muted)]">{fmtTime(d.created_at)}</span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap">{d.content}</p>
                  <div className="text-[11px] text-[var(--text-muted)]">Logged by: {d.source || 'agent'}</div>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => handleCreateMemory(e, true)}
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 space-y-3 h-fit"
          >
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Log Business Decision</h3>
            <input
              value={newDecision.title}
              onChange={(e) => setNewDecision({ ...newDecision, title: e.target.value })}
              placeholder="Decision summary"
              required
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <textarea
              rows={4}
              value={newDecision.content}
              onChange={(e) => setNewDecision({ ...newDecision, content: e.target.value })}
              placeholder="Rationale, approved constraints, and expected outcome..."
              required
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <button
              type="submit"
              disabled={busy === 'memory'}
              className="w-full rounded-xl bg-[var(--accent)] text-white py-2 text-xs font-semibold cursor-pointer"
            >
              Record Decision
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: SCHEDULED TASKS */}
      {subTab === 'tasks' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-3">
            {jobs.map((job) => (
              <div
                key={job.id}
                className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">{job.name}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${badgeClass(job.status)}`}>
                        {job.status}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--border-hairline)] text-[var(--text-muted)]">
                        {job.job_type}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] mt-1">
                      Schedule: <strong>{job.recurring ? 'Daily' : 'Once'}</strong> at{' '}
                      <strong>
                        {String(job.schedule_hour ?? 7).padStart(2, '0')}:{String(job.schedule_minute ?? 0).padStart(2, '0')}
                      </strong>{' '}
                      ({job.timezone || 'America/Edmonton'})
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-1">
                      Last run: {job.last_run_at ? `${fmtTime(job.last_run_at)} (${job.last_status || 'ok'})` : 'Not yet run'} ·
                      Retries: {job.retry_count || 0}/{job.max_retries || 3} · Duplicate guard: {job.last_run_date_local || 'ready'}
                    </div>
                    {job.last_error && (
                      <div className="text-[11px] text-rose-600 mt-1">Last error: {job.last_error}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                    <button
                      onClick={() => handleJobAction(job, 'run')}
                      disabled={busy === `job-${job.id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-medium cursor-pointer"
                      title="Manual override — run immediately"
                    >
                      <Play className="w-3 h-3" /> Run Now
                    </button>
                    {job.status === 'active' ? (
                      <button
                        onClick={() => handleJobAction(job, 'pause')}
                        disabled={busy === `job-${job.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <Pause className="w-3 h-3" /> Pause
                      </button>
                    ) : (
                      <button
                        onClick={() => handleJobAction(job, 'resume')}
                        disabled={busy === `job-${job.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <Play className="w-3 h-3" /> Resume
                      </button>
                    )}
                    <button
                      onClick={() => handleJobAction(job, 'cancel')}
                      disabled={busy === `job-${job.id}`}
                      className="px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-rose-600 text-[11px] font-medium hover:bg-rose-500/10 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleCreateJob}
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 space-y-3 h-fit"
          >
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">New Scheduled Job</h3>
            <input
              value={newJob.name}
              onChange={(e) => setNewJob({ ...newJob, name: e.target.value })}
              placeholder="Job Name (e.g., Daily 7 AM Branded Poster)"
              required
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <select
              value={newJob.job_type}
              onChange={(e) => setNewJob({ ...newJob, job_type: e.target.value })}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="daily_branded_poster">Daily Branded Poster & Caption</option>
              <option value="lead_followup">Consent-Checked Lead Follow-Up</option>
              <option value="webhook_task">Custom Webhook Automation</option>
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={newJob.run_time_local}
                onChange={(e) => setNewJob({ ...newJob, run_time_local: e.target.value })}
                placeholder="07:00"
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
              <select
                value={newJob.cadence}
                onChange={(e) => setNewJob({ ...newJob, cadence: e.target.value })}
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="once">Once</option>
              </select>
            </div>
            <input
              value={newJob.timezone}
              onChange={(e) => setNewJob({ ...newJob, timezone: e.target.value })}
              placeholder="America/Edmonton"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <input
              value={newJob.webhook_url}
              onChange={(e) => setNewJob({ ...newJob, webhook_url: e.target.value })}
              placeholder="Optional webhook callback URL"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <button
              type="submit"
              disabled={busy === 'create-job'}
              className="w-full rounded-xl bg-[var(--accent)] text-white py-2 text-xs font-semibold cursor-pointer"
            >
              Create Durable Job
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: CREATIVE STUDIO */}
      {subTab === 'creative' && (
        <div className="space-y-5">
          {waSendTarget && (
            <form
              onSubmit={handleSendPosterWhatsApp}
              className="rounded-2xl border border-[var(--accent)]/35 bg-[var(--bg-card)] p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <Send className="w-4 h-4 text-[var(--accent)]" /> Send Poster via WhatsApp (MAYA)
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Poster: <strong>{waSendTarget.title}</strong>
                    {waSendTarget.asset_id ? ` · ID: ${waSendTarget.asset_id}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setWaSendTarget(null);
                    setWaSendStatus(null);
                  }}
                  className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Close
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Pankaj Ji (Office)', phone: '+1 587-306-2221' },
                  { label: 'Pankaj Ji (Mobile)', phone: '+1 416-827-4163' },
                  { label: 'Edmonton Office', phone: '+1 780-263-2221' },
                  { label: 'Avadh Ji (Test)', phone: '+91 8878933778' },
                ].map((preset) => (
                  <button
                    key={preset.phone}
                    type="button"
                    onClick={() => setWaPhone(preset.phone)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition ${
                      waPhone === preset.phone
                        ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {preset.label}: {preset.phone}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                    Recipient WhatsApp Number
                  </label>
                  <input
                    value={waPhone}
                    onChange={(e) => setWaPhone(e.target.value)}
                    placeholder="+1 587-306-2221"
                    required
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                    Approved Media Template Name (optional — needed if outside 24h window)
                  </label>
                  <input
                    value={waTemplate}
                    onChange={(e) => setWaTemplate(e.target.value)}
                    placeholder="Leave blank if recipient messaged within 24h"
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                  Caption (signed by MAYA)
                </label>
                <textarea
                  rows={3}
                  value={waCaption}
                  onChange={(e) => setWaCaption(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                />
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap">
                <span className="text-[11px] text-[var(--text-muted)]">
                  Uploads image bytes directly to Meta Cloud API and returns real WhatsApp message_id & delivery status.
                </span>
                <button
                  type="submit"
                  disabled={busy === 'wa-send'}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  {busy === 'wa-send' ? 'Sending via Meta...' : 'Send Poster on WhatsApp'}
                </button>
              </div>

              {waSendStatus && (
                <div
                  className={`rounded-xl border px-3 py-2 text-xs ${
                    waSendStatus.provider_accepted || waSendStatus.sent
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {waSendStatus.provider_accepted || waSendStatus.sent ? (
                    <div className="space-y-0.5">
                      <div className="font-semibold">
                        Accepted by Meta WhatsApp Cloud API · Status: {waSendStatus.delivery_status || 'sent'}
                      </div>
                      {waSendStatus.message_id && (
                        <div className="font-mono text-[11px] break-all">
                          Message ID: {waSendStatus.message_id}
                        </div>
                      )}
                      {waSendStatus.db_error && (
                        <div className="text-[11px] text-amber-700 dark:text-amber-300">
                          Note: Message was accepted by Meta, but DB log returned: {waSendStatus.db_error}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-0.5">
                      <div className="font-semibold">
                        Not sent ({waSendStatus.code || waSendStatus.delivery_status || 'blocked'})
                      </div>
                      <div>{waSendStatus.error || 'Meta did not accept the message.'}</div>
                    </div>
                  )}
                </div>
              )}
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {creatives.length === 0 ? (
                <div className="sm:col-span-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-muted)]">
                  No posters or creative assets yet. Generate a branded poster on the right, use Poster Studio, or run the Daily 7 AM Poster job.
                </div>
              ) : (
                creatives.map((c) => {
                  const sourceKind = c.source_kind || c.source;
                  const sourceLabel =
                    sourceKind === 'poster_studio'
                      ? 'Poster Studio'
                      : sourceKind === 'private_asset'
                        ? 'Agent Upload'
                        : 'Creative Draft';
                  return (
                    <div
                      key={c.id}
                      className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] overflow-hidden flex flex-col"
                    >
                      {c.asset_url ? (
                        <a
                          href={c.asset_url}
                          target="_blank"
                          rel="noreferrer"
                          className="block relative group"
                          title="Open full poster image"
                        >
                          <img
                            src={c.asset_url}
                            alt={c.title}
                            className="w-full h-56 object-cover bg-[var(--bg-subtle)]"
                          />
                        </a>
                      ) : (
                        <div className="w-full h-36 bg-[var(--bg-subtle)] flex items-center justify-center text-xs text-[var(--text-muted)]">
                          {c.draft_type || 'poster'}
                        </div>
                      )}
                      <div className="p-4 space-y-2 flex-1 flex flex-col">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--text-primary)] leading-snug">
                            {c.title}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${badgeClass(c.status)}`}>
                            {c.status}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                            {sourceLabel}
                          </span>
                          {c.asset_id && (
                            <button
                              type="button"
                              onClick={() => copyText(`asset-${c.id}`, c.asset_id)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                              title="Copy Asset ID"
                            >
                              <span>{c.asset_id}</span>
                              {copiedKey === `asset-${c.id}` ? (
                                <Check className="w-2.5 h-2.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-2.5 h-2.5" />
                              )}
                            </button>
                          )}
                        </div>

                        {(c.body || c.caption) && (
                          <p className="text-xs text-[var(--text-secondary)] line-clamp-3 whitespace-pre-wrap">
                            {c.body || c.caption}
                          </p>
                        )}
                        {c.hashtags && (
                          <p className="text-[11px] text-[var(--accent)] line-clamp-2">{c.hashtags}</p>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-2 mt-auto border-t border-[var(--border-hairline)]">
                          <span className="text-[10px] text-[var(--text-muted)]">
                            {fmtTime(c.created_at)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {c.asset_url && (
                              <a
                                href={c.asset_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                              >
                                <ExternalLink className="w-3 h-3" /> Open
                              </a>
                            )}
                            {(c.asset_id || c.asset_url) && (
                              <button
                                type="button"
                                onClick={() => openWaSend(c)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-medium hover:bg-emerald-700 cursor-pointer"
                              >
                                <Send className="w-3 h-3" /> WhatsApp
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <form
              onSubmit={handleGeneratePoster}
              className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 space-y-3 h-fit"
            >
              <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--accent)]" /> Generate Branded Poster
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Uses Meta Muse Image / OpenAI / Gemini pipeline, stores in private asset storage, and queues an Owner Approval request before publishing.
              </p>
              <input
                value={posterPrompt.occasion}
                onChange={(e) => setPosterPrompt({ ...posterPrompt, occasion: e.target.value })}
                placeholder="Occasion / Campaign Theme"
                required
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
              <input
                value={posterPrompt.headline}
                onChange={(e) => setPosterPrompt({ ...posterPrompt, headline: e.target.value })}
                placeholder="Poster Headline"
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
              <input
                value={posterPrompt.subheadline}
                onChange={(e) => setPosterPrompt({ ...posterPrompt, subheadline: e.target.value })}
                placeholder="Subheadline / CTA"
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
              <button
                type="submit"
                disabled={busy === 'gen-poster'}
                className="w-full rounded-xl bg-[var(--accent)] text-white py-2 text-xs font-semibold cursor-pointer"
              >
                {busy === 'gen-poster' ? 'Generating Poster...' : 'Generate & Queue Approval'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 5: APPROVALS */}
      {subTab === 'approvals' && (
        <div className="space-y-3">
          {approvals.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-muted)]">
              No approval requests yet. Publishing, spending, destructive actions, and daily posters will appear here for explicit owner sign-off.
            </div>
          ) : (
            approvals.map((a) => (
              <div
                key={a.id}
                className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
              >
                <div className="space-y-1.5 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">{a.title}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${badgeClass(a.status)}`}>
                      {a.status}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--border-hairline)] text-[var(--text-muted)]">
                      {a.action_type}
                    </span>
                  </div>
                  {a.summary && <p className="text-xs text-[var(--text-secondary)]">{a.summary}</p>}
                  {a.payload?.imageUrl && (
                    <img
                      src={a.payload.imageUrl}
                      alt={a.title}
                      className="w-40 h-40 object-cover rounded-xl border border-[var(--border-hairline)] mt-2"
                    />
                  )}
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Requested by: {a.requested_by} · {fmtTime(a.created_at)}
                    {a.reviewed_by ? ` · Reviewed by ${a.reviewed_by}` : ''}
                  </div>
                </div>

                {a.status === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      onClick={() => handleResolveApproval(a, 'approved', false)}
                      disabled={busy === `app-${a.id}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    {a.action_type === 'creative_publish' && (
                      <button
                        onClick={() => handleResolveApproval(a, 'approved', true)}
                        disabled={busy === `app-${a.id}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
                      >
                        Approve & Publish IG
                      </button>
                    )}
                    <button
                      onClick={() => handleResolveApproval(a, 'rejected', false)}
                      disabled={busy === `app-${a.id}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-500/30 text-rose-600 text-xs font-medium hover:bg-rose-500/10 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 6: ACTIVITY LOGS */}
      {subTab === 'logs' && (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)]">
                <th className="py-3 px-4 font-semibold">Time</th>
                <th className="py-3 px-4 font-semibold">Actor / Role</th>
                <th className="py-3 px-4 font-semibold">Channel</th>
                <th className="py-3 px-4 font-semibold">Tool & Scope</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold">Summary</th>
              </tr>
            </thead>
            <tbody>
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[var(--text-muted)]">
                    No audit log entries yet.
                  </td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l.id} className="border-b border-[var(--border-hairline)] last:border-0">
                    <td className="py-2.5 px-4 whitespace-nowrap text-[var(--text-muted)]">{fmtTime(l.created_at)}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className="font-medium text-[var(--text-primary)]">{l.actor}</span>{' '}
                      <span className="text-[10px] text-[var(--text-muted)]">({l.actor_role})</span>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-[var(--text-secondary)]">{l.channel}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap font-mono text-[11px] text-[var(--text-primary)]">
                      {l.tool_name} <span className="text-[var(--text-muted)]">[{l.scope_required}]</span>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${badgeClass(l.status)}`}>
                        {l.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-[var(--text-secondary)]">{l.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 7: INTEGRATION SETTINGS */}
      {subTab === 'settings' && (
        <div className="space-y-6">
          {/* Endpoint & OAuth Discovery Card */}
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Remote MCP & OAuth 2.0 Endpoints (Streamable HTTP)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[
                { key: 'mcp', label: 'MCP Endpoint URL (for ChatGPT / OpenAI Agents)', value: overview?.integration?.mcpEndpointUrl || `${window.location.origin}/api/mcp` },
                { key: 'oauth', label: 'OAuth Protected Resource Metadata', value: overview?.integration?.oauthDiscoveryUrl || `${window.location.origin}/.well-known/oauth-protected-resource` },
                { key: 'as', label: 'OAuth Authorization Server Metadata', value: overview?.integration?.oauthAuthorizationServerUrl || `${window.location.origin}/.well-known/oauth-authorization-server` },
                { key: 'rest', label: 'JARVIS Secured REST API Base', value: overview?.integration?.restApiBaseUrl || `${window.location.origin}/api/jarvis` },
              ].map((row) => (
                <div key={row.key} className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3">
                  <div className="text-[11px] font-medium text-[var(--text-muted)]">{row.label}</div>
                  <div className="flex items-center justify-between gap-2 mt-1">
                    <code className="text-xs text-[var(--text-primary)] break-all">{row.value}</code>
                    <button
                      onClick={() => copyText(row.key, row.value)}
                      className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer shrink-0"
                      title="Copy URL"
                    >
                      {copiedKey === row.key ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Agent Credentials + Mint Form */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 space-y-3">
              <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <KeyRound className="w-4 h-4" /> Authorized AI Agent Roles & Kill-Switch Controls
              </h3>

              {freshToken && (
                <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
                  <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                    One-Time Access Token for "{freshToken.name}" (copy now — stored SHA-256 hashed only):
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-[11px] bg-black/10 dark:bg-white/10 rounded-lg px-2.5 py-1.5 break-all">
                      {freshToken.access_token}
                    </code>
                    <button
                      onClick={() => copyText('fresh-token', freshToken.access_token)}
                      className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
                    >
                      {copiedKey === 'fresh-token' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              )}

              {agents.length === 0 ? (
                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 text-xs text-[var(--text-muted)]">
                  No AI Agent credentials minted yet. Create one on the right or connect via OAuth from ChatGPT.
                </div>
              ) : (
                agents.map((ag) => (
                  <div
                    key={ag.id}
                    className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-[var(--text-primary)]">{ag.name}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${badgeClass(ag.status)}`}>
                            {ag.status}
                          </span>
                          <span className="text-[11px] font-mono text-[var(--text-muted)]">{ag.oauth_client_id || ag.id}</span>
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-1">
                          Role: {ag.role} · Last used: {fmtTime(ag.last_used_at)} · Created: {fmtTime(ag.created_at)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {ag.status === 'active' && (
                          <button
                            onClick={() => handleUpdateAgent(ag, { status: 'paused' })}
                            disabled={busy === `agent-${ag.id}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[11px] font-medium cursor-pointer"
                          >
                            <Pause className="w-3 h-3" /> Pause
                          </button>
                        )}
                        {ag.status === 'paused' && (
                          <button
                            onClick={() => handleUpdateAgent(ag, { status: 'active' })}
                            disabled={busy === `agent-${ag.id}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-medium cursor-pointer"
                          >
                            <Play className="w-3 h-3" /> Resume
                          </button>
                        )}
                        {ag.status !== 'revoked' && (
                          <button
                            onClick={() => handleUpdateAgent(ag, { status: 'revoked' })}
                            disabled={busy === `agent-${ag.id}`}
                            className="px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-rose-600 text-[11px] font-medium hover:bg-rose-500/10 cursor-pointer"
                          >
                            Revoke Access
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Scope Toggles */}
                    <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-[var(--border-hairline)]">
                      <span className="text-[11px] text-[var(--text-muted)]">Server-enforced scopes:</span>
                      {['read', 'write', 'schedule'].map((sc) => {
                        const enabled = (ag.scopes || []).includes(sc);
                        return (
                          <button
                            key={sc}
                            disabled={ag.status === 'revoked' || busy === `agent-${ag.id}`}
                            onClick={() => handleToggleAgentScope(ag, sc)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
                              enabled
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/30'
                                : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-hairline)]'
                            }`}
                          >
                            {enabled ? '✓ ' : '+ '}
                            {sc}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={handleCreateAgent}
              className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 space-y-3 h-fit"
            >
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Mint AI Agent Credential</h3>
              <input
                value={newAgent.name}
                onChange={(e) => setNewAgent({ ...newAgent, name: e.target.value })}
                placeholder="Agent Label"
                required
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
              <div className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                {['read', 'write', 'schedule'].map((sc) => (
                  <label key={sc} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={newAgent.scopes.includes(sc)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...newAgent.scopes, sc]
                          : newAgent.scopes.filter((x) => x !== sc);
                        setNewAgent({ ...newAgent, scopes: next });
                      }}
                    />
                    Allow <strong className="capitalize">{sc}</strong> scope
                  </label>
                ))}
              </div>
              <button
                type="submit"
                disabled={busy === 'create-agent'}
                className="w-full rounded-xl bg-[var(--accent)] text-white py-2 text-xs font-semibold cursor-pointer"
              >
                Create Scoped Token
              </button>
            </form>
          </div>

          {/* Independent JARVIS OpenAI Runtime Manual Override Box */}
          <form
            onSubmit={handleRunRuntime}
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Independent JARVIS Runtime (OpenAI Responses API)
              </h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                  overview?.integration?.openAiRuntimeConfigured ? badgeClass('active') : badgeClass('pending')
                }`}
              >
                {overview?.integration?.openAiRuntimeConfigured ? 'OPENAI_API_KEY Ready' : 'Set OPENAI_API_KEY to enable'}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={runtimePrompt}
                onChange={(e) => setRuntimePrompt(e.target.value)}
                placeholder="Ask JARVIS to inspect CRM leads, summarize memory, or draft a social post..."
                className="flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs text-[var(--text-primary)]"
              />
              <button
                type="submit"
                disabled={busy === 'runtime'}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold cursor-pointer"
              >
                {busy === 'runtime' ? 'Running...' : 'Run Agent'}
              </button>
            </div>
            {runtimeResult && (
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-primary)] whitespace-pre-wrap">
                {runtimeResult.reply}
                {runtimeResult.toolCalls?.length > 0 && (
                  <div className="text-[11px] text-[var(--text-muted)] mt-2">
                    Tools invoked: {runtimeResult.toolCalls.map((t) => t.name).join(', ')}
                  </div>
                )}
              </div>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
