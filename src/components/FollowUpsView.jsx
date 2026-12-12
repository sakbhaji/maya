import React, { useEffect, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Mail,
  MessageCircle,
  PhoneCall,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../api';

const FILTERS = ['All', 'Pending', 'Sent', 'Completed', 'Cancelled'];

function defaultDateTimeLocal() {
  const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function ChannelBadge({ channel }) {
  if (channel === 'Call') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
        <PhoneCall className="w-3 h-3" /> AI Call
      </span>
    );
  }
  if (channel === 'Email') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-400/30">
        <Mail className="w-3 h-3" /> Email
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
      <MessageCircle className="w-3 h-3" /> WhatsApp
    </span>
  );
}

function StatusBadge({ status }) {
  const styles = {
    Pending: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    Sent: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
    Completed: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    Cancelled: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
        styles[status] || styles.Pending
      }`}
    >
      {status}
    </span>
  );
}

export function FollowUpsView({ onAskAI }) {
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({ total: 0, pending: 0, dueToday: 0, sent: 0, completed: 0 });
  const [filter, setFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    client_name: '',
    phone: '',
    channel: 'WhatsApp',
    scheduled_for: defaultDateTimeLocal(),
    message_draft: '',
  });

  const load = async (activeFilter = filter) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getFollowUps(activeFilter === 'All' ? {} : { status: activeFilter });
      setItems(res.items || []);
      if (res.counts) setCounts(res.counts);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(filter);
  }, [filter]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.client_name.trim()) return;
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      const isoDate = form.scheduled_for ? new Date(form.scheduled_for).toISOString() : undefined;
      await api.createFollowUp({
        client_name: form.client_name.trim(),
        phone: form.phone.trim(),
        channel: form.channel,
        scheduled_for: isoDate,
        message_draft: form.message_draft.trim(),
      });
      setShowModal(false);
      setForm({
        client_name: '',
        phone: '',
        channel: 'WhatsApp',
        scheduled_for: defaultDateTimeLocal(),
        message_draft: '',
      });
      setFeedback('Follow-up successfully scheduled in Supabase!');
      await load(filter);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id, status) => {
    setBusyId(id);
    setError('');
    setFeedback('');
    try {
      await api.updateFollowUp(id, { status });
      setFeedback(`Follow-up marked as ${status}.`);
      await load(filter);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  };

  const handleExecute = async (item) => {
    setBusyId(item.id);
    setError('');
    setFeedback('');
    try {
      const res = await api.executeFollowUp(item.id);
      setFeedback(res.message || 'Follow-up triggered!');
      await load(filter);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="glass-panel rounded-[26px] p-6 sm:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white flex items-center gap-2.5">
            <CalendarClock className="w-6 h-6 text-lime-300" />
            Follow-ups Scheduler
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            Client aur MAYA dono yahan WhatsApp, AI Call, aur Email follow-ups schedule aur trigger kar sakte hain.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onAskAI && (
            <button
              onClick={() =>
                onAskAI(
                  'Maya, aaj ke pending follow-ups dikhao aur mere Hot leads ke liye next follow-up plan suggest karo.'
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.04] border border-emerald-400/25 hover:border-emerald-400/50 text-xs font-medium text-lime-200 transition cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-lime-300" />
              Ask MAYA to Schedule
            </button>
          )}

          <button
            onClick={() => load(filter)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.04] border border-white/[0.1] hover:border-emerald-400/40 text-xs font-medium text-zinc-200 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-lime-300 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            onClick={() => setShowModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 text-xs font-semibold shadow-[0_0_20px_rgba(74,222,128,0.3)] hover:brightness-110 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Schedule Follow-up
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[
          { label: 'Pending Follow-ups', value: counts.pending, accent: 'text-amber-300' },
          { label: 'Due Today / Overdue', value: counts.dueToday, accent: 'text-lime-300' },
          { label: 'Triggered / Sent', value: counts.sent, accent: 'text-sky-300' },
          { label: 'Completed', value: counts.completed, accent: 'text-emerald-300' },
        ].map((kpi) => (
          <div key={kpi.label} className="glass-card rounded-2xl p-4">
            <div className="text-[11px] text-zinc-400">{kpi.label}</div>
            <div className={`font-display text-2xl font-bold mt-1 ${kpi.accent}`}>{kpi.value}</div>
          </div>
        ))}
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
              filter === f
                ? 'emerald-glow-border bg-emerald-950/60 text-white'
                : 'bg-white/[0.03] border border-white/[0.08] text-zinc-400 hover:text-white'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {feedback && (
        <div className="px-4 py-3 rounded-2xl bg-emerald-500/10 border border-emerald-400/30 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      {error && (
        <div className="px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Follow-up Cards */}
      {loading ? (
        <div className="py-12 text-center text-xs text-zinc-400">Loading scheduled follow-ups...</div>
      ) : items.length === 0 ? (
        <div className="glass-card rounded-2xl p-10 text-center space-y-3">
          <CalendarClock className="w-8 h-8 text-emerald-400/60 mx-auto" />
          <div className="text-sm font-medium text-white">Koi follow-up scheduled nahi hai</div>
          <p className="text-xs text-zinc-400 max-w-md mx-auto">
            Upar <strong>Schedule Follow-up</strong> button se naya follow-up add karein, ya MAYA chat me bol dein:
            &ldquo;Kal subah 11 baje Harpreet ka WhatsApp follow-up schedule kar do.&rdquo;
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((item) => {
            const isBusy = busyId === item.id;
            return (
              <div
                key={item.id}
                className="glass-card glass-card-hover rounded-[20px] p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="font-display font-semibold text-base text-white">{item.client_name}</h2>
                      <div className="text-xs text-zinc-400 mt-0.5">{item.phone || 'No phone number'}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <ChannelBadge channel={item.channel} />
                      <StatusBadge status={item.status} />
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-xs text-lime-300/90">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{formatDateTime(item.scheduled_for)}</span>
                  </div>

                  {item.message_draft && (
                    <p className="text-xs text-zinc-300 bg-white/[0.03] border border-white/[0.06] rounded-xl p-3 leading-relaxed">
                      {item.message_draft}
                    </p>
                  )}
                </div>

                {/* Action Row */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
                  {(item.channel === 'Call' || item.channel === 'WhatsApp') &&
                    item.status === 'Pending' &&
                    item.phone && (
                      <button
                        disabled={isBusy}
                        onClick={() => handleExecute(item)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 text-xs font-semibold hover:brightness-110 transition cursor-pointer disabled:opacity-50"
                      >
                        {item.channel === 'Call' ? (
                          <>
                            <PhoneCall className="w-3.5 h-3.5" /> Call with MAYA
                          </>
                        ) : (
                          <>
                            <Send className="w-3.5 h-3.5" /> Send WhatsApp
                          </>
                        )}
                      </button>
                    )}

                  {item.status !== 'Completed' && (
                    <button
                      disabled={isBusy}
                      onClick={() => handleStatusChange(item.id, 'Completed')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-xs font-medium text-emerald-200 transition cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Mark Done
                    </button>
                  )}

                  {item.status === 'Pending' && (
                    <button
                      disabled={isBusy}
                      onClick={() => handleStatusChange(item.id, 'Cancelled')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/[0.04] hover:bg-red-500/15 border border-white/[0.1] hover:border-red-500/30 text-xs font-medium text-zinc-300 hover:text-red-300 transition cursor-pointer disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Cancel
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Schedule Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-panel rounded-[26px] w-full max-w-lg p-6 space-y-5 border border-emerald-400/25">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-white">Schedule New Follow-up</h2>
              <button
                onClick={() => setShowModal(false)}
                className="w-8 h-8 rounded-full bg-white/[0.05] flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Client Name *</label>
                  <input
                    required
                    value={form.client_name}
                    onChange={(e) => setForm({ ...form, client_name: e.target.value })}
                    placeholder="e.g. Harpreet Singh"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-emerald-400/50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Phone Number</label>
                  <input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="+919407401401 / +1416..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-emerald-400/50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Channel</label>
                  <select
                    value={form.channel}
                    onChange={(e) => setForm({ ...form, channel: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B120E] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-emerald-400/50"
                  >
                    <option value="WhatsApp">WhatsApp</option>
                    <option value="Call">AI Call (Plivo MAYA)</option>
                    <option value="Email">Email</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Schedule Date & Time</label>
                  <input
                    type="datetime-local"
                    value={form.scheduled_for}
                    onChange={(e) => setForm({ ...form, scheduled_for: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B120E] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-emerald-400/50"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Message / Call Note Draft</label>
                <textarea
                  rows={3}
                  value={form.message_draft}
                  onChange={(e) => setForm({ ...form, message_draft: e.target.value })}
                  placeholder="e.g. Namaste Harpreet ji, Toronto–Delhi January flight fares check kiye hain..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-emerald-400/50"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-full bg-white/[0.05] text-xs text-zinc-300 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 text-xs font-semibold hover:brightness-110 transition cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Follow-up'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
