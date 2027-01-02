import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Webhook,
} from 'lucide-react';
import { api } from '../api';

const REVIEWER_NOTE =
  'This is an internal server-to-server application using a permanent Meta System User token solely for Guruji Travel’s own Facebook Page (Guruji International Travels), Instagram Business account (@gurujiinternationaltravel), and Ad Account (Guruji Travels). There is no frontend Facebook Login flow and no third-party customer accounts are connected.';

const SCREENCAST_STEPS = [
  {
    perm: 'pages_messaging',
    steps: 'Open Unified Inbox (Page identity visible) → send a live reply → switch to Facebook Messenger and show the delivered reply.',
  },
  {
    perm: 'instagram_manage_messages',
    steps: 'Open Unified Inbox (@gurujiinternationaltravel visible) → send a live reply → switch to Instagram DM and show the delivered reply.',
  },
  {
    perm: 'instagram_manage_comments',
    steps: 'Below, pick an Instagram post → reply to a comment, hide/unhide or delete it → open Instagram post URL to show the updated live state.',
  },
  {
    perm: 'pages_manage_metadata',
    steps: 'Below, show Page Webhook Subscription ("Subscribe / Refresh Webhook") → trigger a test comment/message on the Page → show the new webhook event in the Live Webhook Log.',
  },
];

