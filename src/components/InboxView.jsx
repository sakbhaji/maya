import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Flame,
  Inbox,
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
    pill: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    dot: 'bg-emerald-400',
    avatar: 'from-emerald-500/30 to-lime-500/20 border-emerald-400/40 text-emerald-200',
  },
  instagram: {
    label: 'Instagram',
    short: 'IG',
    pill: 'bg-pink-500/15 text-pink-300 border-pink-500/30',
    dot: 'bg-pink-400',
    avatar: 'from-pink-500/30 to-purple-500/20 border-pink-400/40 text-pink-200',
  },
  facebook: {
    label: 'Facebook',
    short: 'FB',
    pill: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    dot: 'bg-sky-400',
    avatar: 'from-sky-500/30 to-blue-500/20 border-sky-400/40 text-sky-200',
  },
};

const STATUS_OPTIONS = ['New', 'Contacted', 'Quoted', 'Converted', 'Lost'];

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

  // Light auto-refresh every 20s for live incoming chats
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
      setReplyChannel(selected.channel === 'whatsapp' || (!selected.senderId && selected.phone) ? 'whatsapp' : selected.channel);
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
    <div className="space-y-3">
      {/* Top Bar: ManyChat-style Channel Filters + Search */}
      <div className="glass-card rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-lime-300">
            <Inbox className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-display font-semibold text-white leading-tight">
              Unified Live Inbox
            </h1>
            <p className="text-xs text-zinc-400">
              Instagram DM • Facebook Messenger &amp; Comments • WhatsApp
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'all', label: 'All Chats', count: counts.all },
            { id: 'whatsapp', label: 'WhatsApp', count: counts.whatsapp },
            { id: 'instagram', label: 'Instagram', count: counts.instagram },
            { id: 'facebook', label: 'Facebook', count: counts.facebook },
          ].map((tab) => {
            const active = channelFilter === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setChannelFilter(tab.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'emerald-glow-border bg-emerald-950/70 text-white'
                    : 'bg-white/[0.03] border-white/[0.07] text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <span>{tab.label}</span>
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-white/[0.08] text-zinc-200">
                  {tab.count}
                </span>
              </button>
            );
          })}

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 rounded-full text-xs bg-[#09120D] border border-white/[0.09] text-zinc-200 focus:outline-none focus:border-emerald-400/50"
          >
            <option value="all">All Status</option>
            <option value="open">Open Chats</option>
            <option value="converted">Converted</option>
          </select>

          <button
            onClick={() => fetchInbox()}
            title="Refresh Inbox"
            className="p-2 rounded-full bg-white/[0.04] border border-white/[0.08] text-zinc-300 hover:text-emerald-300 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-emerald-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main Split-Pane Inbox */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-h-[640px]">
        {/* Left Pane: Contact Conversation List */}
        <div className="lg:col-span-4 xl:col-span-3 glass-card rounded-2xl flex flex-col overflow-hidden max-h-[720px]">
          <div className="p-3 border-b border-white/[0.07]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, phone, route..."
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-black/40 border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-400/50"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
            {loading ? (
              <div className="p-6 text-center text-xs text-zinc-400">Loading conversations...</div>
            ) : error ? (
              <div className="p-6 text-center text-xs text-rose-400">{error}</div>
            ) : conversations.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-400">
                No conversations match this filter yet.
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
                    className={`w-full text-left p-3 transition flex items-start gap-3 cursor-pointer ${
                      isActive
                        ? 'bg-emerald-950/55 border-l-2 border-lime-400'
                        : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div
                        className={`w-10 h-10 rounded-full bg-gradient-to-br border flex items-center justify-center text-xs font-bold ${ch.avatar}`}
                      >
                        {getInitials(conv.clientName)}
                      </div>
                      <span
                        title={ch.label}
                        className={`absolute -bottom-0.5 -right-0.5 px-1 py-[1px] rounded text-[8px] font-bold bg-[#060A08] border border-white/15 text-zinc-100`}
                      >
                        {ch.short}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-semibold text-white truncate">
                          {conv.clientName}
                        </span>
                        <span className="text-[10px] text-zinc-500 shrink-0 flex items-center gap-1">
                          {needsReply && (
                            <span className="w-2 h-2 rounded-full bg-lime-400 inline-block" title="Customer replied last" />
                          )}
                          {formatRelativeTime(conv.lastTimestamp)}
                        </span>
                      </div>

                      <p className="text-xs text-zinc-400 truncate mt-0.5">{conv.lastMessage}</p>

                      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                        {conv.route && (
                          <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[10px] text-emerald-300 font-medium">
                            {conv.route}
                          </span>
                        )}
                        <span className="text-[10px] text-zinc-500">
                          {conv.messageCount} msg{conv.messageCount > 1 ? 's' : ''}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Center Pane: Live Chat Thread */}
        <div className="lg:col-span-8 xl:col-span-6 glass-card rounded-2xl flex flex-col overflow-hidden max-h-[720px]">
          {!selected ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-lime-300 mb-3">
                <MessageCircle className="w-7 h-7" />
              </div>
              <h2 className="text-base font-semibold text-white">Select a conversation</h2>
              <p className="text-xs text-zinc-400 max-w-xs mt-1">
                View every Instagram DM, Facebook Messenger chat, and WhatsApp conversation in one place and reply directly.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="p-3.5 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-2 bg-black/25">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-full bg-gradient-to-br border flex items-center justify-center text-xs font-bold shrink-0 ${
                      (CHANNEL_META[selected.channel] || CHANNEL_META.whatsapp).avatar
                    }`}
                  >
                    {getInitials(selected.clientName)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-sm font-semibold text-white truncate">{selected.clientName}</h2>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                          (CHANNEL_META[selected.channel] || CHANNEL_META.whatsapp).pill
                        }`}
                      >
                        {(CHANNEL_META[selected.channel] || CHANNEL_META.whatsapp).label}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400 flex items-center gap-2 mt-0.5 flex-wrap">
                      {selected.route && <span className="text-emerald-300 font-medium">{selected.route}</span>}
                      {selected.travelMonth && <span>• {selected.travelMonth}</span>}
                      {selected.phone && <span>• {selected.phone}</span>}
                    </div>
                  </div>
                </div>

                {selected.leadId && (
                  <select
                    value={selected.status}
                    disabled={updatingStatus}
                    onChange={(e) => handleStatusChange(e.target.value)}
                    className="px-2.5 py-1 rounded-lg text-xs bg-[#0A150F] border border-emerald-500/30 text-emerald-200 focus:outline-none"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Messages Stream */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {selected.messages.map((m) => {
                  const isOut = m.direction === 'out';
                  return (
                    <div key={m.id} className={`flex flex-col ${isOut ? 'items-end' : 'items-start'}`}>
                      <div className="flex items-center gap-1.5 mb-1 px-1">
                        <span className="text-[10px] font-medium text-zinc-400">
                          {isOut ? m.senderLabel : selected.clientName}
                        </span>
                        <span className="text-[9px] px-1.5 py-[1px] rounded bg-white/[0.06] text-zinc-400">
                          {m.channelTag}
                        </span>
                        <span className="text-[10px] text-zinc-500">{formatMessageTime(m.timestamp)}</span>
                      </div>
                      <div
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words ${
                          isOut
                            ? 'bg-emerald-950/85 border border-emerald-400/30 text-emerald-50 rounded-tr-sm'
                            : 'bg-white/[0.06] border border-white/[0.08] text-zinc-100 rounded-tl-sm'
                        }`}
                      >
                        {m.text}
                      </div>
                    </div>
                  );
                })}
                <div ref={threadEndRef} />
              </div>

              {/* Reply Composer */}
              <form onSubmit={handleSendReply} className="p-3 border-t border-white/[0.07] bg-black/30 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5">
                    <span className="text-zinc-400">Reply via:</span>
                    {['whatsapp', 'instagram', 'facebook'].map((chId) => {
                      const disabled =
                        (chId === 'whatsapp' && !selected.phone) ||
                        ((chId === 'instagram' || chId === 'facebook') && (!selected.senderId || selected.channel !== chId));
                      if (disabled) return null;
                      const active = replyChannel === chId;
                      return (
                        <button
                          key={chId}
                          type="button"
                          onClick={() => setReplyChannel(chId)}
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-medium cursor-pointer ${
                            active
                              ? CHANNEL_META[chId].pill
                              : 'border-white/10 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {CHANNEL_META[chId].label}
                        </button>
                      );
                    })}
                  </div>

                  {sendFeedback.text && (
                    <span className={sendFeedback.type === 'err' ? 'text-rose-400' : 'text-emerald-400'}>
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
                    placeholder={`Type a reply to ${selected.clientName}... (Enter to send)`}
                    className="flex-1 resize-none rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-400/50"
                  />
                  <button
                    type="submit"
                    disabled={sending || !replyText.trim()}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-lime-400 text-black font-semibold text-xs flex items-center gap-1.5 hover:brightness-110 disabled:opacity-40 transition cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sending ? 'Sending...' : 'Send'}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>

        {/* Right Pane: Contact Profile & Quick Actions */}
        <div className="hidden xl:flex xl:col-span-3 glass-card rounded-2xl p-4 flex-col justify-between max-h-[720px]">
          {!selected ? (
            <div className="text-xs text-zinc-500 text-center my-auto">Contact details appear here</div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-3 pb-3 border-b border-white/[0.07]">
                <div className="w-11 h-11 rounded-full bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-200 font-bold text-sm">
                  {getInitials(selected.clientName)}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{selected.clientName}</div>
                  <div className="text-[11px] text-zinc-400 flex items-center gap-1 mt-0.5">
                    <Flame className="w-3 h-3 text-amber-400" />
                    <span>{selected.temperature} Lead • {selected.status}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                  <span className="text-zinc-400 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-emerald-400" /> Phone
                  </span>
                  {selected.phone ? (
                    <button
                      onClick={copyPhone}
                      className="text-zinc-100 font-medium flex items-center gap-1 hover:text-lime-300 cursor-pointer"
                    >
                      <span>{selected.phone}</span>
                      {copiedPhone ? <Check className="w-3 h-3 text-lime-400" /> : <Copy className="w-3 h-3 text-zinc-500" />}
                    </button>
                  ) : (
                    <span className="text-zinc-500">Not shared yet</span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                  <span className="text-zinc-400 flex items-center gap-1.5">
                    <Plane className="w-3.5 h-3.5 text-emerald-400" /> Route
                  </span>
                  <span className="text-emerald-300 font-medium text-right">
                    {selected.route || 'TBD'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                  <span className="text-zinc-400 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-emerald-400" /> Service
                  </span>
                  <span className="text-zinc-100 font-medium">
                    {selected.serviceInterest} {selected.travelMonth ? `(${selected.travelMonth})` : ''}
                  </span>
                </div>
              </div>

              <div className="pt-2 space-y-2">
                <button
                  onClick={() =>
                    onAskAI?.(
                      `Check live cheapest flights and draft a friendly quote reply for ${selected.clientName} (${selected.route || 'Canada to India'}, ${selected.travelMonth || 'upcoming dates'}).`
                    )
                  }
                  className="w-full py-2.5 px-3 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-lime-300 text-xs font-medium flex items-center justify-center gap-2 hover:bg-emerald-500/25 transition cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Ask MAYA for Live Quote</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
