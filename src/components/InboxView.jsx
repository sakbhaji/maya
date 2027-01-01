import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  MessageCircle,
  Phone,
  Plane,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  User,
} from 'lucide-react';
import { api } from '../api';

function formatRelativeTime(iso) {
  if (!iso) return '';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return 'now';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
}

function formatMessageTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-CA', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getInitials(name = '') {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const CHANNEL_META = {
  whatsapp: {
    label: 'WhatsApp',
    short: 'WA',
    dot: 'bg-emerald-500',
    pill: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  },
  instagram: {
    label: 'Instagram',
    short: 'IG',
    dot: 'bg-pink-500',
    pill: 'bg-pink-500/10 text-pink-700 dark:text-pink-400',
  },
  facebook: {
    label: 'Facebook',
    short: 'FB',
    dot: 'bg-blue-600',
    pill: 'bg-blue-500/10 text-blue-700 dark:text-blue-400',
  },
};

const STATUS_OPTIONS = ['New', 'Contacted', 'Quoted', 'Converted', 'Lost'];

const QUICK_REPLIES = [
  { label: 'Ask Dates & Pax', text: 'Please share your exact travel dates, passenger count, and flexible date preference so we can share the best available fares right away! ✈️' },
  { label: 'Passport & Visa Docs', text: 'To proceed with your booking, please share clear front & back photos of each passenger passport along with valid visa details. 🙏' },
  { label: 'Payment Reminder', text: 'Friendly reminder from Guruji Travel: once you send your Interac e-Transfer / payment confirmation, we will lock and issue your ticket right away. 😊' },
  { label: 'Quote Follow-Up', text: 'Hi! Just checking in on the travel options we shared earlier — fares can change quickly, so let us know which option you prefer and we will hold it for you! ✈️' },
];

function getWaWindowStatus(messages = []) {
  const lastIn = [...messages]
    .filter((m) => m.direction === 'in' && m.channel === 'whatsapp' && m.timestamp)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())[0];
  if (!lastIn) return { open: false, label: '24h Closed · Use Template' };
  const elapsedMs = Date.now() - new Date(lastIn.timestamp).getTime();
  const remainHrs = Math.floor((24 * 3600000 - elapsedMs) / 3600000);
  if (elapsedMs < 24 * 3600000) {
    return { open: true, label: `24h Open · ${Math.max(1, remainHrs)}h left` };
  }
  return { open: false, label: '24h Closed · Use Template' };
}