export function MetaReviewPanel() {
  const [overview, setOverview] = useState(null);
  const [igMedia, setIgMedia] = useState([]);
  const [selectedMediaId, setSelectedMediaId] = useState('');
  const [igComments, setIgComments] = useState([]);
  const [fbPosts, setFbPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingComments, setLoadingComments] = useState(false);
  const [busyKey, setBusyKey] = useState('');
  const [replyDrafts, setReplyDrafts] = useState({});
  const [notice, setNotice] = useState({ type: '', text: '' });

  const flash = (type, text) => {
    setNotice({ type, text });
    if (text) setTimeout(() => setNotice({ type: '', text: '' }), 5000);
  };

  const loadComments = useCallback(async (mediaId) => {
    if (!mediaId) return;
    setLoadingComments(true);
    try {
      const res = await api.getMetaIgComments(mediaId);
      setIgComments(res.comments || []);
    } catch (err) {
      flash('err', err.message || 'Could not load Instagram comments.');
    } finally {
      setLoadingComments(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, igRes, fbRes] = await Promise.allSettled([
        api.getMetaAdminOverview(),
        api.getMetaIgMedia(),
        api.getMetaFbPosts(),
      ]);
      if (ovRes.status === 'fulfilled' && ovRes.value?.ok) setOverview(ovRes.value);
      if (igRes.status === 'fulfilled' && igRes.value?.ok) {
        const list = igRes.value.media || [];
        setIgMedia(list);
        if (list.length > 0 && !selectedMediaId) {
          setSelectedMediaId(list[0].id);
          await loadComments(list[0].id);
        } else if (selectedMediaId) {
          await loadComments(selectedMediaId);
        }
      }
      if (fbRes.status === 'fulfilled' && fbRes.value?.ok) setFbPosts(fbRes.value.posts || []);
    } catch (err) {
      flash('err', err.message || 'Could not load Meta assets.');
    } finally {
      setLoading(false);
    }
  }, [selectedMediaId, loadComments]);

  useEffect(() => {
    loadAll();
  }, []);

  const handleSelectMedia = async (mediaId) => {
    setSelectedMediaId(mediaId);
    await loadComments(mediaId);
  };

  const handleSubscribeWebhook = async () => {
    setBusyKey('subscribe');
    try {
      const res = await api.subscribeMetaPageWebhooks(['feed', 'messages', 'messaging_postbacks', 'leadgen']);
      flash('ok', `Subscribed Facebook Page webhooks: ${(res.subscribedFields || []).join(', ')}`);
      await loadAll();
    } catch (err) {
      flash('err', err.message || 'Webhook subscription failed.');
    } finally {
      setBusyKey('');
    }
  };

  const handleCopyNote = async () => {
    try {
      await navigator.clipboard.writeText(REVIEWER_NOTE);
      flash('ok', 'Reviewer System User note copied!');
    } catch {
      window.prompt('Copy note:', REVIEWER_NOTE);
    }
  };

  const handleIgReply = async (commentId) => {
    const msg = (replyDrafts[`ig_${commentId}`] || '').trim();
    if (!msg) return;
    setBusyKey(`ig_reply_${commentId}`);
    try {
      await api.replyMetaIgComment(commentId, msg);
      setReplyDrafts((prev) => ({ ...prev, [`ig_${commentId}`]: '' }));
      flash('ok', 'Reply posted directly to Instagram.');
      await loadComments(selectedMediaId);
    } catch (err) {
      flash('err', err.message || 'Instagram reply failed.');
    } finally {
      setBusyKey('');
    }
  };

  const handleIgHide = async (comment) => {
    setBusyKey(`ig_hide_${comment.id}`);
    try {
      const nextHide = !comment.hidden;
      await api.hideMetaIgComment(comment.id, nextHide);
      flash('ok', nextHide ? 'Instagram comment hidden.' : 'Instagram comment unhidden.');
      await loadComments(selectedMediaId);
    } catch (err) {
      flash('err', err.message || 'Could not update comment visibility.');
    } finally {
      setBusyKey('');
    }
  };

  const handleIgDelete = async (commentId) => {
    if (!window.confirm('Delete this Instagram comment permanently?')) return;
    setBusyKey(`ig_del_${commentId}`);
    try {
      await api.deleteMetaIgComment(commentId);
      flash('ok', 'Instagram comment deleted.');
      await loadComments(selectedMediaId);
    } catch (err) {
      flash('err', err.message || 'Could not delete Instagram comment.');
    } finally {
      setBusyKey('');
    }
  };

  const handleFbReply = async (commentId) => {
    const msg = (replyDrafts[`fb_${commentId}`] || '').trim();
    if (!msg) return;
    setBusyKey(`fb_reply_${commentId}`);
    try {
      await api.replyMetaFbComment(commentId, msg);
      setReplyDrafts((prev) => ({ ...prev, [`fb_${commentId}`]: '' }));
      flash('ok', 'Reply posted directly to Facebook Page.');
      await loadAll();
    } catch (err) {
      flash('err', err.message || 'Facebook reply failed.');
    } finally {
      setBusyKey('');
    }
  };

  const handleFbHide = async (comment) => {
    setBusyKey(`fb_hide_${comment.id}`);
    try {
      const nextHide = !comment.is_hidden;
      await api.hideMetaFbComment(comment.id, nextHide);
      flash('ok', nextHide ? 'Facebook comment hidden.' : 'Facebook comment unhidden.');
      await loadAll();
    } catch (err) {
      flash('err', err.message || 'Could not update Facebook comment visibility.');
    } finally {
      setBusyKey('');
    }
  };

  const handleFbDelete = async (commentId) => {
    if (!window.confirm('Delete this Facebook comment permanently?')) return;
    setBusyKey(`fb_del_${commentId}`);
    try {
      await api.deleteMetaFbComment(commentId);
      flash('ok', 'Facebook comment deleted.');
      await loadAll();
    } catch (err) {
      flash('err', err.message || 'Could not delete Facebook comment.');
    } finally {
      setBusyKey('');
    }
  };

  const selectedMedia = igMedia.find((m) => m.id === selectedMediaId);
  const subApp = overview?.subscribedApps?.[0] || null;

  return (
    <div className="space-y-5">
      {/* Notice Banner */}
      {notice.text && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-[12.5px] flex items-center justify-between ${
            notice.type === 'err'
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice({ type: '', text: '' })} className="text-[11px] underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Connected Meta Business Assets & Webhook Subscription */}
      <section className="mac-surface rounded-[14px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
              Connected Meta Assets (System User — Direct, No ManyChat)
            </h2>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              Graph API {overview?.graphVersion || 'v27.0'} · Permanent server-to-server token managing Guruji Travel&apos;s own assets.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSubscribeWebhook}
              disabled={busyKey === 'subscribe'}
              className="mac-btn-primary px-3 py-1.5 rounded-[9px] text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
            >
              {busyKey === 'subscribe' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Webhook className="w-3.5 h-3.5" />}
              Subscribe / Refresh Webhook
            </button>
            <button
              type="button"
              onClick={loadAll}
              className="mac-btn-secondary p-2 rounded-[9px] cursor-pointer"
              title="Refresh"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3.5">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Facebook Page</div>
            <div className="text-[13.5px] font-semibold text-[var(--text-primary)] mt-1">
              {overview?.page?.name || overview?.page?.error || 'Loading...'}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 tabular-nums">
              ID: {overview?.page?.id || '—'}
              {subApp ? ` · Subscribed: ${(subApp.subscribed_fields || []).join(', ')}` : ''}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3.5">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Instagram Business</div>
            <div className="text-[13.5px] font-semibold text-[var(--text-primary)] mt-1">
              {overview?.instagram?.username ? `@${overview.instagram.username}` : overview?.instagram?.error || 'Loading...'}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 tabular-nums">
              ID: {overview?.instagram?.id || '—'}
              {overview?.instagram?.media_count !== undefined ? ` · ${overview.instagram.media_count} posts` : ''}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3.5">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Ad Account</div>
            <div className="text-[13.5px] font-semibold text-[var(--text-primary)] mt-1">
              {overview?.adAccount?.name || overview?.adAccount?.error || 'Loading...'}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 tabular-nums">
              {overview?.adAccount?.id || '—'}
              {overview?.adAccount?.currency ? ` · ${overview.adAccount.currency}` : ''}
            </div>
          </div>
        </div>
      </section>

      {/* Submission Note & 4-Permission Screencast Checklist */}
      <section className="mac-surface rounded-[14px] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
            App Review Screencast Guide (Only 4 Permissions Needed to Drop ManyChat)
          </h2>
          <button
            type="button"
            onClick={handleCopyNote}
            className="mac-btn-secondary px-3 py-1.5 rounded-[9px] text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" /> Copy System User Note
          </button>
        </div>
        <p className="text-[12px] text-[var(--text-secondary)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-lg p-3">
          {REVIEWER_NOTE}
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {SCREENCAST_STEPS.map((s) => (
            <div key={s.perm} className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3">
              <div className="text-[12px] font-semibold text-[var(--accent)] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> {s.perm}
              </div>
              <div className="text-[11.5px] text-[var(--text-secondary)] mt-1 leading-snug">{s.steps}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Instagram Comment Moderation (instagram_manage_comments) */}
      <section className="mac-surface rounded-[14px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-[14.5px] font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-pink-500" />
              Instagram Comment Moderation ({overview?.instagram?.username ? `@${overview.instagram.username}` : 'IG'})
            </h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              Live Graph API replies, hide/unhide, and delete. Note: Instagram API does not support editing comment text.
            </p>
          </div>
          {selectedMedia?.permalink && (
            <a
              href={selectedMedia.permalink}
              target="_blank"
              rel="noopener noreferrer"
              className="mac-btn-secondary px-3 py-1.5 rounded-[9px] text-[12px] font-medium flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Open Post on Instagram
            </a>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedMediaId}
            onChange={(e) => handleSelectMedia(e.target.value)}
            className="mac-input px-3 py-2 rounded-[9px] text-[12.5px] min-w-[260px] flex-1"
          >
            {igMedia.length === 0 ? (
              <option value="">No Instagram posts loaded</option>
            ) : (
              igMedia.map((m) => (
                <option key={m.id} value={m.id}>
                  {(m.caption || 'Instagram Post').replace(/\s+/g, ' ').slice(0, 62)} ({m.comments_count ?? 0} comments)
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            onClick={() => loadComments(selectedMediaId)}
            className="mac-btn-secondary px-3 py-2 rounded-[9px] text-[12px] cursor-pointer"
          >
            Reload Comments
          </button>
        </div>

        {loadingComments ? (
          <div className="py-6 text-center text-[12px] text-[var(--text-muted)]">Loading live Instagram comments...</div>
        ) : igComments.length === 0 ? (
          <div className="py-6 text-center text-[12px] text-[var(--text-muted)]">
            No comments returned on this post yet (try selecting another post or posting a test comment from an admin account).
          </div>
        ) : (
          <div className="space-y-2.5">
            {igComments.map((c) => (
              <div key={c.id} className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3.5 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">@{c.username || 'user'}</span>
                    {c.hidden && (
                      <span className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                        Hidden
                      </span>
                    )}
                    <p className="text-[13px] text-[var(--text-primary)] mt-0.5">{c.text}</p>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      ID: {c.id} · {c.timestamp ? new Date(c.timestamp).toLocaleString('en-CA') : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyKey === `ig_hide_${c.id}`}
                      onClick={() => handleIgHide(c)}
                      className="mac-btn-secondary px-2.5 py-1 rounded-lg text-[11.5px] flex items-center gap-1 cursor-pointer"
                    >
                      {c.hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      {c.hidden ? 'Unhide' : 'Hide'}
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `ig_del_${c.id}`}
                      onClick={() => handleIgDelete(c.id)}
                      className="mac-btn-secondary px-2.5 py-1 rounded-lg text-[11.5px] text-rose-500 flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  </div>
                </div>

                {Array.isArray(c.replies?.data) && c.replies.data.length > 0 && (
                  <div className="pl-4 border-l-2 border-[var(--border-hairline)] space-y-1.5">
                    {c.replies.data.map((r) => (
                      <div key={r.id} className="text-[12px] flex items-center justify-between gap-2">
                        <div>
                          <strong className="text-[var(--text-primary)]">@{r.username || 'reply'}</strong>{' '}
                          <span className="text-[var(--text-secondary)]">{r.text}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleIgDelete(r.id)}
                          className="text-[11px] text-rose-500 hover:underline cursor-pointer shrink-0"
                        >
                          Delete
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <input
                    value={replyDrafts[`ig_${c.id}`] || ''}
                    onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [`ig_${c.id}`]: e.target.value }))}
                    placeholder="Write a live reply to post on Instagram..."
                    className="mac-input flex-1 px-3 py-1.5 rounded-lg text-[12px]"
                  />
                  <button
                    type="button"
                    disabled={busyKey === `ig_reply_${c.id}` || !(replyDrafts[`ig_${c.id}`] || '').trim()}
                    onClick={() => handleIgReply(c.id)}
                    className="mac-btn-primary px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" /> Reply
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Facebook Page Comments Moderation */}
      <section className="mac-surface rounded-[14px] p-5 space-y-3">
        <h2 className="font-display text-[14.5px] font-semibold text-[var(--text-primary)]">
          Facebook Page Posts &amp; Comments ({overview?.page?.name || 'Guruji International Travels'})
        </h2>
        {fbPosts.length === 0 ? (
          <div className="py-5 text-center text-[12px] text-[var(--text-muted)]">No published Facebook posts loaded.</div>
        ) : (
          <div className="space-y-3">
            {fbPosts.map((p) => {
              const comments = p.comments?.data || [];
              return (
                <div key={p.id} className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3.5 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="text-[12.5px] text-[var(--text-primary)] font-medium">
                      {(p.message || 'Facebook Page Post').slice(0, 140)}
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {p.created_time ? new Date(p.created_time).toLocaleString('en-CA') : ''} · {comments.length} comment{comments.length === 1 ? '' : 's'}
                      </div>
                    </div>
                    {p.permalink_url && (
                      <a
                        href={p.permalink_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11.5px] text-[var(--accent)] hover:underline flex items-center gap-1 shrink-0"
                      >
                        Open on Facebook <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  {comments.map((c) => (
                    <div key={c.id} className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2.5 space-y-1.5">
                      <div className="flex flex-wrap items-start justify-between gap-2 text-[12px]">
                        <div>
                          <strong>{c.from?.name || 'Facebook User'}</strong>{' '}
                          {c.is_hidden && <span className="text-[10px] text-amber-600 font-semibold">(Hidden)</span>}
                          <div className="text-[var(--text-secondary)] mt-0.5">{c.message}</div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleFbHide(c)}
                            className="mac-btn-secondary px-2 py-1 rounded text-[11px] cursor-pointer"
                          >
                            {c.is_hidden ? 'Unhide' : 'Hide'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleFbDelete(c.id)}
                            className="mac-btn-secondary px-2 py-1 rounded text-[11px] text-rose-500 cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          value={replyDrafts[`fb_${c.id}`] || ''}
                          onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [`fb_${c.id}`]: e.target.value }))}
                          placeholder="Reply on Facebook Page..."
                          className="mac-input flex-1 px-2.5 py-1 rounded text-[11.5px]"
                        />
                        <button
                          type="button"
                          disabled={busyKey === `fb_reply_${c.id}` || !(replyDrafts[`fb_${c.id}`] || '').trim()}
                          onClick={() => handleFbReply(c.id)}
                          className="mac-btn-primary px-2.5 py-1 rounded text-[11.5px] cursor-pointer disabled:opacity-50"
                        >
                          Reply
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Live Webhook Event Monitor (pages_manage_metadata) */}
      <section className="mac-surface rounded-[14px] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-[14.5px] font-semibold text-[var(--text-primary)]">
              Live Meta Webhook Event Log ({overview?.page?.name || 'Guruji International Travels'})
            </h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              Callback URL: <code className="text-[11.5px]">https://www.gurujitravel.online/api/webhooks/meta</code>
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                <th className="py-2 pr-3 font-medium">Time</th>
                <th className="py-2 pr-3 font-medium">Platform</th>
                <th className="py-2 pr-3 font-medium">Channel</th>
                <th className="py-2 pr-3 font-medium">Event ID</th>
                <th className="py-2 pr-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {(overview?.webhookLogs || []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-[var(--text-muted)]">
                    No persisted webhook events yet.
                  </td>
                </tr>
              ) : (
                (overview?.webhookLogs || []).map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 pr-3 tabular-nums text-[var(--text-secondary)]">
                      {l.created_at ? new Date(l.created_at).toLocaleString('en-CA') : '—'}
                    </td>
                    <td className="py-2 pr-3 capitalize text-[var(--text-primary)]">{l.platform}</td>
                    <td className="py-2 pr-3 text-[var(--text-secondary)]">{l.channel}</td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-[var(--text-muted)]">{l.event_id}</td>
                    <td className="py-2 pr-3">
                      <span
                        className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-full ${
                          l.status === 'sent'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : l.status === 'failed'
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              : 'bg-zinc-500/15 text-[var(--text-secondary)]'
                        }`}
                      >
                        {l.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
