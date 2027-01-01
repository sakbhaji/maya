import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  PauseCircle,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { api } from '../api';

const GROUPS = [
  { id: 'ALL', label: 'All' },
  { id: 'APPROVED', label: 'Approved' },
  { id: 'PENDING', label: 'Pending' },
  { id: 'REJECTED', label: 'Rejected' },
  { id: 'PAUSED', label: 'Paused' },
  { id: 'DISABLED', label: 'Disabled' },
];

const BADGE_MAP = {
  APPROVED: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  PENDING: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
  REJECTED: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  PAUSED: 'bg-orange-500/12 text-orange-700 dark:text-orange-300 border-orange-500/25',
  DISABLED: 'bg-zinc-500/12 text-zinc-600 dark:text-zinc-300 border-zinc-500/25',
};

export function WhatsAppTemplatesView() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [activeGroup, setActiveGroup] = useState('ALL');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    name: '',
    language: 'en_US',
    category: 'UTILITY',
    headerFormat: 'NONE',
    headerText: '',
    body: 'Namaste {{1}}, thank you for contacting Guruji Travel regarding {{2}}. Our desk is ready to share live fares.',
    examplesText: 'Pankaj Ji, YEG to DEL return flight',
    footer: 'Guruji Travel Canada',
    buttonText: '',
    buttonType: 'QUICK_REPLY',
    buttonValue: '',
  });

  const notify = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4500);
  };

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.jarvisListWhatsAppTemplates('all');
      setData(res);
      if (!res.ok && res.error) setError(res.error);
    } catch (err) {
      setError(err.message || 'Failed to load WhatsApp templates from Meta.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.body.trim()) return;
    setSubmitting(true);
    setError('');
    try {
      const examples = form.examplesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const payload = {
        name: form.name.trim(),
        language: form.language,
        category: form.category,
        body: form.body.trim(),
        examples,
        footer: form.footer.trim() || undefined,
      };
      if (form.headerFormat !== 'NONE') {
        payload.header = {
          format: form.headerFormat,
          text: form.headerFormat === 'TEXT' ? form.headerText.trim() : undefined,
        };
      }
      if (form.buttonText.trim()) {
        payload.buttons = [
          {
            type: form.buttonType,
            text: form.buttonText.trim(),
            ...(form.buttonType === 'URL' ? { url: form.buttonValue.trim() } : {}),
            ...(form.buttonType === 'PHONE_NUMBER' ? { phone_number: form.buttonValue.trim() } : {}),
          },
        ];
      }
      const res = await api.jarvisCreateWhatsAppTemplate(payload);
      if (!res.ok) {
        setError(res.error || 'Meta rejected template submission.');
      } else {
        notify(`Submitted "${res.name}" to Meta for approval (Status: ${res.status}).`);
        setForm((prev) => ({ ...prev, name: '' }));
        await loadTemplates();
      }
    } catch (err) {
      setError(err.message || 'Template submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const counts = data?.counts || { total: 0, APPROVED: 0, PENDING: 0, REJECTED: 0, PAUSED: 0, DISABLED: 0 };
  const templates =
    activeGroup === 'ALL'
      ? data?.templates || []
      : data?.grouped?.[activeGroup] || [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-[var(--accent)]" />
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              WhatsApp Template Manager
            </h1>
          </div>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Live Meta Cloud API templates (WABA {data?.waba_id || 'connected'}) — real approval statuses and rejection reasons
          </p>
        </div>
        <button
          onClick={loadTemplates}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Sync from Meta
        </button>
      </div>

      {/* Status Summary KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Total', value: counts.total, color: 'text-[var(--text-primary)]' },
          { label: 'Approved', value: counts.APPROVED, color: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'Pending', value: counts.PENDING, color: 'text-amber-600 dark:text-amber-400' },
          { label: 'Rejected', value: counts.REJECTED, color: 'text-rose-600 dark:text-rose-400' },
          { label: 'Paused', value: counts.PAUSED, color: 'text-orange-600 dark:text-orange-400' },
          { label: 'Disabled', value: counts.DISABLED, color: 'text-[var(--text-muted)]' },
        ].map((k) => (
          <div key={k.label} className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] px-4 py-3">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">{k.label}</div>
            <div className={`text-xl font-semibold mt-0.5 ${k.color}`}>{k.value}</div>
          </div>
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

      {/* Main Split: Grouped List + Create Form */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-4">
          {/* Group Filter Pills */}
          <div className="flex flex-wrap gap-1.5">
            {GROUPS.map((g) => {
              const cnt = g.id === 'ALL' ? counts.total : counts[g.id] || 0;
              const active = activeGroup === g.id;
              return (
                <button
                  key={g.id}
                  onClick={() => setActiveGroup(g.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {g.label} ({cnt})
                </button>
              );
            })}
          </div>

          {loading ? (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-muted)]">
              Loading templates directly from Meta Cloud API...
            </div>
          ) : templates.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-muted)]">
              No templates in {activeGroup.toLowerCase()} status.
            </div>
          ) : (
            <div className="space-y-3">
              {templates.map((t) => (
                <div
                  key={t.id}
                  className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm font-semibold text-[var(--text-primary)]">{t.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          BADGE_MAP[t.status_group] || BADGE_MAP.PENDING
                        }`}
                      >
                        {t.status}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--border-hairline)] text-[var(--text-muted)]">
                        {t.category}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--border-hairline)] text-[var(--text-muted)]">
                        {t.language}
                      </span>
                    </div>
                    {t.quality_score && (
                      <span className="text-[11px] text-[var(--text-muted)]">Quality: {t.quality_score}</span>
                    )}
                  </div>

                  {t.body && (
                    <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap bg-[var(--bg-subtle)] rounded-xl p-3 border border-[var(--border-hairline)]">
                      {t.body}
                    </p>
                  )}

                  {t.footer && <div className="text-[11px] text-[var(--text-muted)]">Footer: {t.footer}</div>}

                  {t.buttons?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {t.buttons.map((b, idx) => (
                        <span
                          key={idx}
                          className="px-2.5 py-1 rounded-lg text-[11px] bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                        >
                          {b.text} ({b.type})
                        </span>
                      ))}
                    </div>
                  )}

                  {t.rejected_reason && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300 flex items-center gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        <strong>Meta Rejection Reason:</strong> {t.rejected_reason}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Create & Submit Template Form */}
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-4 space-y-3 h-fit"
        >
          <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Plus className="w-4 h-4 text-[var(--accent)]" /> Submit New Template to Meta
          </h3>
          <p className="text-[11px] text-[var(--text-muted)]">
            Submits directly to Meta WABA for real review. Approval is never simulated.
          </p>

          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="template_name (lowercase_snake_case)"
            required
            className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
          />

          <div className="grid grid-cols-2 gap-2">
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="UTILITY">UTILITY</option>
              <option value="MARKETING">MARKETING</option>
              <option value="AUTHENTICATION">AUTHENTICATION</option>
            </select>
            <select
              value={form.language}
              onChange={(e) => setForm({ ...form, language: e.target.value })}
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="en_US">English (en_US)</option>
              <option value="en">English (en)</option>
              <option value="hi">Hindi (hi)</option>
              <option value="pa">Punjabi (pa)</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              value={form.headerFormat}
              onChange={(e) => setForm({ ...form, headerFormat: e.target.value })}
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="NONE">No Header</option>
              <option value="TEXT">Text Header</option>
              <option value="IMAGE">Image Header</option>
              <option value="DOCUMENT">Document Header</option>
            </select>
            {form.headerFormat === 'TEXT' && (
              <input
                value={form.headerText}
                onChange={(e) => setForm({ ...form, headerText: e.target.value })}
                placeholder="Header text (max 60 chars)"
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            )}
          </div>

          <textarea
            rows={4}
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
            placeholder="Body text using {{1}}, {{2}} variables..."
            required
            className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
          />

          <input
            value={form.examplesText}
            onChange={(e) => setForm({ ...form, examplesText: e.target.value })}
            placeholder="Variable examples (comma-separated, e.g. Pankaj Ji, YEG-DEL)"
            className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
          />

          <input
            value={form.footer}
            onChange={(e) => setForm({ ...form, footer: e.target.value })}
            placeholder="Optional footer (max 60 chars)"
            className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
          />

          <div className="grid grid-cols-2 gap-2">
            <select
              value={form.buttonType}
              onChange={(e) => setForm({ ...form, buttonType: e.target.value })}
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="QUICK_REPLY">Quick Reply Button</option>
              <option value="URL">Website URL Button</option>
              <option value="PHONE_NUMBER">Call Phone Button</option>
            </select>
            <input
              value={form.buttonText}
              onChange={(e) => setForm({ ...form, buttonText: e.target.value })}
              placeholder="Optional button label"
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
          </div>

          {form.buttonText.trim() && form.buttonType !== 'QUICK_REPLY' && (
            <input
              value={form.buttonValue}
              onChange={(e) => setForm({ ...form, buttonValue: e.target.value })}
              placeholder={form.buttonType === 'URL' ? 'https://www.gurujitravel.online' : '+17802632221'}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent)] text-white py-2.5 text-xs font-semibold hover:opacity-90 transition cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            {submitting ? 'Submitting to Meta...' : 'Submit for Meta Approval'}
          </button>
        </form>
      </div>
    </div>
  );
}
