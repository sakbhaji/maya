import React, { useEffect, useState } from 'react';
import { Plus, Search, Trash2, X, Sparkles, Flame } from 'lucide-react';
import { api } from '../api';

const SOURCES = ['All', 'WhatsApp', 'Facebook', 'Instagram', 'Referral', 'Walk-in'];
const TEMPERATURES = ['All', 'Hot', 'Warm', 'Cold'];
const LEAD_STATUSES = ['New', 'Contacted', 'Quoted', 'Converted', 'Lost'];
const SERVICES = ['Flight', 'Holiday Package', 'Visa', 'Hotel'];

const EMPTY_LEAD = {
  client_name: '',
  phone: '',
  email: '',
  source: 'WhatsApp',
  service_interest: 'Flight',
  route_or_destination: '',
  travel_month: '',
  budget_cad: '',
  temperature: 'Hot',
  status: 'New',
  notes: '',
};

const TEMP_STYLES = {
  Hot: 'bg-rose-500/15 text-rose-300 border-rose-400/35',
  Warm: 'bg-amber-500/15 text-amber-300 border-amber-400/35',
  Cold: 'bg-sky-500/15 text-sky-300 border-sky-400/35',
};

export function LeadsView({ onDataMutated, onAskAI }) {
  const [rows, setRows] = useState([]);
  const [sourceFilter, setSourceFilter] = useState('All');
  const [tempFilter, setTempFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_LEAD);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.getLeads({
        source: sourceFilter,
        temperature: tempFilter,
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      setRows(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [sourceFilter, tempFilter]);

  const handleSearch = (e) => {
    e.preventDefault();
    load();
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.createLead(form);
      setShowModal(false);
      setForm(EMPTY_LEAD);
      await load();
      onDataMutated?.();
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (id, patch) => {
    await api.updateLead(id, patch);
    await load();
    onDataMutated?.();
  };

  const handleDelete = async (id, name) => {
    if (!window.confirm(`Delete lead for ${name}?`)) return;
    await api.deleteLead(id);
    await load();
    onDataMutated?.();
  };

  return (
    <div className="glass-panel rounded-[26px] p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Facebook & WhatsApp Leads</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Track Hot, Warm & Cold inquiries in Supabase — update via UI or ask MAYA
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() =>
              onAskAI('Maya, saari Hot leads dikhao aur batao kisko aaj follow-up karna chahiye.')
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.04] border border-white/[0.1] hover:border-emerald-400/40 text-xs font-medium text-zinc-200 transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-lime-300" />
            Ask MAYA
          </button>
          <button
            onClick={() => setShowModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 font-semibold text-xs shadow-[0_0_24px_rgba(74,222,128,0.35)] hover:brightness-110 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Lead
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {SOURCES.map((src) => (
              <button
                key={src}
                onClick={() => setSourceFilter(src)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                  sourceFilter === src
                    ? 'emerald-glow-border bg-emerald-950/60 text-white'
                    : 'bg-white/[0.03] border border-white/[0.07] text-zinc-400 hover:text-white'
                }`}
              >
                {src}
              </button>
            ))}
          </div>

          <span className="text-white/15 hidden sm:inline">|</span>

          <div className="flex items-center gap-1.5">
            {TEMPERATURES.map((t) => (
              <button
                key={t}
                onClick={() => setTempFilter(t)}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                  tempFilter === t
                    ? 'emerald-glow-border bg-emerald-950/60 text-white'
                    : 'bg-white/[0.03] border border-white/[0.07] text-zinc-400 hover:text-white'
                }`}
              >
                {t === 'Hot' && <Flame className="w-3 h-3 text-rose-400" />}
                {t === 'All' ? 'All Temps' : t}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSearch} className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, route..."
            className="w-full pl-10 pr-4 py-2 rounded-full bg-[#09100C] border border-white/[0.08] text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-400/40"
          />
        </form>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-white/[0.08] text-zinc-400">
              <th className="pb-3 font-medium">Client</th>
              <th className="pb-3 font-medium">Channel</th>
              <th className="pb-3 font-medium">Priority</th>
              <th className="pb-3 font-medium">Interest & Route</th>
              <th className="pb-3 font-medium">Month</th>
              <th className="pb-3 font-medium text-right">Budget (CAD)</th>
              <th className="pb-3 font-medium">Status</th>
              <th className="pb-3 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {loading ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-zinc-500">
                  Loading leads...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-zinc-500">
                  No leads found. Add one manually or ask MAYA!
                </td>
              </tr>
            ) : (
              rows.map((l) => {
                const temp = l.temperature || 'Warm';
                return (
                  <tr key={l.id} className="hover:bg-white/[0.025] transition">
                    <td className="py-3.5 pr-3">
                      <div className="font-semibold text-white">{l.client_name}</div>
                      <div className="text-[11px] text-zinc-500">{l.phone || l.email || '—'}</div>
                    </td>
                    <td className="py-3.5 pr-3">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                          l.source === 'WhatsApp'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                            : l.source === 'Facebook'
                            ? 'bg-sky-500/15 text-sky-300 border-sky-400/30'
                            : 'bg-white/10 text-zinc-300 border-white/15'
                        }`}
                      >
                        {l.source}
                      </span>
                    </td>
                    <td className="py-3.5 pr-3">
                      <select
                        value={temp}
                        onChange={(e) => handleUpdate(l.id, { temperature: e.target.value })}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border focus:outline-none cursor-pointer ${
                          TEMP_STYLES[temp] || TEMP_STYLES.Warm
                        }`}
                      >
                        <option value="Hot" className="bg-[#09100C] text-rose-300">
                          Hot
                        </option>
                        <option value="Warm" className="bg-[#09100C] text-amber-300">
                          Warm
                        </option>
                        <option value="Cold" className="bg-[#09100C] text-sky-300">
                          Cold
                        </option>
                      </select>
                    </td>
                    <td className="py-3.5 pr-3">
                      <div className="text-zinc-200">{l.service_interest}</div>
                      <div className="text-[11px] text-zinc-500">{l.route_or_destination || '—'}</div>
                    </td>
                    <td className="py-3.5 pr-3 text-zinc-400">{l.travel_month || 'Flexible'}</td>
                    <td className="py-3.5 pr-3 text-right font-semibold text-white tabular-nums">
                      ${Number(l.budget_cad || 0).toLocaleString()}
                    </td>
                    <td className="py-3.5 pr-3">
                      <select
                        value={l.status}
                        onChange={(e) => handleUpdate(l.id, { status: e.target.value })}
                        className="bg-[#0A120D] border border-white/[0.1] rounded-lg px-2 py-1 text-[11px] text-zinc-200 focus:outline-none focus:border-emerald-400/40"
                      >
                        {LEAD_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3.5 text-right">
                      <button
                        onClick={() => handleDelete(l.id, l.client_name)}
                        className="p-1.5 text-zinc-500 hover:text-red-400 transition cursor-pointer"
                        title="Delete lead"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add Lead Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="glass-panel rounded-[24px] w-full max-w-lg p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-lg text-white">Add New Lead</h2>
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
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              >
                {SOURCES.filter((s) => s !== 'All').map((s) => (
                  <option key={s} value={s}>
                    Source: {s}
                  </option>
                ))}
              </select>
              <select
                value={form.temperature}
                onChange={(e) => setForm({ ...form, temperature: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              >
                <option value="Hot">Priority: Hot</option>
                <option value="Warm">Priority: Warm</option>
                <option value="Cold">Priority: Cold</option>
              </select>
              <select
                value={form.service_interest}
                onChange={(e) => setForm({ ...form, service_interest: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              >
                {SERVICES.map((s) => (
                  <option key={s} value={s}>
                    Interest: {s}
                  </option>
                ))}
              </select>
              <input
                placeholder="Travel Month (e.g. Feb 2027)"
                value={form.travel_month}
                onChange={(e) => setForm({ ...form, travel_month: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <input
                placeholder="Route / Destination"
                value={form.route_or_destination}
                onChange={(e) => setForm({ ...form, route_or_destination: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
              <input
                type="number"
                placeholder="Budget (CAD)"
                value={form.budget_cad}
                onChange={(e) => setForm({ ...form, budget_cad: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-white"
              />
            </div>

            <textarea
              rows={2}
              placeholder="Notes from Facebook / WhatsApp conversation..."
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#09100C] border border-white/[0.1] text-xs text-white"
            />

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
                {saving ? 'Saving...' : 'Save Lead'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
