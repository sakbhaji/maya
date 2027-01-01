import React, { useCallback, useEffect, useState } from 'react';
import {
  Mail,
  Calendar,
  Users,
  HardDrive,
  FileSpreadsheet,
  CheckSquare,
  Megaphone,
  BarChart3,
  RefreshCw,
  Plus,
  Trash2,
  ChevronDown,
  ChevronUp,
  Sparkles,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { LineChart, Line, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { api } from '../api';

function MiniStatus({ status }) {
  const s = String(status || 'disconnected').toLowerCase();
  const cls =
    s === 'connected'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : s === 'pending'
      ? 'bg-orange-500/15 text-orange-300 border-orange-500/30'
      : s === 'error'
      ? 'bg-red-500/15 text-red-300 border-red-500/30'
      : 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30';
  const dot =
    s === 'connected'
      ? 'bg-emerald-400'
      : s === 'pending'
      ? 'bg-orange-400'
      : s === 'error'
      ? 'bg-red-400'
      : 'bg-zinc-400';

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      {s === 'connected' ? 'Live' : s === 'pending' ? 'Pending' : s === 'error' ? 'Error' : 'Disconnected'}
    </span>
  );
}

export function GoogleWorkspaceSection({ onAskAI }) {
  const [overview, setOverview] = useState(null);
  const [selectedAccount, setSelectedAccount] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState({});
  const [notice, setNotice] = useState(null);
  const [cleaningPromo, setCleaningPromo] = useState(false);

  const loadOverview = useCallback(async (acct = '') => {
    setRefreshing(true);
    try {
      const res = await api.getGoogleOverview(acct);
      setOverview(res);
      if (res?.activeAccount?.email && !acct) {
        initializedAccountRef.current = res.activeAccount.email;
        setSelectedAccount(res.activeAccount.email);
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const initializedAccountRef = React.useRef('');
  useEffect(() => {
    if (selectedAccount && initializedAccountRef.current === selectedAccount) {
      initializedAccountRef.current = '';
      return;
    }
    loadOverview(selectedAccount);
  }, [loadOverview, selectedAccount]);

  // Show OAuth callback banner if redirected back from Google
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const connectedEmail = params.get('google_connected');
    const googleError = params.get('google_error');
    if (connectedEmail) {
      setNotice({ type: 'success', text: `Connected Google Workspace account: ${connectedEmail}` });
      window.history.replaceState({}, '', window.location.pathname);
    } else if (googleError) {
      setNotice({ type: 'error', text: `Google connection error: ${googleError}` });
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const toggleExpand = (key) => setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));

  const handleConnectGoogle = async () => {
    try {
      const { url } = await api.getGoogleAuthUrl();
      if (url) window.location.href = url;
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const handleApprovePromoCleanup = async () => {
    const count = overview?.services?.gmail?.cleanupCount || 0;
    if (!window.confirm(`Approve deleting ${count} promotional/unnecessary emails (moving to Trash)?`)) return;
    setCleaningPromo(true);
    try {
      const res = await api.googleGmailAction({
        accountEmail: selectedAccount,
        action: 'bulk_cleanup_promotions',
        messageIds: overview?.services?.gmail?.cleanupMessageIds || [],
        approvedByClient: true,
      });
      setNotice({ type: 'success', text: res.message || `Cleaned up ${res.trashedCount} emails.` });
      await loadOverview(selectedAccount);
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setCleaningPromo(false);
    }
  };

  const handleCompleteTask = async (task) => {
    try {
      await api.googleTasksAction({
        accountEmail: selectedAccount,
        action: 'complete',
        taskListId: task.taskListId || '@default',
        taskId: task.id,
      });
      setNotice({ type: 'success', text: `Completed task: ${task.title}` });
      await loadOverview(selectedAccount);
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const services = overview?.services || {};
  const gmail = services.gmail || {};
  const calendar = services.calendar || {};
  const contacts = services.contacts || {};
  const drive = services.drive || {};
  const sheets = services.sheets || {};
  const tasks = services.tasks || {};
  const ads = services.ads || {};
  const analytics = services.analytics || {};

  return (
    <section className="glass-panel rounded-[24px] p-5 sm:p-6 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-purple-400" />
            6. Google Workspace & Growth Hub
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Compact live overview of Gmail, Calendar, Contacts, Drive, Sheets, Tasks, Google Ads & Analytics
            {overview?.syncedAt ? ` • Updated ${new Date(overview.syncedAt).toLocaleTimeString()}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {overview?.accounts?.length > 0 && (
            <select
              value={selectedAccount}
              onChange={(e) => setSelectedAccount(e.target.value)}
              className="bg-black/40 border border-white/10 rounded-full px-3 py-1.5 text-xs text-zinc-200 focus:outline-none"
            >
              {overview.accounts.map((acc) => (
                <option key={acc.email} value={acc.email}>
                  {acc.email}
                </option>
              ))}
            </select>
          )}

          <button
            onClick={handleConnectGoogle}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-blue-500/20 hover:bg-blue-500/30 border border-blue-500/35 text-blue-200 text-xs font-medium transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {overview?.connected ? 'Add Account' : 'Connect Google Account'}
          </button>

          <button
            onClick={() => loadOverview(selectedAccount)}
            disabled={refreshing}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-zinc-300 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Sync
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-xl px-3.5 py-2 text-xs border flex items-center justify-between ${
            notice.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="underline ml-3 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="py-8 text-center text-xs text-zinc-400">Checking Google Workspace status...</div>
      ) : !overview?.connected ? (
        <div className="rounded-2xl bg-white/[0.02] border border-white/[0.08] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-medium text-white">Google Workspace Not Connected Yet</div>
            <div className="text-xs text-zinc-400 max-w-2xl">
              {overview?.message ||
                overview?.error ||
                'Connect one or more Google accounts using GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET to view real Gmail, Calendar, Contacts, Drive, Sheets, Tasks, Google Ads, and GA4 data.'}
            </div>
          </div>
          <button
            onClick={handleConnectGoogle}
            className="px-4 py-2 rounded-full bg-gradient-to-r from-blue-500 to-emerald-500 text-white text-xs font-semibold hover:brightness-110 transition cursor-pointer"
          >
            Authorize Google Workspace
          </button>
        </div>
      ) : (
        <>
          {/* CALM GMAIL BANNER — Important Emails Only + Approval-Gated Promo Cleanup */}
          <div className="rounded-2xl bg-purple-500/[0.06] border border-purple-500/25 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Mail className="w-4 h-4 text-purple-300 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-white">Calm Gmail Triage (Background Monitored)</div>
                  <div className="text-xs text-zinc-300 mt-0.5">{gmail.calmSummary}</div>
                </div>
              </div>
              {Number(gmail.cleanupCount || 0) > 0 && (
                <button
                  onClick={handleApprovePromoCleanup}
                  disabled={cleaningPromo}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/35 text-orange-200 text-xs font-medium transition cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {cleaningPromo ? 'Cleaning...' : `Approve & Delete ${gmail.cleanupCount} Promo Emails`}
                </button>
              )}
            </div>

            {Array.isArray(gmail.importantEmails) && gmail.importantEmails.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                {gmail.importantEmails.slice(0, 4).map((em) => (
                  <div
                    key={em.id}
                    className="rounded-xl bg-black/35 border border-orange-500/20 px-3 py-2 flex items-start justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">{em.subject}</div>
                      <div className="text-[11px] text-orange-300/90 truncate">{em.from}</div>
                      <div className="text-[11px] text-zinc-400 line-clamp-1 mt-0.5">{em.snippet}</div>
                    </div>
                    <button
                      onClick={() =>
                        onAskAI(`Read and draft a reply to important email "${em.subject}" from ${em.from} (ID: ${em.id}).`)
                      }
                      className="shrink-0 text-[10px] px-2 py-1 rounded-lg bg-purple-500/20 text-purple-200 hover:bg-purple-500/30 cursor-pointer"
                    >
                      Reply
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 8 COMPACT EXPANDABLE KPI CARDS */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {/* 1. Gmail */}
            <div className="rounded-2xl bg-white/[0.025] border border-white/[0.07] p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-orange-400" /> Gmail
                  </span>
                  <MiniStatus status={gmail.status} />
                </div>
                <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">Important</div>
                    <div className="text-lg font-bold text-red-400 tabular-nums">{gmail.importantCount ?? 0}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">Unread</div>
                    <div className="text-lg font-bold text-white tabular-nums">{gmail.unreadCount ?? 0}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">Enquiries</div>
                    <div className="font-semibold text-orange-300 tabular-nums">{gmail.customerEnquiries ?? 0}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">Cleanup Ready</div>
                    <div className="font-semibold text-purple-300 tabular-nums">{gmail.cleanupCount ?? 0}</div>
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Google Calendar */}
            <div className="rounded-2xl bg-white/[0.025] border border-white/[0.07] p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-blue-400" /> Calendar
                  </span>
                  <MiniStatus status={calendar.status} />
                </div>
                <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">Today</div>
                    <div className="text-lg font-bold text-blue-400 tabular-nums">{calendar.todayCount ?? 0}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">Next 7 Days</div>
                    <div className="text-lg font-bold text-white tabular-nums">{calendar.upcomingCount ?? 0}</div>
                  </div>
                </div>
                <div className="text-[11px] text-zinc-400 mt-2 truncate">
                  {calendar.nextMeeting
                    ? `Next: ${calendar.nextMeeting.summary} (${calendar.nextMeeting.minutesUntil}m)`
                    : 'No upcoming meetings scheduled'}
                </div>
              </div>
              <button
                onClick={() => toggleExpand('calendar')}
                className="mt-2.5 text-[11px] text-blue-300 hover:text-blue-200 inline-flex items-center gap-1 cursor-pointer"
              >
                {expanded.calendar ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                {expanded.calendar ? 'Hide slots & events' : 'View slots & events'}
              </button>
              {expanded.calendar && (
                <div className="mt-2 pt-2 border-t border-white/[0.06] space-y-1.5 text-[11px]">
                  {(calendar.events || []).slice(0, 4).map((ev) => (
                    <div key={ev.id} className="text-zinc-300 truncate">
                      • {ev.summary}
                    </div>
                  ))}
                  {calendar.availableSlots?.length > 0 && (
                    <div className="text-emerald-300 pt-1">
                      Free today: {calendar.availableSlots.slice(0, 2).join(', ')}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 3. Google Contacts */}
            <div className="rounded-2xl bg-white/[0.025] border border-white/[0.07] p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-400" /> Contacts
                  </span>
                  <MiniStatus status={contacts.status} />
                </div>
                <div className="grid grid-cols-3 gap-2 mt-3 text-xs">
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">Total</div>
                    <div className="text-lg font-bold text-white tabular-nums">{contacts.totalContacts ?? 0}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">New 30d</div>
                    <div className="text-lg font-bold text-emerald-400 tabular-nums">{contacts.newCustomerContacts ?? 0}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">Dupes</div>
                    <div className="text-lg font-bold text-orange-400 tabular-nums">{contacts.duplicateCount ?? 0}</div>
                  </div>
                </div>
              </div>
              <button
                onClick={() => toggleExpand('contacts')}
                className="mt-2.5 text-[11px] text-emerald-300 hover:text-emerald-200 inline-flex items-center gap-1 cursor-pointer"
              >
                {expanded.contacts ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                {expanded.contacts ? 'Hide recent' : 'Recent contacts'}
              </button>
              {expanded.contacts && (
                <div className="mt-2 pt-2 border-t border-white/[0.06] space-y-1 text-[11px] text-zinc-300">
                  {(contacts.recentContacts || []).slice(0, 4).map((c) => (
                    <div key={c.resourceName || c.name} className="truncate">
                      • {c.name} {c.phone ? `(${c.phone})` : ''}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 4. Google Drive */}
            <div className="rounded-2xl bg-white/[0.025] border border-white/[0.07] p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <HardDrive className="w-3.5 h-3.5 text-blue-400" /> Drive
                  </span>
                  <MiniStatus status={drive.status} />
                </div>
                <div className="mt-3 space-y-1.5 text-xs">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-zinc-400">Storage Used</span>
                    <span className="text-white font-semibold tabular-nums">
                      {drive.storageUsedGb ?? 0} / {drive.storageLimitGb ?? 15} GB
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        (drive.storagePercent || 0) > 85 ? 'bg-red-400' : 'bg-blue-400'
                      }`}
                      style={{ width: `${Math.min(100, drive.storagePercent || 0)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] pt-1">
                    <span className="text-zinc-400">Folders: <strong className="text-white">{drive.totalFolders ?? 0}</strong></span>
                    <span className="text-orange-300">Large/Dup: <strong>{drive.largeOrDuplicateCount ?? 0}</strong></span>
                  </div>
                </div>
              </div>
              <button
                onClick={() => toggleExpand('drive')}
                className="mt-2.5 text-[11px] text-blue-300 hover:text-blue-200 inline-flex items-center gap-1 cursor-pointer"
              >
                {expanded.drive ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                {expanded.drive ? 'Hide docs' : 'Recent docs'}
              </button>
              {expanded.drive && (
                <div className="mt-2 pt-2 border-t border-white/[0.06] space-y-1 text-[11px]">
                  {(drive.recentDocuments || []).slice(0, 4).map((d) => (
                    <a
                      key={d.id}
                      href={d.webViewLink}
                      target="_blank"
                      rel="noreferrer"
                      className="block text-zinc-300 hover:text-lime-300 truncate"
                    >
                      • {d.name}
                    </a>
                  ))}
                </div>
              )}
            </div>

            {/* 5. Google Sheets */}
            <div className="rounded-2xl bg-white/[0.025] border border-white/[0.07] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" /> Sheets
                </span>
                <MiniStatus status={sheets.status} />
              </div>
              <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
                <div>
                  <div className="text-[10px] text-zinc-500 uppercase">Spreadsheets</div>
                  <div className="text-lg font-bold text-emerald-400 tabular-nums">
                    {sheets.connectedSpreadsheetsCount ?? 0}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-zinc-500 uppercase">CRM Leads</div>
                  <div className="text-lg font-bold text-white tabular-nums">{sheets.totalLeadsRecords ?? 0}</div>
                </div>
              </div>
              <div className="text-[11px] text-zinc-400 mt-2">
                Failed syncs: <span className={sheets.failedSyncs > 0 ? 'text-red-400 font-semibold' : 'text-emerald-400'}>{sheets.failedSyncs ?? 0}</span>
              </div>
            </div>

            {/* 6. Google Tasks */}
            <div className="rounded-2xl bg-white/[0.025] border border-white/[0.07] p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <CheckSquare className="w-3.5 h-3.5 text-orange-400" /> Tasks
                  </span>
                  <MiniStatus status={tasks.status} />
                </div>
                <div className="grid grid-cols-3 gap-2 mt-3 text-xs">
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">Overdue</div>
                    <div className="text-lg font-bold text-red-400 tabular-nums">{tasks.overdueCount ?? 0}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">Today</div>
                    <div className="text-lg font-bold text-orange-300 tabular-nums">{tasks.todayCount ?? 0}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">Done</div>
                    <div className="text-lg font-bold text-emerald-400 tabular-nums">{tasks.completedCount ?? 0}</div>
                  </div>
                </div>
              </div>
              {(tasks.items || []).length > 0 && (
                <div className="mt-2 pt-2 border-t border-white/[0.06] space-y-1">
                  {tasks.items.slice(0, 2).map((t) => (
                    <div key={t.id} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className={`truncate ${t.overdue ? 'text-red-300' : 'text-zinc-300'}`}>{t.title}</span>
                      <button
                        onClick={() => handleCompleteTask(t)}
                        className="text-emerald-400 hover:text-emerald-300 shrink-0 cursor-pointer"
                        title="Mark Complete"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 7. Google Ads */}
            <div className="rounded-2xl bg-white/[0.025] border border-white/[0.07] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Megaphone className="w-3.5 h-3.5 text-purple-400" /> Google Ads
                </span>
                <MiniStatus status={ads.status} />
              </div>
              {ads.status === 'connected' ? (
                <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">Spend (30d)</div>
                    <div className="text-lg font-bold text-white tabular-nums">${ads.totalSpend ?? 0}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase">Conversions</div>
                    <div className="text-lg font-bold text-emerald-400 tabular-nums">{ads.conversions ?? 0}</div>
                  </div>
                  <div className="text-[11px] text-zinc-400">Clicks: <strong className="text-blue-300">{ads.clicks ?? 0}</strong></div>
                  <div className="text-[11px] text-zinc-400">CPA: <strong className="text-purple-300">${ads.costPerConversion ?? 0}</strong></div>
                </div>
              ) : (
                <div className="text-[11px] text-zinc-400 mt-3 flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-orange-400 shrink-0 mt-0.5" />
                  <span>{ads.message || ads.error || 'Pending Google Ads Developer Token & Customer ID.'}</span>
                </div>
              )}
            </div>

            {/* 8. Google Analytics (GA4) */}
            <div className="rounded-2xl bg-white/[0.025] border border-white/[0.07] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-blue-400" /> Analytics (GA4)
                </span>
                <MiniStatus status={analytics.status} />
              </div>
              {analytics.status === 'connected' ? (
                <>
                  <div className="grid grid-cols-2 gap-2 mt-2.5 text-xs">
                    <div>
                      <div className="text-[10px] text-zinc-500 uppercase">Visitors (14d)</div>
                      <div className="text-lg font-bold text-white tabular-nums">{analytics.visitors ?? 0}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-zinc-500 uppercase">Engagement</div>
                      <div className="text-lg font-bold text-emerald-400 tabular-nums">{analytics.engagementRate ?? 0}%</div>
                    </div>
                  </div>
                  {analytics.dailyTrend?.length > 0 && (
                    <div className="h-[54px] w-full mt-2">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={analytics.dailyTrend}>
                          <XAxis dataKey="date" hide />
                          <Tooltip
                            contentStyle={{ background: '#070d0a', border: '1px solid rgba(255,255,255,0.12)', fontSize: 11 }}
                          />
                          <Line type="monotone" dataKey="visitors" stroke="#3b82f6" strokeWidth={2} dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </>
              ) : (
                <div className="text-[11px] text-zinc-400 mt-3 flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-orange-400 shrink-0 mt-0.5" />
                  <span>{analytics.message || analytics.error || 'Pending GA4_PROPERTY_ID.'}</span>
                </div>
              )}
            </div>
          </div>

          {/* Natural Language JARVIS Quick Commands */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {[
              "Tell me today's important emails",
              'Find unnecessary emails I can delete',
              'What meetings do I have tomorrow?',
              'Summarize my entire business today',
            ].map((cmd) => (
              <button
                key={cmd}
                onClick={() => onAskAI(cmd)}
                className="px-3 py-1.5 rounded-full bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/25 text-[11px] text-purple-200 transition cursor-pointer"
              >
                &ldquo;{cmd}&rdquo;
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