export function InboxView({ onDataMutated, onAskAI }) {
  const [conversations, setConversations] = useState([]);
  const [counts, setCounts] = useState({ all: 0, whatsapp: 0, instagram: 0, facebook: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [channelFilter, setChannelFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);

  const [replyText, setReplyText] = useState('');
  const [replyChannel, setReplyChannel] = useState('whatsapp');
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState({ type: '', text: '' });
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const threadEndRef = useRef(null);

  const fetchInbox = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setRefreshing(true);
      try {
        const res = await api.getInboxConversations({
          channel: channelFilter,
          status: statusFilter,
          search,
        });
        setConversations(res.conversations || []);
        if (res.counts) setCounts(res.counts);
        setError('');
      } catch (err) {
        setError(err.message || 'Could not load conversations');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [channelFilter, statusFilter, search]
  );

  useEffect(() => {
    fetchInbox();
  }, [fetchInbox]);

  useEffect(() => {
    const id = setInterval(() => fetchInbox({ silent: true }), 20000);
    return () => clearInterval(id);
  }, [fetchInbox]);

  const selected = useMemo(
    () => conversations.find((c) => c.id === selectedId) || conversations[0] || null,
    [conversations, selectedId]
  );

  useEffect(() => {
    if (selected) {
      setSelectedId(selected.id);
      setReplyChannel(
        selected.channel === 'whatsapp' || (!selected.senderId && selected.phone)
          ? 'whatsapp'
          : selected.channel
      );
      setSendFeedback({ type: '', text: '' });
    }
  }, [selected?.id]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selected?.id, selected?.messageCount]);

  const handleSendReply = async (e) => {
    e?.preventDefault?.();
    if (!selected || !replyText.trim() || sending) return;
    setSending(true);
    setSendFeedback({ type: '', text: '' });
    try {
      await api.sendInboxReply({
        leadId: selected.leadId,
        channel: replyChannel,
        phone: selected.phone,
        senderId: selected.senderId,
        clientName: selected.clientName,
        text: replyText.trim(),
      });
      setReplyText('');
      setSendFeedback({ type: 'ok', text: `Sent via ${CHANNEL_META[replyChannel]?.label || replyChannel}` });
      await fetchInbox({ silent: true });
      onDataMutated?.();
    } catch (err) {
      setSendFeedback({ type: 'err', text: err.message });
    } finally {
      setSending(false);
    }
  };

  const handleStatusChange = async (nextStatus) => {
    if (!selected?.leadId || updatingStatus) return;
    setUpdatingStatus(true);
    try {
      await api.updateLead(selected.leadId, { status: nextStatus });
      await fetchInbox({ silent: true });
      onDataMutated?.();
    } catch (err) {
      setSendFeedback({ type: 'err', text: err.message });
    } finally {
      setUpdatingStatus(false);
    }
  };

  const copyPhone = () => {
    if (!selected?.phone) return;
    navigator.clipboard?.writeText(selected.phone);
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 1800);
  };

  return (
    <div className="space-y-4">
      {/* Header + Segmented Channel Filter */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[var(--text-primary)]">Inbox</h1>
          <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
            WhatsApp, Instagram DM, and Facebook Messenger in one place.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-[10px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
            {[
              { id: 'all', label: 'All', count: counts.all },
              { id: 'whatsapp', label: 'WhatsApp', count: counts.whatsapp },
              { id: 'instagram', label: 'Instagram', count: counts.instagram },
              { id: 'facebook', label: 'Facebook', count: counts.facebook },
            ].map((tab) => {
              const active = channelFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setChannelFilter(tab.id)}
                  className={`px-3 py-1 rounded-[7px] text-[12px] font-medium transition cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">{tab.count}</span>
                </button>
              );
            })}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="mac-input px-3 py-1.5 rounded-[9px] text-[12px]"
          >
            <option value="all">All Status</option>
            <option value="open">Open</option>
            <option value="converted">Converted</option>
          </select>

          <button
            onClick={() => fetchInbox()}
            title="Refresh Inbox"
            className="mac-btn-secondary p-2 rounded-[9px] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Unified 3-Pane macOS Messages Container */}
      <div className="mac-surface rounded-[16px] overflow-hidden grid grid-cols-1 lg:grid-cols-12 h-[calc(100vh-195px)] min-h-[580px]">
        {/* Left Pane: Conversations */}
        <div className="lg:col-span-4 xl:col-span-3 border-r border-[var(--border-hairline)] flex flex-col overflow-hidden bg-[var(--bg-sidebar)]">
          <div className="p-3 border-b border-[var(--border-hairline)]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search contacts..."
                className="mac-input w-full pl-8 pr-3 py-1.5 rounded-[9px] text-[12.5px]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
            {loading ? (
              <div className="p-6 text-center text-[12.5px] text-[var(--text-muted)]">Loading...</div>
            ) : error ? (
              <div className="p-6 text-center text-[12.5px] text-red-600">{error}</div>
            ) : conversations.length === 0 ? (
              <div className="p-6 text-center text-[12.5px] text-[var(--text-muted)]">
                No conversations match this filter.
              </div>
            ) : (
              conversations.map((conv) => {
                const isActive = selected?.id === conv.id;
                const ch = CHANNEL_META[conv.channel] || CHANNEL_META.whatsapp;
                const needsReply = conv.lastDirection === 'in';
                return (
                  <button
                    key={conv.id}
                    onClick={() => setSelectedId(conv.id)}
                    className={`w-full text-left px-3.5 py-3 transition flex items-start gap-3 cursor-pointer ${
                      isActive ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div className="w-9 h-9 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center text-[11px] font-semibold text-[var(--text-primary)]">
                        {getInitials(conv.clientName)}
                      </div>
                      <span
                        title={ch.label}
                        className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[var(--bg-sidebar)] ${ch.dot}`}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                          {conv.clientName}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] shrink-0 flex items-center gap-1 tabular-nums">
                          {needsReply && <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />}
                          {formatRelativeTime(conv.lastTimestamp)}
                        </span>
                      </div>
                      <p className="text-[12px] text-[var(--text-secondary)] truncate mt-0.5">
                        {conv.lastMessage}
                      </p>
                      <div className="flex items-center gap-2 mt-1">
                        {conv.route && (
                          <span className="text-[10.5px] font-medium text-[var(--accent)]">
                            {conv.route}
                          </span>
                        )}
                        <span className="text-[10.5px] text-[var(--text-muted)]">
                          {ch.short} · {conv.messageCount}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Center Pane: Message Thread */}
        <div className="lg:col-span-8 xl:col-span-6 flex flex-col overflow-hidden bg-[var(--bg-surface)]">
          {!selected ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <MessageCircle className="w-8 h-8 text-[var(--text-muted)] mb-2" />
              <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                Select a conversation
              </h2>
              <p className="text-[12.5px] text-[var(--text-muted)] mt-1">
                Choose a contact on the left to view history and reply directly.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                      {selected.clientName}
                    </h2>
                    <span
                      className={`text-[10.5px] font-medium px-2 py-0.5 rounded-md ${
                        (CHANNEL_META[selected.channel] || CHANNEL_META.whatsapp).pill
                      }`}
                    >
                      {(CHANNEL_META[selected.channel] || CHANNEL_META.whatsapp).label}
                    </span>
                    {selected.channel === 'whatsapp' && (() => {
                      const win = getWaWindowStatus(selected.messages || []);
                      return (
                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-md ${
                            win.open
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                              : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {win.label}
                        </span>
                      );
                    })()}
                  </div>
                  <div className="text-[11.5px] text-[var(--text-muted)] mt-0.5 truncate">
                    {[selected.route, selected.travelMonth, selected.phone].filter(Boolean).join(' · ') ||
                      'Direct conversation'}
                  </div>
                </div>

                {selected.leadId && (
                  <select
                    value={selected.status}
                    disabled={updatingStatus}
                    onChange={(e) => handleStatusChange(e.target.value)}
                    className="mac-input px-2.5 py-1 rounded-[8px] text-[12px]"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Messages */}
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5">
                {selected.messages.map((m) => {
                  const isOut = m.direction === 'out';
                  return (
                    <div key={m.id} className={`flex flex-col ${isOut ? 'items-end' : 'items-start'}`}>
                      <div className="flex items-center gap-1.5 mb-1 px-1 text-[10.5px] text-[var(--text-muted)]">
                        <span className="font-medium">{isOut ? m.senderLabel : selected.clientName}</span>
                        <span>·</span>
                        <span>{formatMessageTime(m.timestamp)}</span>
                        {isOut && m.deliveryStatus && (
                          <>
                            <span>·</span>
                            <span
                              className={
                                String(m.deliveryStatus).toLowerCase() === 'failed'
                                  ? 'text-red-600 font-medium'
                                  : String(m.deliveryStatus).toLowerCase() === 'read'
                                  ? 'text-emerald-600 font-medium'
                                  : ''
                              }
                            >
                              {m.deliveryStatus}
                            </span>
                          </>
                        )}
                      </div>
                      <div
                        className={`max-w-[78%] rounded-[16px] px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap break-words ${
                          isOut
                            ? 'bg-[var(--accent)] text-white preserve-white rounded-br-[4px]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] rounded-bl-[4px]'
                        }`}
                      >
                        {m.text}
                      </div>
                    </div>
                  );
                })}
                <div ref={threadEndRef} />
              </div>

              {/* Composer */}
              <form
                onSubmit={handleSendReply}
                className="p-3.5 border-t border-[var(--border-hairline)] bg-[var(--bg-sidebar)] space-y-2"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10.5px] text-[var(--text-muted)]">Quick:</span>
                  {QUICK_REPLIES.map((qr) => (
                    <button
                      key={qr.label}
                      type="button"
                      onClick={() => setReplyText(qr.text)}
                      className="px-2 py-0.5 rounded-md text-[10.5px] font-medium border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition"
                    >
                      {qr.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--text-muted)]">Reply via:</span>
                    {['whatsapp', 'instagram', 'facebook'].map((chId) => {
                      const disabled =
                        (chId === 'whatsapp' && !selected.phone) ||
                        ((chId === 'instagram' || chId === 'facebook') &&
                          (!selected.senderId || selected.channel !== chId));
                      if (disabled) return null;
                      const active = replyChannel === chId;
                      return (
                        <button
                          key={chId}
                          type="button"
                          onClick={() => setReplyChannel(chId)}
                          className={`px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition ${
                            active
                              ? CHANNEL_META[chId].pill
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {CHANNEL_META[chId].label}
                        </button>
                      );
                    })}
                  </div>

                  {sendFeedback.text && (
                    <span className={sendFeedback.type === 'err' ? 'text-red-600' : 'text-emerald-600'}>
                      {sendFeedback.text}
                    </span>
                  )}
                </div>

                <div className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendReply();
                      }
                    }}
                    placeholder={`Reply to ${selected.clientName}...`}
                    className="mac-input flex-1 resize-none rounded-[11px] px-3 py-2 text-[13px]"
                  />
                  <button
                    type="submit"
                    disabled={sending || !replyText.trim()}
                    className="mac-btn-primary px-4 py-2.5 rounded-[11px] text-[12.5px] font-medium inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sending ? 'Sending...' : 'Send'}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>

        {/* Right Pane: Contact Inspector */}
        <div className="hidden xl:flex xl:col-span-3 border-l border-[var(--border-hairline)] bg-[var(--bg-sidebar)] p-4 flex-col justify-between">
          {!selected ? (
            <div className="text-[12px] text-[var(--text-muted)] text-center my-auto">
              Contact details appear here
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-center gap-3 pb-4 border-b border-[var(--border-hairline)]">
                <div className="w-10 h-10 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-center text-[12px] font-semibold text-[var(--text-primary)]">
                  {getInitials(selected.clientName)}
                </div>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                    {selected.clientName}
                  </div>
                  <div className="text-[11.5px] text-[var(--text-muted)]">
                    {selected.temperature} · {selected.status}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 text-[12.5px]">
                <div className="flex items-center justify-between gap-2 py-2 border-b border-[var(--border-hairline)]">
                  <span className="text-[var(--text-muted)] inline-flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5" /> Phone
                  </span>
                  {selected.phone ? (
                    <button
                      onClick={copyPhone}
                      className="font-medium text-[var(--text-primary)] inline-flex items-center gap-1 hover:text-[var(--accent)] cursor-pointer tabular-nums"
                    >
                      <span>{selected.phone}</span>
                      {copiedPhone ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-[var(--text-muted)]" />}
                    </button>
                  ) : (
                    <span className="text-[var(--text-muted)]">Not shared</span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 py-2 border-b border-[var(--border-hairline)]">
                  <span className="text-[var(--text-muted)] inline-flex items-center gap-1.5">
                    <Plane className="w-3.5 h-3.5" /> Route
                  </span>
                  <span className="font-medium text-[var(--text-primary)] text-right">
                    {selected.route || 'TBD'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 py-2">
                  <span className="text-[var(--text-muted)] inline-flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5" /> Service
                  </span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {selected.serviceInterest} {selected.travelMonth ? `(${selected.travelMonth})` : ''}
                  </span>
                </div>
              </div>

              <button
                onClick={() =>
                  onAskAI?.(
                    `Check live cheapest flights and draft a friendly quote reply for ${selected.clientName} (${selected.route || 'Canada to India'}, ${selected.travelMonth || 'upcoming dates'}).`
                  )
                }
                className="mac-btn-primary w-full py-2.5 px-3 rounded-[10px] text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Ask Maya for Live Quote</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
