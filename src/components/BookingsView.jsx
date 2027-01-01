import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X, Sparkles } from 'lucide-react';
import { api } from '../api';

const SERVICES = ['All', 'Flight', 'Holiday Package', 'Visa', 'Hotel'];
const BOOKING_STATUSES = ['Confirmed', 'In Progress', 'Pending Docs', 'Completed', 'Cancelled'];
const PAYMENT_STATUSES = ['Paid', 'Partial', 'Pending', 'Refunded'];
const SOURCES = ['WhatsApp', 'Facebook', 'Instagram', 'Referral', 'Walk-in', 'Website'];

const EMPTY_FORM = {
  client_name: '',
  phone: '',
  email: '',
  service_type: 'Flight',
  origin_city: 'Toronto (YYZ)',
  destination: '',
  travel_date: '',
  airline_or_provider: '',
  lead_source: 'WhatsApp',
  amount_cad: '',
  amount_paid_cad: '',
  payment_due_date: '',
  profit_cad: '',
  payment_status: 'Pending',
  booking_status: 'Confirmed',
  notes: '',
};

function getBalanceDue(b) {
  const total = Math.max(0, Number(b?.amount_cad || 0));
  const paid = Math.max(0, Number(b?.amount_paid_cad || 0));
  if (b?.payment_status === 'Paid' || b?.payment_status === 'Refunded') return 0;
  return Number(Math.max(0, total - paid).toFixed(2));
}

