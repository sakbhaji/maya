import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  Edit3,
  Image as ImageIcon,
  List,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../api';

const STATUS_BADGE = {
  draft: 'bg-zinc-500/12 text-zinc-600 dark:text-zinc-300 border-zinc-500/25',
  pending_approval: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
  approved: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
  scheduled: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
  published: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  failed: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  rejected: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  cancelled: 'bg-zinc-500/12 text-zinc-500 border-zinc-500/20',
};

function fmtEdmonton(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-CA', {
      timeZone: 'America/Edmonton',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function localInputFromIso(iso) {
  const d = iso ? new Date(iso) : new Date(Date.now() + 24 * 3600000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ContentCalendarView({ onDataMutated }) {
  const [viewMode, setViewMode] = useState('calendar'); // 'calendar' | 'list'
  const [statusFilter, setStatusFilter] = useState('all');
  const [posts, setPosts] = useState([]);
  const [creatives, setCreatives] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const [editingPost, setEditingPost] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    title: '',
    asset_id: '',
    media_url: '',
    caption: '',
    hashtags: '#GurujiTravel #CanadaToIndiaFlights #EdmontonTravel',
    platforms: ['instagram', 'facebook'],
    scheduled_at: localInputFromIso(),
    status: 'pending_approval',
  });

  const notify = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4500);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [postRes, crRes] = await Promise.all([
        api.jarvisListCalendarPosts({ status: statusFilter }),
        api.jarvisListCreatives('all'),
      ]);
      setPosts(postRes.posts || []);
      setCreatives(crRes.drafts || []);
    } catch (err) {
      setError(err.message || 'Failed to load Content Calendar.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const togglePlatform = (plat) => {
    setForm((prev) => {
      const has = prev.platforms.includes(plat);
      const next = has ? prev.platforms.filter((p) => p !== plat) : [...prev.platforms, plat];
      return { ...prev, platforms: next.length > 0 ? next : [plat] };
    });
  };

  const handleSavePost = async (e) => {
    e.preventDefault();
    setBusy('save');
    setError('');
    try {
      const iso = new Date(form.scheduled_at).toISOString();
      if (editingPost) {
        await api.jarvisUpdateCalendarPost(editingPost.id, {
          title: form.title,
          asset_id: form.asset_id || null,
          media_url: form.media_url || undefined,
          caption: form.caption,
          hashtags: form.hashtags,
          platforms: form.platforms,
          scheduled_at: iso,
        });
        notify('Scheduled post updated.');
      } else {
        await api.jarvisCreateCalendarPost({
          ...form,
          asset_id: form.asset_id || null,
          scheduled_at: iso,
          timezone: 'America/Edmonton',
        });
        notify('Post added to Content Calendar & queued for approval.');
      }
      setShowCreate(false);
      setEditingPost(null);
      await loadAll();
      if (onDataMutated) onDataMutated();
    } catch (err) {
      setError(err.message || 'Could not save scheduled post.');
    } finally {
      setBusy('');
    }
  };

  const openEdit = (post) => {
    setEditingPost(post);
    setForm({
      title: post.title || '',
      asset_id: post.asset_id || '',
      media_url: post.media_url || '',
      caption: post.caption || '',
      hashtags: post.hashtags || '',
      platforms: post.platforms?.length ? post.platforms : ['instagram'],
      scheduled_at: localInputFromIso(post.scheduled_at),
      status: post.status || 'pending_approval',
    });
    setShowCreate(true);
  };

  const handleAction = async (post, action) => {
    setBusy(`${action}-${post.id}`);
    setError('');
    try {
      if (action === 'approve') {
        await api.jarvisApproveCalendarPost(post.id, { schedule: true });
        notify(`Approved & scheduled "${post.title}" for ${fmtEdmonton(post.scheduled_at)} (Edmonton).`);
      } else if (action === 'reject') {
        await api.jarvisRejectCalendarPost(post.id);
        notify(`Rejected "${post.title}".`);
      } else if (action === 'cancel') {
        await api.jarvisCancelCalendarPost(post.id);
        notify(`Cancelled "${post.title}".`);
      } else if (action === 'publish') {
        const res = await api.jarvisPublishCalendarPost(post.id);
        if (res.ok) notify(`Published "${post.title}" live!`);
        else setError(res.error || 'Publish failed.');
      }
      await loadAll();
      if (onDataMutated) onDataMutated();
    } catch (err) {
      setError(err.message || `Action ${action} failed.`);
    } finally {
      setBusy('');
    }
  };

  // Calendar month grid cells
  const calendarDays = useMemo(() => {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const firstDow = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < firstDow; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dayPosts = posts.filter((p) => {
        if (!p.scheduled_at) return false;
        const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Edmonton' }).format(new Date(p.scheduled_at));
        return local === dateKey;
      });
      cells.push({ day: d, dateKey, posts: dayPosts });
    }
    return cells;
  }, [monthCursor, posts]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-[var(--accent)]" />
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Content Calendar
            </h1>
          </div>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Facebook & Instagram visual schedule (America/Edmonton) — connected to Creative Studio & Approvals
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-0.5">
            <button
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                viewMode === 'calendar' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              <CalendarIcon className="w-3.5 h-3.5" /> Calendar
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                viewMode === 'list' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              <List className="w-3.5 h-3.5" /> List
            </button>
          </div>

          <button
            onClick={() => {
              setEditingPost(null);
              setForm({
                title: '',
                asset_id: creatives[0]?.asset_id || creatives[0]?.id || '',
                media_url: creatives[0]?.asset_url || '',
                caption: '',
                hashtags: '#GurujiTravel #CanadaToIndiaFlights #EdmontonTravel',
                platforms: ['instagram', 'facebook'],
                scheduled_at: localInputFromIso(),
                status: 'pending_approval',
              });
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Schedule Post
          </button>

          <button
            onClick={loadAll}
            disabled={loading}
            className="p-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Status Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {['all', 'draft', 'pending_approval', 'approved', 'scheduled', 'published', 'failed', 'rejected'].map((st) => (
          <button
            key={st}
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium capitalize transition cursor-pointer ${
              statusFilter === st
                ? 'bg-[var(--accent)] text-white'
                : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {st.replace('_', ' ')}
          </button>
        ))}
      </div>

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

      {/* CALENDAR GRID VIEW */}
      {viewMode === 'calendar' && (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 space-y-4">
          <div className="flex items-center justify-between">
            <button
              onClick={() => setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() - 1, 1))}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Prev
            </button>
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
              {monthCursor.toLocaleString('en-CA', { month: 'long', year: 'numeric' })}
            </h2>
            <button
              onClick={() => setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 1))}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Next
            </button>
          </div>

          <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-semibold text-[var(--text-muted)]">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="py-1">{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-2">
            {calendarDays.map((cell, idx) =>
              cell ? (
                <div
                  key={cell.dateKey}
                  className="min-h-[104px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2 flex flex-col gap-1.5"
                >
                  <div className="text-[11px] font-semibold text-[var(--text-muted)]">{cell.day}</div>
                  {cell.posts.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => openEdit(p)}
                      className={`w-full text-left px-2 py-1 rounded-lg border text-[10px] font-medium truncate cursor-pointer ${
                        STATUS_BADGE[p.status] || STATUS_BADGE.draft
                      }`}
                      title={`${p.title} (${p.status})`}
                    >
                      {(p.platforms || []).map((pl) => (pl === 'instagram' ? 'IG' : 'FB')).join('+')} · {p.title}
                    </button>
                  ))}
                </div>
              ) : (
                <div key={`empty-${idx}`} className="min-h-[104px]" />
              )
            )}
          </div>
        </div>
      )}

      {/* LIST VIEW (also shown below calendar or standalone) */}
      <div className="space-y-3">
        {posts.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-muted)]">
            No posts in the Content Calendar yet. Click <strong>Schedule Post</strong> or ask ChatGPT Dot to create a post draft.
          </div>
        ) : (
          posts.map((p) => (
            <div
              key={p.id}
              className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 flex flex-col md:flex-row gap-4"
            >
              {p.media_url ? (
                <img
                  src={p.media_url}
                  alt={p.title}
                  className="w-full md:w-32 h-32 object-cover rounded-xl border border-[var(--border-hairline)] shrink-0"
                />
              ) : (
                <div className="w-full md:w-32 h-32 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-muted)] shrink-0">
                  <ImageIcon className="w-6 h-6" />
                </div>
              )}

              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">{p.title}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border capitalize ${
                        STATUS_BADGE[p.status] || STATUS_BADGE.draft
                      }`}
                    >
                      {String(p.status || '').replace('_', ' ')}
                    </span>
                    {(p.platforms || []).map((pl) => (
                      <span
                        key={pl}
                        className="px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--border-hairline)] text-[var(--text-secondary)] capitalize"
                      >
                        {pl}
                      </span>
                    ))}
                  </div>
                  <div className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{fmtEdmonton(p.scheduled_at)} (Edmonton)</span>
                  </div>
                </div>

                {p.caption && (
                  <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap line-clamp-3">{p.caption}</p>
                )}
                {p.hashtags && <div className="text-[11px] text-[var(--accent)]">{p.hashtags}</div>}

                {p.last_error && (
                  <div className="text-[11px] text-rose-600 dark:text-rose-400">
                    Publish error: {p.last_error}
                  </div>
                )}

                {p.platform_responses && Object.keys(p.platform_responses).length > 0 && (
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    Platform IDs:{' '}
                    {Object.entries(p.platform_responses)
                      .map(([k, v]) => `${k}: ${v.instagramMediaId || v.facebook_post_id || (v.ok ? 'ok' : 'failed')}`)
                      .join(' · ')}
                  </div>
                )}

                {/* Controls */}
                {p.status !== 'published' && (
                  <div className="flex items-center gap-2 flex-wrap pt-1">
                    {['draft', 'pending_approval', 'rejected'].includes(p.status) && (
                      <button
                        onClick={() => handleAction(p, 'approve')}
                        disabled={busy === `approve-${p.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-medium cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve & Schedule
                      </button>
                    )}
                    {['approved', 'scheduled'].includes(p.status) && (
                      <button
                        onClick={() => handleAction(p, 'publish')}
                        disabled={busy === `publish-${p.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-medium cursor-pointer"
                      >
                        <Send className="w-3 h-3" /> Publish Now
                      </button>
                    )}
                    <button
                      onClick={() => openEdit(p)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" /> Edit / Reschedule
                    </button>
                    {p.status === 'pending_approval' && (
                      <button
                        onClick={() => handleAction(p, 'reject')}
                        disabled={busy === `reject-${p.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-rose-600 text-[11px] font-medium hover:bg-rose-500/10 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    )}
                    {p.status !== 'cancelled' && (
                      <button
                        onClick={() => handleAction(p, 'cancel')}
                        disabled={busy === `cancel-${p.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] text-[11px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> Cancel
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Create / Edit Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePost}
            className="w-full max-w-lg rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 space-y-3 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {editingPost ? 'Edit / Reschedule Post' : 'Schedule Social Post'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowCreate(false);
                  setEditingPost(null);
                }}
                className="p-1 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Post Title"
              required
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />

            {creatives.length > 0 && (
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                  Link Creative Studio Asset (optional)
                </label>
                <select
                  value={form.asset_id}
                  onChange={(e) => {
                    const picked = creatives.find((c) => (c.asset_id || c.id) === e.target.value);
                    setForm({
                      ...form,
                      asset_id: e.target.value,
                      media_url: picked?.asset_url || form.media_url,
                      caption: form.caption || picked?.body || '',
                      hashtags: form.hashtags || picked?.hashtags || '',
                    });
                  }}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  <option value="">— Custom / External Media URL —</option>
                  {creatives.map((c) => (
                    <option key={c.id} value={c.asset_id || c.id}>
                      {c.title} ({c.draft_type})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <input
              value={form.media_url}
              onChange={(e) => setForm({ ...form, media_url: e.target.value })}
              placeholder="Public HTTPS Image/Video URL (or selected from Creative Studio)"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />

            <textarea
              rows={4}
              value={form.caption}
              onChange={(e) => setForm({ ...form, caption: e.target.value })}
              placeholder="Post caption..."
              required
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />

            <input
              value={form.hashtags}
              onChange={(e) => setForm({ ...form, hashtags: e.target.value })}
              placeholder="#Hashtags"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">Target Platforms</label>
                <div className="flex gap-2">
                  {['instagram', 'facebook'].map((pl) => (
                    <button
                      type="button"
                      key={pl}
                      onClick={() => togglePlatform(pl)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border capitalize cursor-pointer ${
                        form.platforms.includes(pl)
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/30'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-hairline)]'
                      }`}
                    >
                      {pl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                  Schedule (America/Edmonton)
                </label>
                <input
                  type="datetime-local"
                  value={form.scheduled_at}
                  onChange={(e) => setForm({ ...form, scheduled_at: e.target.value })}
                  required
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowCreate(false);
                  setEditingPost(null);
                }}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy === 'save'}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold cursor-pointer"
              >
                {busy === 'save' ? 'Saving...' : editingPost ? 'Save Changes' : 'Save & Queue for Approval'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
