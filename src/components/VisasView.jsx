import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarDays,
  Check,
  CreditCard,
  ExternalLink,
  Link2,
  Plane,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';

const VISA_TYPES = [
  'Visitor Visa',
  'Super Visa',
  'Study Permit',
  'Work Permit',
  'PR / Spousal',
  'India e-Visa',
  'Other',
];

const VISA_STAGES = [
  'Docs Pending',
  'Docs Collected',
  'Biometrics Scheduled',
  'Medical Scheduled',
  'Submitted',
  'Approved',
  'Passport Stamped',
  'Refused',
];

const STAGE_STYLE = {
  'Docs Pending': 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25',
  'Docs Collected': 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25',
  'Biometrics Scheduled': 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/25',
  'Medical Scheduled': 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/25',
  Submitted: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/25',
  Approved: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
  'Passport Stamped': 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  Refused: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25',
};

export function VisasView({ onDataMutated }) {
  const [subTab, setSubTab] = useState('visas');
  const [visas, setVisas] = useState([]);
  const [leads, setLeads] = useState([]);
  const [reminders, setReminders] = useState(null);
  const [recTemplates, setRecTemplates] = useState([]);
  const [tableReady, setTableReady] = useState(true);
  const [migrationHint, setMigrationHint] = useState('');
  const [loading, setLoading] = useState(true);
  const [stageFilter, setStageFilter] = useState('All');
  const [expandedId, setExpandedId] = useState(null);
  const [showNew, setShowNew] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState({ type: '', text: '' });

  const [form, setForm] = useState({
    lead_id: '',
    client_name: '',
    phone: '',
    email: '',
    visa_type: 'Super Visa',
    applying_from: 'India',
    destination_country: 'Canada',
    stage: 'Docs Pending',
    appointment_type: 'Biometrics',
    appointment_date: '',
    fee_cad: '',
    amount_paid_cad: '',
    notes: '',
  });

  const flash = (type, text) => {
    setNotice({ type, text });
    if (text) setTimeout(() => setNotice({ type: '', text: '' }), 5000);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [vRes, rRes, lRes, tRes] = await Promise.all([
        api.getVisas({ stage: stageFilter }),
        api.getRemindersPreview(7).catch(() => null),
        api.getLeads({ limit: 150 }).catch(() => []),
        api.getRecommendedReminderTemplates().catch(() => null),
      ]);
      setVisas(vRes.visas || []);
      setTableReady(vRes.tableReady !== false);
      setMigrationHint(vRes.migrationRequired || '');
      if (rRes?.ok) setReminders(rRes);
      if (tRes?.ok) setRecTemplates(tRes.templates || []);
      setLeads(Array.isArray(lRes) ? lRes : lRes?.leads || []);
    } catch (err) {
      flash('err', err.message || 'Could not load visas.');
    } finally {
      setLoading(false);
    }
  }, [stageFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const kpis = useMemo(() => {
    const active = visas.filter((v) => !['Approved', 'Passport Stamped', 'Refused'].includes(v.stage)).length;
    const docsPending = visas.filter((v) => v.stage === 'Docs Pending').length;
    const appointments = visas.filter((v) => ['Biometrics Scheduled', 'Medical Scheduled'].includes(v.stage)).length;
    const submitted = visas.filter((v) => v.stage === 'Submitted').length;
    const approved = visas.filter((v) => ['Approved', 'Passport Stamped'].includes(v.stage)).length;
    return { active, docsPending, appointments, submitted, approved };
  }, [visas]);

  const handleSelectLead = (id) => {
    const l = leads.find((x) => x.id === id);
    if (!l) {
      setForm((prev) => ({ ...prev, lead_id: id }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      lead_id: id,
      client_name: l.client_name || '',
      phone: l.phone || '',
      email: l.email || '',
    }));
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.client_name.trim()) {
      flash('err', 'Client name is required.');
      return;
    }
    setBusyId('create');
    try {
      const res = await api.createVisa({
        ...form,
        lead_id: form.lead_id || null,
        appointment_date: form.appointment_date || null,
        fee_cad: Number(form.fee_cad || 0),
        amount_paid_cad: Number(form.amount_paid_cad || 0),
      });
      flash('ok', `Created visa application ${res.visa?.visa_ref || ''}.`);
      setShowNew(false);
      setForm({
        lead_id: '',
        client_name: '',
        phone: '',
        email: '',
        visa_type: 'Super Visa',
        applying_from: 'India',
        destination_country: 'Canada',
        stage: 'Docs Pending',
        appointment_type: 'Biometrics',
        appointment_date: '',
        fee_cad: '',
        amount_paid_cad: '',
        notes: '',
      });
      await loadAll();
      onDataMutated?.();
    } catch (err) {
      flash('err', err.message);
    } finally {
      setBusyId('');
    }
  };

  const handlePatch = async (id, patch) => {
    setBusyId(id);
    try {
      await api.updateVisa(id, patch);
      await loadAll();
      onDataMutated?.();
    } catch (err) {
      flash('err', err.message);
    } finally {
      setBusyId('');
    }
  };

  const toggleChecklist = (v, idx) => {
    const next = (Array.isArray(v.checklist_json) ? v.checklist_json : []).map((item, i) =>
      i === idx ? { ...item, done: !item.done } : item
    );
    handlePatch(v.id, { checklist_json: next });
  };

  const handleDelete = async (v) => {
    if (!window.confirm(`Delete visa application ${v.visa_ref}?`)) return;
    setBusyId(v.id);
    try {
      await api.deleteVisa(v.id);
      flash('ok', `Deleted ${v.visa_ref}.`);
      await loadAll();
    } catch (err) {
      flash('err', err.message);
    } finally {
      setBusyId('');
    }
  };

  const sendReminder = async (item) => {
    if (!item.phone) {
      flash('err', `No phone number saved for ${item.client_name}.`);
      return;
    }
    setBusyId(item.id);
    try {
      await api.sendReminderWhatsApp({
        phone: item.phone,
        message: item.message,
        client_name: item.client_name,
        kind: item.kind,
      });
      flash('ok', `Sent ${item.kind} reminder to ${item.client_name} (${item.phone}).`);
      onDataMutated?.();
    } catch (err) {
      flash('err', err.message || 'Could not send reminder.');
    } finally {
      setBusyId('');
    }
  };

  const submitRecTemplate = async (name = '') => {
    setBusyId(`tpl_${name || 'all'}`);
    try {
      const res = await api.submitRecommendedReminderTemplate(name);
      if (!res.ok) {
        const firstErr = (res.results || []).find((r) => !r.ok)?.error;
        throw new Error(firstErr || 'Template submission failed.');
      }
      flash('ok', `Submitted ${name || 'all reminder templates'} to Meta for real review.`);
      await loadAll();
    } catch (err) {
      flash('err', err.message || 'Could not submit template to Meta.');
    } finally {
      setBusyId('');
    }
  };

  const reminderSections = [
    { key: 'payments', title: 'Pending / Partial Payments', icon: CreditCard, items: reminders?.paymentReminders || [] },
    { key: 'journeys', title: 'Upcoming Journeys (Next 7 Days)', icon: Plane, items: reminders?.journeyReminders || [] },
    { key: 'visas', title: 'Visa Appointments (Next 7 Days)', icon: CalendarDays, items: reminders?.visaReminders || [] },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
            Visas & Reminders
          </h1>
          <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
            Track IRCC / BLS visa applications, document checklists, and send payment / journey / appointment reminders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-[10px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
            <button
              onClick={() => setSubTab('visas')}
              className={`px-3 py-1 rounded-[7px] text-[12px] font-medium cursor-pointer flex items-center gap-1.5 ${
                subTab === 'visas'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" /> Visa Tracker
            </button>
            <button
              onClick={() => setSubTab('reminders')}
              className={`px-3 py-1 rounded-[7px] text-[12px] font-medium cursor-pointer flex items-center gap-1.5 ${
                subTab === 'reminders'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Bell className="w-3.5 h-3.5" /> Reminders
              <span className="text-[11px] text-[var(--accent)] tabular-nums">
                {reminders?.counts?.total || 0}
              </span>
            </button>
          </div>
          {subTab === 'visas' && (
            <button
              onClick={() => setShowNew((v) => !v)}
              className="mac-btn-primary px-3.5 py-2 rounded-[10px] text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {showNew ? 'Close' : 'New Visa'}
            </button>
          )}
          <button onClick={loadAll} className="mac-btn-secondary p-2 rounded-[10px] cursor-pointer" title="Refresh">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {!tableReady && migrationHint && subTab === 'visas' && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-[12px] text-amber-700 dark:text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{migrationHint} (Temporary in-memory mode active until SQL migration is applied.)</span>
        </div>
      )}

      {notice.text && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-[12.5px] flex items-center justify-between ${
            notice.type === 'err'
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice({ type: '', text: '' })} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {subTab === 'visas' ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { label: 'Active Cases', value: kpis.active },
              { label: 'Docs Pending', value: kpis.docsPending },
              { label: 'Appointments', value: kpis.appointments },
              { label: 'Submitted', value: kpis.submitted },
              { label: 'Approved / Stamped', value: kpis.approved },
            ].map((k) => (
              <div key={k.label} className="mac-surface rounded-[14px] p-3.5">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">{k.label}</div>
                <div className="text-xl font-semibold text-[var(--text-primary)] mt-1 tabular-nums">{k.value}</div>
              </div>
            ))}
          </div>

          {showNew && (
            <form onSubmit={handleCreate} className="mac-surface rounded-[16px] p-5 space-y-3">
              <h2 className="text-[14.5px] font-semibold text-[var(--text-primary)]">New Visa Application</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <select
                  value={form.lead_id}
                  onChange={(e) => handleSelectLead(e.target.value)}
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                >
                  <option value="">— Link CRM Lead (optional) —</option>
                  {leads.map((l) => (
                    <option key={l.id} value={l.id}>{l.client_name}</option>
                  ))}
                </select>
                <input
                  value={form.client_name}
                  onChange={(e) => setForm({ ...form, client_name: e.target.value })}
                  placeholder="Client Name *"
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                />
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="Phone / WhatsApp"
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                />
                <select
                  value={form.visa_type}
                  onChange={(e) => setForm({ ...form, visa_type: e.target.value })}
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                >
                  {VISA_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                <input
                  value={form.applying_from}
                  onChange={(e) => setForm({ ...form, applying_from: e.target.value })}
                  placeholder="Applying From (e.g. India)"
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                />
                <input
                  value={form.destination_country}
                  onChange={(e) => setForm({ ...form, destination_country: e.target.value })}
                  placeholder="Destination Country"
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                />
                <input
                  type="date"
                  value={form.appointment_date}
                  onChange={(e) => setForm({ ...form, appointment_date: e.target.value })}
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                />
                <select
                  value={form.appointment_type}
                  onChange={(e) => setForm({ ...form, appointment_type: e.target.value })}
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                >
                  <option value="Biometrics">Biometrics</option>
                  <option value="Medical Exam">Medical Exam</option>
                  <option value="Interview">Interview</option>
                  <option value="Passport Submission">Passport Submission</option>
                </select>
                <input
                  type="number"
                  value={form.fee_cad}
                  onChange={(e) => setForm({ ...form, fee_cad: e.target.value })}
                  placeholder="Total Fee (CAD)"
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                />
                <input
                  type="number"
                  value={form.amount_paid_cad}
                  onChange={(e) => setForm({ ...form, amount_paid_cad: e.target.value })}
                  placeholder="Amount Paid (CAD)"
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px]"
                />
                <input
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Notes (e.g. Parents Super Visa)"
                  className="mac-input px-3 py-2 rounded-[9px] text-[12.5px] sm:col-span-2"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowNew(false)} className="mac-btn-secondary px-3.5 py-2 rounded-[9px] text-[12px] cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={busyId === 'create'} className="mac-btn-primary px-4 py-2 rounded-[9px] text-[12px] font-medium cursor-pointer">
                  {busyId === 'create' ? 'Saving...' : 'Create Visa Case'}
                </button>
              </div>
            </form>
          )}

          <div className="flex flex-wrap gap-1.5">
            {['All', ...VISA_STAGES].map((st) => (
              <button
                key={st}
                onClick={() => setStageFilter(st)}
                className={`px-3 py-1 rounded-full text-[11.5px] font-medium cursor-pointer border transition ${
                  stageFilter === st
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/30'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {loading ? (
              <div className="mac-surface rounded-[14px] p-8 text-center text-[12.5px] text-[var(--text-muted)]">Loading...</div>
            ) : visas.length === 0 ? (
              <div className="mac-surface rounded-[14px] p-8 text-center text-[12.5px] text-[var(--text-muted)]">
                No visa applications tracked yet. Click <strong>New Visa</strong> to add one with an automatic document checklist.
              </div>
            ) : (
              visas.map((v) => {
                const list = Array.isArray(v.checklist_json) ? v.checklist_json : [];
                const doneCount = list.filter((x) => x.done).length;
                const open = expandedId === v.id;
                const bal = Math.max(0, Number(v.fee_cad || 0) - Number(v.amount_paid_cad || 0));
                return (
                  <div key={v.id} className="mac-surface rounded-[14px] overflow-hidden">
                    <button
                      onClick={() => setExpandedId(open ? null : v.id)}
                      className="w-full px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">{v.client_name}</span>
                          <span className="text-[11px] text-[var(--text-muted)]">{v.visa_ref}</span>
                          <span className={`text-[10.5px] font-medium px-2 py-0.5 rounded-full border ${STAGE_STYLE[v.stage] || ''}`}>
                            {v.stage}
                          </span>
                        </div>
                        <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                          {v.visa_type} · {v.applying_from} → {v.destination_country} · Docs {doneCount}/{list.length}
                          {v.appointment_date ? ` · Appt: ${v.appointment_date}` : ''}
                        </div>
                      </div>
                      <div className="text-right text-[12px]">
                        <div className="font-semibold text-[var(--text-primary)] tabular-nums">
                          CAD ${Number(v.amount_paid_cad || 0).toFixed(0)} / ${Number(v.fee_cad || 0).toFixed(0)}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">{bal > 0 ? `Due $${bal.toFixed(0)}` : v.payment_status}</div>
                      </div>
                    </button>

                    {open && (
                      <div className="px-4 pb-4 pt-3 border-t border-[var(--border-hairline)] space-y-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <div>
                            <label className="text-[10.5px] text-[var(--text-muted)] block">Stage</label>
                            <select
                              value={v.stage}
                              onChange={(e) => handlePatch(v.id, { stage: e.target.value })}
                              className="mac-input mt-0.5 px-2.5 py-1.5 rounded-lg text-[12px]"
                            >
                              {VISA_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="text-[10.5px] text-[var(--text-muted)] block">Appointment Date</label>
                            <input
                              type="date"
                              value={v.appointment_date || ''}
                              onChange={(e) => handlePatch(v.id, { appointment_date: e.target.value || null })}
                              className="mac-input mt-0.5 px-2.5 py-1.5 rounded-lg text-[12px]"
                            />
                          </div>
                          <div>
                            <label className="text-[10.5px] text-[var(--text-muted)] block">Amount Paid (CAD)</label>
                            <input
                              type="number"
                              defaultValue={v.amount_paid_cad || 0}
                              onBlur={(e) =>
                                handlePatch(v.id, {
                                  amount_paid_cad: Number(e.target.value || 0),
                                  current_fee: Number(v.fee_cad || 0),
                                })
                              }
                              className="mac-input mt-0.5 w-28 px-2.5 py-1.5 rounded-lg text-[12px]"
                            />
                          </div>
                        </div>

                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                            Document Checklist ({doneCount}/{list.length})
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {list.map((item, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => toggleChecklist(v, idx)}
                                className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-left text-[12px] cursor-pointer transition ${
                                  item.done
                                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--text-primary)]'
                                }`}
                              >
                                <span className={`w-4 h-4 rounded flex items-center justify-center border ${item.done ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-[var(--border-strong)]'}`}>
                                  {item.done && <Check className="w-3 h-3" />}
                                </span>
                                <span className={item.done ? 'line-through opacity-80' : ''}>{item.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const res = await api.getVisaTrackerLink(v.id);
                                  if (!res?.trackerUrl) throw new Error('Could not generate tracker link.');
                                  if (navigator?.clipboard?.writeText) {
                                    await navigator.clipboard.writeText(res.trackerUrl);
                                    flash('ok', `Client tracker link copied for ${v.visa_ref}!`);
                                  } else {
                                    window.prompt('Copy visa tracker link:', res.trackerUrl);
                                  }
                                } catch (err) {
                                  flash('err', err.message || 'Could not copy tracker link.');
                                }
                              }}
                              className="mac-btn-secondary px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                            >
                              <Link2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                              Copy Tracker Link
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const res = await api.getVisaTrackerLink(v.id);
                                  if (!res?.trackerUrl) throw new Error('Could not generate tracker link.');
                                  window.open(res.trackerUrl, '_blank', 'noopener,noreferrer');
                                } catch (err) {
                                  flash('err', err.message || 'Could not open tracker link.');
                                }
                              }}
                              className="mac-btn-secondary px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Client View
                            </button>
                          </div>
                          <button
                            onClick={() => handleDelete(v)}
                            className="text-[12px] text-rose-500 hover:text-rose-600 flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Delete Case
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      ) : (
        <div className="space-y-4">
          {/* 24/7 Meta UTILITY Reminder Templates */}
          {recTemplates.length > 0 && (
            <div className="mac-surface rounded-[16px] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    24/7 WhatsApp Reminder Templates (Meta UTILITY)
                  </h2>
                  <p className="text-[11.5px] text-[var(--text-muted)]">
                    Submit to Meta for real approval so payment, journey &amp; visa reminders work outside the 24-hour chat window.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {recTemplates.map((tpl) => {
                  const statusCls =
                    tpl.status === 'APPROVED'
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                      : tpl.status === 'PENDING'
                        ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25'
                        : tpl.status === 'REJECTED'
                          ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25'
                          : 'bg-zinc-500/10 text-[var(--text-secondary)] border-zinc-500/20';
                  return (
                    <div
                      key={tpl.name}
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 flex flex-col justify-between gap-2.5"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-semibold text-[var(--text-primary)] truncate">{tpl.label}</span>
                          <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border shrink-0 ${statusCls}`}>
                            {tpl.status}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)] font-mono">{tpl.name} ({tpl.language})</div>
                        <p className="text-[11px] text-[var(--text-secondary)] line-clamp-3">{tpl.body}</p>
                      </div>
                      {tpl.status === 'NOT_SUBMITTED' && (
                        <button
                          disabled={busyId === `tpl_${tpl.name}`}
                          onClick={() => submitRecTemplate(tpl.name)}
                          className="mac-btn-secondary w-full py-1.5 rounded-lg text-[11.5px] font-medium cursor-pointer"
                        >
                          {busyId === `tpl_${tpl.name}` ? 'Submitting...' : 'Submit to Meta'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {reminderSections.map(({ key, title, icon: Icon, items }) => (
            <div key={key} className="mac-surface rounded-[16px] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Icon className="w-4 h-4 text-[var(--accent)]" /> {title}
                </h2>
                <span className="text-[11.5px] font-medium text-[var(--text-muted)] tabular-nums">
                  {items.length} ready
                </span>
              </div>
              {items.length === 0 ? (
                <div className="text-[12px] text-[var(--text-muted)] py-3">No reminders due right now.</div>
              ) : (
                <div className="space-y-2">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 flex flex-wrap items-start justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                          {item.client_name} · <span className="text-[var(--text-muted)] font-normal">{item.ref}</span>
                          {item.phone && <span className="text-[var(--text-muted)] font-normal"> · {item.phone}</span>}
                        </div>
                        <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">{item.message}</p>
                      </div>
                      <button
                        disabled={busyId === item.id || !item.phone}
                        onClick={() => sendReminder(item)}
                        className="mac-btn-primary px-3 py-1.5 rounded-lg text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <Send className="w-3 h-3" />
                        {busyId === item.id ? 'Sending...' : 'Send WA'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