export function BookingsView({ onDataMutated, onAskAI }) {
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [serviceFilter, setServiceFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [attribution, setAttribution] = useState(null);
  const [editingPayment, setEditingPayment] = useState(null);
  const [savingPayment, setSavingPayment] = useState(false);
  const [insights, setInsights] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const [data, attr, growth] = await Promise.all([
        api.getBookings({
          service_type: serviceFilter,
          ...(search.trim() ? { search: search.trim() } : {}),
        }),
        api.getBookingsAttribution().catch(() => null),
        api.getGrowthInsights().catch(() => null),
      ]);
      setRows(data);
      if (attr?.ok) setAttribution(attr);
      if (growth?.ok) setInsights(growth);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [serviceFilter]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    load();
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const total = Number(form.amount_cad) || 0;
      const paid =
        form.amount_paid_cad !== ''
          ? Math.max(0, Number(form.amount_paid_cad) || 0)
          : form.payment_status === 'Paid'
            ? total
            : 0;
      await api.createBooking({
        ...form,
        amount_cad: total,
        amount_paid_cad: paid,
        payment_due_date: form.payment_due_date || null,
      });
      setShowModal(false);
      setForm(EMPTY_FORM);
      await load();
      onDataMutated?.();
    } catch (err) {
      window.alert(err.message || 'Could not create booking.');
    } finally {
      setSaving(false);
    }
  };

  const openPaymentEditor = (b) => {
    setEditingPayment({
      id: b.id,
      booking_ref: b.booking_ref,
      client_name: b.client_name,
      amount_cad: Number(b.amount_cad || 0),
      amount_paid_cad: b.amount_paid_cad !== null && b.amount_paid_cad !== undefined ? String(b.amount_paid_cad) : '0',
      payment_due_date: b.payment_due_date || '',
      payment_status: b.payment_status || 'Pending',
    });
  };

  const handleSavePayment = async (e) => {
    e.preventDefault();
    if (!editingPayment) return;
    setSavingPayment(true);
    try {
      const total = Number(editingPayment.amount_cad || 0);
      const rawPaid = Number(editingPayment.amount_paid_cad || 0);
      const paid = editingPayment.payment_status === 'Paid' && rawPaid === 0 && total > 0 ? total : Math.max(0, rawPaid);
      await api.updateBooking(editingPayment.id, {
        amount_paid_cad: paid,
        payment_due_date: editingPayment.payment_due_date || null,
        payment_status: editingPayment.payment_status,
      });
      setEditingPayment(null);
      await load();
      onDataMutated?.();
    } catch (err) {
      window.alert(err.message || 'Could not update payment details.');
    } finally {
      setSavingPayment(false);
    }
  };

  const handleQuickStatus = async (id, booking_status) => {
    try {
      await api.updateBooking(id, { booking_status });
      await load();
      onDataMutated?.();
    } catch (err) {
      window.alert(err.message || 'Could not update booking status.');
    }
  };

  const handleDelete = async (id, ref) => {
    if (!window.confirm(`Delete booking ${ref}?`)) return;
    try {
      await api.deleteBooking(id);
      await load();
      onDataMutated?.();
    } catch (err) {
      window.alert(err.message || 'Could not delete booking.');
    }
  };

  return (
    <div className="glass-panel rounded-[26px] p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Supabase Bookings</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Canada-India & International Flights, Visas, Hotels, and Holiday Packages
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => onAskAI('Summarize all pending payment bookings and upcoming flights this month.')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.04] border border-white/[0.1] hover:border-emerald-400/40 text-xs font-medium text-zinc-200 transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-lime-300" />
            Ask AI
          </button>
          <button
            onClick={() => setShowModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 font-semibold text-xs shadow-[0_0_24px_rgba(74,222,128,0.35)] hover:brightness-110 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Booking
          </button>
        </div>
      </div>

      {/* Source & Ad -> Actual Bookings Attribution */}
      {attribution && (
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-white">Source & Ad → Actual Bookings Attribution</div>
              <div className="text-[11px] text-zinc-400">
                Real conversion from Enquiries → Quoted → Paid Bookings (CAD Revenue & Profit)
              </div>
            </div>
            <div className="text-[11px] text-zinc-300 tabular-nums">
              {attribution.totals?.leads || 0} enquiries → <strong>{attribution.totals?.bookings || 0} bookings</strong> ({attribution.totals?.conversionPct || 0}%) · Revenue: <strong>${Number(attribution.totals?.revenueCad || 0).toFixed(2)}</strong> · Profit: <strong>${Number(attribution.totals?.profitCad || 0).toFixed(2)}</strong>
              {attribution.ads?.spendCad > 0 && (
                <>
                  {' '}· 30d Ad Spend: <strong>${Number(attribution.ads.spendCad).toFixed(2)}</strong>
                  {attribution.ads.costPerBooking != null && (
                    <> · Cost/Booking: <strong>${Number(attribution.ads.costPerBooking).toFixed(2)}</strong></>
                  )}
                  {attribution.ads.roas != null && (
                    <> · ROAS: <strong className="text-emerald-300">{attribution.ads.roas}x</strong></>
                  )}
                </>
              )}
            </div>
          </div>
          {attribution.bySource?.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {attribution.bySource.map((s) => (
                <div key={s.key} className="rounded-xl bg-black/25 border border-white/[0.06] p-2.5 text-xs">
                  <div className="font-semibold text-white truncate">{s.key}</div>
                  <div className="text-[10.5px] text-zinc-400 mt-0.5 tabular-nums">
                    {s.leads} leads · {s.bookings} booked ({s.conversionPct}%)
                  </div>
                  <div className="text-[11px] font-semibold text-emerald-300 mt-1 tabular-nums">
                    ${Number(s.revenueCad || 0).toFixed(0)} rev
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Prioritized Growth & Ad-Waste Action Feed (matches MCP get_growth_insights) */}
      {insights?.actions?.length > 0 && (
        <div className="rounded-2xl border border-amber-400/20 bg-amber-500/[0.04] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-white">Growth & Ad-Waste Action Feed</div>
              <div className="text-[11px] text-zinc-400">
                {insights.summary?.staleHotLeadsCount || 0} stale hot leads · {insights.summary?.unansweredQuotesCount || 0} unanswered quotes · {insights.summary?.pendingPaymentsCount || 0} pending balances · {insights.summary?.wastedAdCampaignsCount || 0} ad-waste alerts
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {insights.actions.slice(0, 6).map((a, idx) => (
              <div
                key={`${a.category}-${a.targetId || idx}`}
                className="rounded-xl bg-black/30 border border-white/[0.07] p-3 flex flex-col justify-between gap-2"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded ${
                        a.priority === 'HIGH'
                          ? 'bg-rose-500/20 text-rose-300'
                          : a.priority === 'MEDIUM'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {a.priority}
                    </span>
                    <span className="text-xs font-semibold text-white truncate">{a.title}</span>
                  </div>
                  <div className="text-[11px] text-zinc-400 leading-snug">{a.detail}</div>
                </div>
                {onAskAI && a.aiPrompt && (
                  <button
                    type="button"
                    onClick={() => onAskAI(a.aiPrompt)}
                    className="self-start inline-flex items-center gap-1 text-[11px] font-medium text-lime-300 hover:underline cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" /> Ask MAYA
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {SERVICES.map((srv) => (
            <button
              key={srv}
              onClick={() => setServiceFilter(srv)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                serviceFilter === srv
                  ? 'emerald-glow-border bg-emerald-950/60 text-white'
                  : 'bg-white/[0.03] border border-white/[0.07] text-zinc-400 hover:text-white'
              }`}
            >
              {srv}
            </button>
          ))}
        </div>

        <form onSubmit={handleSearchSubmit} className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search client, ref, destination..."
            className="w-full pl-10 pr-4 py-2 rounded-full bg-[#09100C] border border-white/[0.08] text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-400/40"
          />
        </form>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-white/[0.08] text-zinc-400">
              <th className="pb-3 font-medium">Ref & Client</th>
              <th className="pb-3 font-medium">Service</th>
              <th className="pb-3 font-medium">Route / Provider</th>
              <th className="pb-3 font-medium">Travel Date</th>
              <th className="pb-3 font-medium">Source</th>
              <th className="pb-3 font-medium text-right">Amount / Profit</th>
              <th className="pb-3 font-medium">Payment</th>
              <th className="pb-3 font-medium">Status</th>
              <th className="pb-3 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {loading ? (
              <tr>
                <td colSpan={9} className="py-10 text-center text-zinc-500">
                  Loading bookings...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-10 text-center text-zinc-500">
                  No bookings found. Add one manually or ask Guruji AI!
                </td>
              </tr>
            ) : (
              rows.map((b) => (
                <tr key={b.id} className="hover:bg-white/[0.025] transition">
                  <td className="py-3.5 pr-3">
                    <div className="font-semibold text-white">{b.client_name}</div>
                    <div className="text-[11px] text-emerald-400/80">{b.booking_ref}</div>
                  </td>
                  <td className="py-3.5 pr-3 text-zinc-200">{b.service_type}</td>
                  <td className="py-3.5 pr-3">
                    <div className="text-zinc-200">
                      {b.origin_city ? `${b.origin_city} → ` : ''}
                      {b.destination}
                    </div>
                    <div className="text-[11px] text-zinc-500">{b.airline_or_provider || '—'}</div>
                  </td>
                  <td className="py-3.5 pr-3 text-zinc-300 tabular-nums">{b.travel_date || 'TBD'}</td>
                  <td className="py-3.5 pr-3 text-zinc-400">{b.lead_source}</td>
                  <td className="py-3.5 pr-3 text-right tabular-nums">
                    <div className="font-semibold text-white">${Number(b.amount_cad || 0).toLocaleString()}</div>
                    <div className="text-[11px] text-emerald-400">
                      +${Number(b.profit_cad || 0).toLocaleString()} profit
                    </div>
                  </td>
                  <td className="py-3.5 pr-3">
                    {(() => {
                      const bal = getBalanceDue(b);
                      const paid = Math.max(0, Number(b.amount_paid_cad || 0));
                      const overdue =
                        bal > 0 && b.payment_due_date && b.payment_due_date < new Date().toISOString().slice(0, 10);
                      return (
                        <div className="space-y-0.5 tabular-nums">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={
                                b.payment_status === 'Paid'
                                  ? 'text-emerald-400 font-medium'
                                  : overdue
                                    ? 'text-rose-400 font-medium'
                                    : 'text-amber-300 font-medium'
                              }
                            >
                              {b.payment_status}
                            </span>
                            <button
                              type="button"
                              onClick={() => openPaymentEditor(b)}
                              className="p-0.5 text-zinc-500 hover:text-emerald-300 transition cursor-pointer"
                              title="Edit paid amount & due date"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          </div>
                          {b.payment_status !== 'Paid' && b.payment_status !== 'Refunded' && (
                            <div className="text-[10.5px] text-zinc-400">
                              Paid ${paid.toLocaleString()} ·{' '}
                              <span className={bal > 0 ? (overdue ? 'text-rose-400' : 'text-amber-300') : 'text-zinc-400'}>
                                Bal ${bal.toLocaleString()}
                              </span>
                            </div>
                          )}
                          {b.payment_due_date && b.payment_status !== 'Paid' && (
                            <div className={`text-[10px] ${overdue ? 'text-rose-400 font-medium' : 'text-zinc-500'}`}>
                              Due {b.payment_due_date}{overdue ? ' (overdue)' : ''}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </td>
                  <td className="py-3.5 pr-3">
                    <select
                      value={b.booking_status}
                      onChange={(e) => handleQuickStatus(b.id, e.target.value)}
                      className="bg-[#0A120D] border border-white/[0.1] rounded-lg px-2 py-1 text-[11px] text-zinc-200 focus:outline-none focus:border-emerald-400/40"
                    >
                      {BOOKING_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3.5 text-right">
                    <button
                      onClick={() => handleDelete(b.id, b.booking_ref)}
                      className="p-1.5 text-zinc-500 hover:text-red-400 transition cursor-pointer"
                      title="Delete booking"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add Booking Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="glass-panel rounded-[24px] w-full max-w-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-lg text-white">Add New Booking</h2>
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
              <select
                value={form.service_type}
                onChange={(e) => setForm({ ...form, service_type: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              >
                {SERVICES.filter((s) => s !== 'All').map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                value={form.lead_source}
                onChange={(e) => setForm({ ...form, lead_source: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              >
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    Source: {s}
                  </option>
                ))}
              </select>
              <input
                placeholder="Origin City (e.g. Toronto YYZ)"
                value={form.origin_city}
                onChange={(e) => setForm({ ...form, origin_city: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <input
                required
                placeholder="Destination / Visa Type *"
                value={form.destination}
                onChange={(e) => setForm({ ...form, destination: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <input
                type="date"
                value={form.travel_date}
                onChange={(e) => setForm({ ...form, travel_date: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <input
                placeholder="Airline / Hotel / Provider"
                value={form.airline_or_provider}
                onChange={(e) => setForm({ ...form, airline_or_provider: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <input
                type="number"
                placeholder="Amount (CAD)"
                value={form.amount_cad}
                onChange={(e) => setForm({ ...form, amount_cad: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Profit (CAD)"
                value={form.profit_cad}
                onChange={(e) => setForm({ ...form, profit_cad: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Amount Paid (CAD)"
                value={form.amount_paid_cad}
                onChange={(e) => setForm({ ...form, amount_paid_cad: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <label className="flex flex-col gap-1 text-[10.5px] text-zinc-400">
                <span>Payment Due Date (for T-48h reminder)</span>
                <input
                  type="date"
                  value={form.payment_due_date}
                  onChange={(e) => setForm({ ...form, payment_due_date: e.target.value })}
                  className="px-3.5 py-2 rounded-xl bg-[#09100C] border border-white/[0.1] text-xs text-white"
                />
              </label>
              <select
                value={form.payment_status}
                onChange={(e) => {
                  const nextStatus = e.target.value;
                  setForm((prev) => ({
                    ...prev,
                    payment_status: nextStatus,
                    amount_paid_cad:
                      nextStatus === 'Paid' && !prev.amount_paid_cad && prev.amount_cad
                        ? prev.amount_cad
                        : prev.amount_paid_cad,
                  }));
                }}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              >
                {PAYMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    Payment: {s}
                  </option>
                ))}
              </select>
              <select
                value={form.booking_status}
                onChange={(e) => setForm({ ...form, booking_status: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              >
                {BOOKING_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    Status: {s}
                  </option>
                ))}
              </select>
            </div>

            <textarea
              rows={2}
              placeholder="Notes (baggage, visa docs, special requests...)"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-xs text-white"
            />

            {form.amount_cad !== '' && (
              <div className="text-[11px] text-zinc-400 tabular-nums">
                Total: <strong className="text-white">${Number(form.amount_cad || 0).toFixed(2)}</strong> · Paid:{' '}
                <strong className="text-emerald-300">
                  ${Number(form.amount_paid_cad || (form.payment_status === 'Paid' ? form.amount_cad : 0)).toFixed(2)}
                </strong>{' '}
                · Balance Due:{' '}
                <strong className="text-amber-300">
                  $
                  {getBalanceDue({
                    amount_cad: form.amount_cad,
                    amount_paid_cad: form.amount_paid_cad,
                    payment_status: form.payment_status,
                  }).toFixed(2)}
                </strong>
              </div>
            )}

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
                {saving ? 'Saving...' : 'Save to Supabase'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Payment Installment Modal */}
      {editingPayment && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePayment}
            className="glass-panel rounded-[24px] w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display font-bold text-base text-white">Update Payment</h2>
                <p className="text-[11px] text-zinc-400">
                  {editingPayment.booking_ref} · {editingPayment.client_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPayment(null)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between rounded-xl bg-black/25 border border-white/[0.06] px-3.5 py-2.5 tabular-nums">
                <span className="text-zinc-400">Total Amount</span>
                <span className="font-semibold text-white">${editingPayment.amount_cad.toFixed(2)} CAD</span>
              </div>

              <label className="block space-y-1 text-zinc-400">
                <span>Payment Status</span>
                <select
                  value={editingPayment.payment_status}
                  onChange={(e) => {
                    const nextStatus = e.target.value;
                    setEditingPayment((prev) => ({
                      ...prev,
                      payment_status: nextStatus,
                      amount_paid_cad:
                        nextStatus === 'Paid' ? String(prev.amount_cad) : prev.amount_paid_cad,
                    }));
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
                >
                  {PAYMENT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-zinc-400">
                <span>Amount Paid (CAD)</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editingPayment.amount_paid_cad}
                  onChange={(e) =>
                    setEditingPayment((prev) => ({ ...prev, amount_paid_cad: e.target.value }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
                />
              </label>

              <label className="block space-y-1 text-zinc-400">
                <span>Payment Due Date (used by automated T-48h reminder)</span>
                <input
                  type="date"
                  value={editingPayment.payment_due_date}
                  onChange={(e) =>
                    setEditingPayment((prev) => ({ ...prev, payment_due_date: e.target.value }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
                />
              </label>

              <div className="flex justify-between px-1 text-[11px] tabular-nums">
                <span className="text-zinc-400">Balance Due</span>
                <span className="font-semibold text-amber-300">
                  ${getBalanceDue(editingPayment).toFixed(2)} CAD
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingPayment(null)}
                className="px-4 py-2 rounded-full bg-white/[0.05] text-xs text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPayment}
                className="px-5 py-2 rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 font-semibold text-xs cursor-pointer"
              >
                {savingPayment ? 'Saving...' : 'Save Payment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
