import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ExternalLink,
  FileDown,
  Link2,
  Loader2,
  Plane,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';

const STATUS_STYLE = {
  Draft: 'bg-zinc-500/10 text-[var(--text-secondary)] border-zinc-500/20',
  Sent: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25',
  Accepted: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
  Expired: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25',
};

const EMPTY_OPTION = {
  airline: '',
  flightNumber: '',
  stopsLabel: '1 Stop',
  duration: '',
  baggage: '2 x 23kg checked',
  netFare: '',
  margin: '150',
  currency: 'CAD',
  source: 'manual',
  notes: '',
};

export function QuotesView({ onDataMutated, onNavigate, initialLeadId, onConsumeInitialLeadId }) {
  const [quotes, setQuotes] = useState([]);
  const [leads, setLeads] = useState([]);
  const [tableReady, setTableReady] = useState(true);
  const [migrationHint, setMigrationHint] = useState('');
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [busyId, setBusyId] = useState('');

  // Quote Builder Drawer / Panel
  const [showBuilder, setShowBuilder] = useState(false);
  const [leadId, setLeadId] = useState('');
  const [clientName, setClientName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [serviceType, setServiceType] = useState('Flight');
  const [originCity, setOriginCity] = useState('YYZ');
  const [destination, setDestination] = useState('DEL');
  const [travelDate, setTravelDate] = useState('');
  const [returnDate, setReturnDate] = useState('');
  const [passengers, setPassengers] = useState(1);
  const [currency, setCurrency] = useState('CAD');
  const [notes, setNotes] = useState('');
  const [options, setOptions] = useState([]);

  // Live Flight Search
  const [searchingFlights, setSearchingFlights] = useState(false);
  const [flightResults, setFlightResults] = useState([]);
  const [flightError, setFlightError] = useState('');

  // Daily Owner Briefing Modal
  const [showReport, setShowReport] = useState(false);
  const [report, setReport] = useState(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [sendingReport, setSendingReport] = useState(false);

  const flash = (type, text) => {
    setNotice({ type, text });
    if (text) setTimeout(() => setNotice({ type: '', text: '' }), 5000);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, lRes] = await Promise.all([
        api.getQuotes({ status: statusFilter, search }),
        api.getLeads({ limit: 150 }).catch(() => []),
      ]);
      setQuotes(qRes.quotes || []);
      setTableReady(qRes.tableReady !== false);
      setMigrationHint(qRes.migrationRequired || '');
      setLeads(Array.isArray(lRes) ? lRes : lRes?.leads || []);
    } catch (err) {
      flash('err', err.message || 'Could not load quotes.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const kpis = useMemo(() => {
    const total = quotes.length;
    const drafts = quotes.filter((q) => q.status === 'Draft').length;
    const sent = quotes.filter((q) => q.status === 'Sent').length;
    const accepted = quotes.filter((q) => q.status === 'Accepted').length;
    const pipelineCad = quotes
      .filter((q) => q.status === 'Draft' || q.status === 'Sent')
      .reduce((sum, q) => {
        const opts = Array.isArray(q.options_json) ? q.options_json : [];
        const lowest = opts.length ? Math.min(...opts.map((o) => Number(o.sellPrice || 0))) : 0;
        return sum + lowest * Math.max(1, Number(q.passengers || 1));
      }, 0);
    return { total, drafts, sent, accepted, pipelineCad };
  }, [quotes]);

  const handleSelectLead = useCallback((id) => {
    setLeadId(id);
    const l = leads.find((x) => x.id === id);
    if (!l) return;
    setClientName(l.client_name || '');
    setPhone(l.phone || '');
    setEmail(l.email || '');
    if (l.service_interest) setServiceType(l.service_interest);
    const route = String(l.route_or_destination || '');
    if (route.includes('→') || route.includes('->') || /\bto\b/i.test(route)) {
      const parts = route.split(/\s*(?:→|->|\bto\b)\s*/i);
      if (parts[0]) setOriginCity(parts[0].trim());
      if (parts[1]) setDestination(parts[1].trim());
    } else if (route) {
      setDestination(route);
    }
  }, [leads]);

  useEffect(() => {
    if (!initialLeadId || loading) return;
    handleSelectLead(initialLeadId);
    setShowBuilder(true);
    onConsumeInitialLeadId?.();
  }, [initialLeadId, loading, handleSelectLead, onConsumeInitialLeadId]);

  const handleSearchFlights = async () => {
    setSearchingFlights(true);
    setFlightError('');
    setFlightResults([]);
    try {
      const res = await api.searchQuoteFlights({
        departure: originCity,
        arrival: destination,
        outboundDate: travelDate,
        returnDate,
        adults: Number(passengers) || 1,
        currency,
      });
      if (!res.ok) {
        setFlightError(res.error || 'No live flights found. You can add manual GDS options below.');
      } else {
        setFlightResults(res.options || []);
        if (!res.options?.length) {
          setFlightError('No flights returned for those dates. Add manual GDS options below.');
        }
      }
    } catch (err) {
      setFlightError(err.message || 'Live flight lookup unavailable — add manual GDS options below.');
    } finally {
      setSearchingFlights(false);
    }
  };

  const addFlightResultToQuote = (f) => {
    setOptions((prev) => [
      ...prev,
      {
        airline: f.airline || 'Airline',
        flightNumber: f.flightNumber || '',
        stopsLabel: f.stopsLabel || 'Check stops',
        duration: f.duration || '',
        baggage: 'Confirm baggage',
        netFare: String(f.price || ''),
        margin: '150',
        currency: f.currency || currency,
        source: 'live_search',
        notes: f.platform ? `Via ${f.platform}` : '',
      },
    ]);
  };

  const addManualOption = () => setOptions((prev) => [...prev, { ...EMPTY_OPTION, currency }]);

  const updateOption = (idx, key, val) => {
    setOptions((prev) => prev.map((o, i) => (i === idx ? { ...o, [key]: val } : o)));
  };

  const removeOption = (idx) => {
    setOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const resetBuilder = () => {
    setLeadId('');
    setClientName('');
    setPhone('');
    setEmail('');
    setServiceType('Flight');
    setOriginCity('YYZ');
    setDestination('DEL');
    setTravelDate('');
    setReturnDate('');
    setPassengers(1);
    setCurrency('CAD');
    setNotes('');
    setOptions([]);
    setFlightResults([]);
    setFlightError('');
  };

  const saveQuote = async ({ sendNow = false } = {}) => {
    if (!clientName.trim() || !destination.trim()) {
      flash('err', 'Client name and destination are required.');
      return;
    }
    if (options.length === 0) {
      flash('err', 'Add at least one flight/service option before saving.');
      return;
    }
    setBusyId(sendNow ? 'save-send' : 'save-draft');
    try {
      const created = await api.createQuote({
        lead_id: leadId || null,
        client_name: clientName.trim(),
        phone: phone.trim() || null,
        email: email.trim() || null,
        service_type: serviceType,
        origin_city: originCity.trim() || null,
        destination: destination.trim(),
        travel_date: travelDate || null,
        return_date: returnDate || null,
        passengers: Number(passengers) || 1,
        currency,
        notes: notes.trim() || null,
        options,
      });

      if (sendNow && created?.quote?.id) {
        await api.sendQuoteWhatsApp(created.quote.id, { phone: phone.trim() });
        flash('ok', `Quote ${created.quote.quote_ref} saved & sent on WhatsApp.`);
      } else {
        flash('ok', `Quote ${created.quote?.quote_ref || ''} saved as Draft.`);
      }
      resetBuilder();
      setShowBuilder(false);
      await loadAll();
      onDataMutated?.();
    } catch (err) {
      flash('err', err.message || 'Could not save quote.');
    } finally {
      setBusyId('');
    }
  };

  const handleSendExisting = async (q) => {
    setBusyId(`send_${q.id}`);
    try {
      await api.sendQuoteWhatsApp(q.id, { phone: q.phone });
      flash('ok', `Quote ${q.quote_ref} sent to ${q.phone} on WhatsApp (lead marked Quoted).`);
      await loadAll();
      onDataMutated?.();
    } catch (err) {
      flash('err', err.message || 'Could not send quote on WhatsApp.');
    } finally {
      setBusyId('');
    }
  };

  const handleAcceptToBooking = async (q, optionIndex) => {
    if (!window.confirm(`Convert Quote ${q.quote_ref} (Option ${optionIndex + 1}) into a confirmed Booking?`)) return;
    setBusyId(`accept_${q.id}`);
    try {
      const res = await api.acceptQuoteToBooking(q.id, { optionIndex });
      flash('ok', `Booking ${res?.booking?.booking_ref || ''} created & lead marked Converted.`);
      await loadAll();
      onDataMutated?.();
    } catch (err) {
      flash('err', err.message || 'Could not convert quote to booking.');
    } finally {
      setBusyId('');
    }
  };

  const handleCopyShareLink = async (q) => {
    setBusyId(`share_${q.id}`);
    try {
      const res = await api.getQuoteShareLinks(q.id);
      if (!res?.shareUrl) throw new Error('Could not generate shareable link.');
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(res.shareUrl);
        flash('ok', `Shareable client link copied for ${q.quote_ref}!`);
      } else {
        window.prompt('Copy client quote link:', res.shareUrl);
      }
    } catch (err) {
      flash('err', err.message || 'Could not copy quote link.');
    } finally {
      setBusyId('');
    }
  };

  const handleOpenQuoteLink = async (q, kind = 'share') => {
    setBusyId(`${kind}_${q.id}`);
    try {
      const res = await api.getQuoteShareLinks(q.id);
      const target = kind === 'pdf' ? res?.pdfUrl : res?.shareUrl;
      if (!target) throw new Error('Could not generate quote link.');
      window.open(target, '_blank', 'noopener,noreferrer');
    } catch (err) {
      flash('err', err.message || 'Could not open quote link.');
    } finally {
      setBusyId('');
    }
  };

  const handleDelete = async (q) => {
    if (!window.confirm(`Delete quote ${q.quote_ref}?`)) return;
    setBusyId(`del_${q.id}`);
    try {
      await api.deleteQuote(q.id);
      flash('ok', `Deleted ${q.quote_ref}.`);
      await loadAll();
    } catch (err) {
      flash('err', err.message || 'Could not delete quote.');
    } finally {
      setBusyId('');
    }
  };

  const openDailyReport = async () => {
    setShowReport(true);
    setLoadingReport(true);
    try {
      const res = await api.getDailyOwnerReport(24);
      setReport(res);
    } catch (err) {
      flash('err', err.message || 'Could not load daily briefing.');
    } finally {
      setLoadingReport(false);
    }
  };

  const sendReportNow = async () => {
    setSendingReport(true);
    try {
      const res = await api.sendDailyOwnerReport({ hours: 24 });
      if (!res.ok) throw new Error(res.reason || res.status || 'Could not send report');
      flash('ok', `Daily Briefing sent to Pankaj Ji (${res.toPhone || '+1 587-306-2221'}).`);
      setShowReport(false);
    } catch (err) {
      flash('err', err.message || 'Failed to send daily report.');
    } finally {
      setSendingReport(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
            Quotes & Flight Comparison
          </h1>
          <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
            Enquiry → Quote → WhatsApp Send → One-Click Confirmed Booking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={openDailyReport}
            className="mac-btn-secondary px-3.5 py-2 rounded-[10px] text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <BarChart3 className="w-3.5 h-3.5 text-[var(--accent)]" />
            Daily Briefing
          </button>
          <button
            onClick={() => setShowBuilder((v) => !v)}
            className="mac-btn-primary px-3.5 py-2 rounded-[10px] text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {showBuilder ? 'Close Builder' : 'New Quote'}
          </button>
          <button onClick={loadAll} className="mac-btn-secondary p-2 rounded-[10px] cursor-pointer" title="Refresh">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Notices */}
      {!tableReady && migrationHint && (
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

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Total Quotes', value: kpis.total },
          { label: 'Drafts', value: kpis.drafts },
          { label: 'Sent (Awaiting)', value: kpis.sent },
          { label: 'Accepted', value: kpis.accepted },
          { label: 'Open Pipeline (CAD)', value: `$${kpis.pipelineCad.toFixed(2)}` },
        ].map((k) => (
          <div key={k.label} className="mac-surface rounded-[14px] p-3.5">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">{k.label}</div>
            <div className="text-xl font-semibold text-[var(--text-primary)] mt-1 tabular-nums">{k.value}</div>
          </div>
        ))}
      </div>

      {/* Quote Builder Panel */}
      {showBuilder && (
        <div className="mac-surface rounded-[16px] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Plane className="w-4 h-4 text-[var(--accent)]" /> Build Quote & Compare Options
            </h2>
            <button onClick={() => setShowBuilder(false)} className="text-[var(--text-muted)] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="text-[11px] text-[var(--text-muted)] font-medium">Link CRM Lead (optional)</label>
              <select
                value={leadId}
                onChange={(e) => handleSelectLead(e.target.value)}
                className="mac-input w-full mt-1 px-3 py-2 rounded-[9px] text-[12.5px]"
              >
                <option value="">— Select existing lead —</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.client_name} {l.route_or_destination ? `(${l.route_or_destination})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-muted)] font-medium">Client Name *</label>
              <input
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="e.g. Harpreet Singh"
                className="mac-input w-full mt-1 px-3 py-2 rounded-[9px] text-[12.5px]"
              />
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-muted)] font-medium">WhatsApp / Phone</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 416-555-0199"
                className="mac-input w-full mt-1 px-3 py-2 rounded-[9px] text-[12.5px]"
              />
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-muted)] font-medium">Service</label>
              <select
                value={serviceType}
                onChange={(e) => setServiceType(e.target.value)}
                className="mac-input w-full mt-1 px-3 py-2 rounded-[9px] text-[12.5px]"
              >
                <option value="Flight">Flight</option>
                <option value="Holiday Package">Holiday Package</option>
                <option value="Visa">Visa</option>
                <option value="Hotel">Hotel</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-muted)] font-medium">Origin (IATA / City)</label>
              <input
                value={originCity}
                onChange={(e) => setOriginCity(e.target.value)}
                placeholder="YYZ"
                className="mac-input w-full mt-1 px-3 py-2 rounded-[9px] text-[12.5px]"
              />
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-muted)] font-medium">Destination *</label>
              <input
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="DEL"
                className="mac-input w-full mt-1 px-3 py-2 rounded-[9px] text-[12.5px]"
              />
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-muted)] font-medium">Departure Date</label>
              <input
                type="date"
                value={travelDate}
                onChange={(e) => setTravelDate(e.target.value)}
                className="mac-input w-full mt-1 px-3 py-2 rounded-[9px] text-[12.5px]"
              />
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-muted)] font-medium">Return Date (optional)</label>
              <input
                type="date"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
                className="mac-input w-full mt-1 px-3 py-2 rounded-[9px] text-[12.5px]"
              />
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-muted)] font-medium">Passengers</label>
              <input
                type="number"
                min={1}
                max={20}
                value={passengers}
                onChange={(e) => setPassengers(e.target.value)}
                className="mac-input w-full mt-1 px-3 py-2 rounded-[9px] text-[12.5px]"
              />
            </div>
            <div>
              <label className="text-[11px] text-[var(--text-muted)] font-medium">Currency</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="mac-input w-full mt-1 px-3 py-2 rounded-[9px] text-[12.5px]"
              >
                <option value="CAD">CAD</option>
                <option value="USD">USD</option>
                <option value="INR">INR</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="text-[11px] text-[var(--text-muted)] font-medium">Internal / Quote Note</label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Refundable fare, wheelchair requested"
                className="mac-input w-full mt-1 px-3 py-2 rounded-[9px] text-[12.5px]"
              />
            </div>
          </div>

          {/* Search Live Flights / Add Manual */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleSearchFlights}
              disabled={searchingFlights}
              className="mac-btn-secondary px-3.5 py-2 rounded-[9px] text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer"
            >
              {searchingFlights ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Search Live Flights
            </button>
            <button
              type="button"
              onClick={addManualOption}
              className="mac-btn-secondary px-3.5 py-2 rounded-[9px] text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Manual GDS Option
            </button>
          </div>

          {flightError && (
            <div className="text-[12px] text-amber-600 dark:text-amber-400">{flightError}</div>
          )}

          {flightResults.length > 0 && (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Live Flight Results (click to add to quote)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {flightResults.map((f, i) => (
                  <div
                    key={i}
                    className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3 flex items-center justify-between gap-2"
                  >
                    <div className="text-[12px] min-w-0">
                      <div className="font-semibold text-[var(--text-primary)] truncate">
                        {f.airline} — {f.currency} ${Number(f.price || 0).toFixed(2)}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {f.stopsLabel} · {f.duration} {f.platform ? `· ${f.platform}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => addFlightResultToQuote(f)}
                      className="mac-btn-primary px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer shrink-0"
                    >
                      + Add
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Selected Options Editor */}
          {options.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Quote Options ({options.length}) — Net + Agency Margin = Client Price
              </div>
              {options.map((opt, idx) => {
                const sell = Number(opt.netFare || 0) + Number(opt.margin || 0);
                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                        Option {idx + 1} · Client Price: {currency} ${sell.toFixed(2)}/pax
                        {Number(passengers) > 1 ? ` (Total: $${(sell * Number(passengers)).toFixed(2)})` : ''}
                      </span>
                      <button type="button" onClick={() => removeOption(idx)} className="text-rose-500 cursor-pointer">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                      <input
                        value={opt.airline}
                        onChange={(e) => updateOption(idx, 'airline', e.target.value)}
                        placeholder="Airline"
                        className="mac-input px-2.5 py-1.5 rounded-lg text-[12px]"
                      />
                      <input
                        value={opt.stopsLabel}
                        onChange={(e) => updateOption(idx, 'stopsLabel', e.target.value)}
                        placeholder="Direct / 1 Stop"
                        className="mac-input px-2.5 py-1.5 rounded-lg text-[12px]"
                      />
                      <input
                        value={opt.duration}
                        onChange={(e) => updateOption(idx, 'duration', e.target.value)}
                        placeholder="Duration"
                        className="mac-input px-2.5 py-1.5 rounded-lg text-[12px]"
                      />
                      <input
                        value={opt.baggage}
                        onChange={(e) => updateOption(idx, 'baggage', e.target.value)}
                        placeholder="Baggage"
                        className="mac-input px-2.5 py-1.5 rounded-lg text-[12px]"
                      />
                      <input
                        type="number"
                        value={opt.netFare}
                        onChange={(e) => updateOption(idx, 'netFare', e.target.value)}
                        placeholder="Net Fare"
                        className="mac-input px-2.5 py-1.5 rounded-lg text-[12px]"
                      />
                      <input
                        type="number"
                        value={opt.margin}
                        onChange={(e) => updateOption(idx, 'margin', e.target.value)}
                        placeholder="Margin"
                        className="mac-input px-2.5 py-1.5 rounded-lg text-[12px]"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              disabled={busyId !== ''}
              onClick={() => saveQuote({ sendNow: false })}
              className="mac-btn-secondary px-4 py-2 rounded-[10px] text-[12.5px] font-medium cursor-pointer"
            >
              {busyId === 'save-draft' ? 'Saving...' : 'Save Draft'}
            </button>
            <button
              type="button"
              disabled={busyId !== '' || !phone.trim()}
              onClick={() => saveQuote({ sendNow: true })}
              className="mac-btn-primary px-4 py-2 rounded-[10px] text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {busyId === 'save-send' ? 'Sending...' : 'Save & Send on WhatsApp'}
            </button>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-[10px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
          {['All', 'Draft', 'Sent', 'Accepted', 'Expired'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1 rounded-[7px] text-[12px] font-medium cursor-pointer transition ${
                statusFilter === st
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search quote, client, route..."
            className="mac-input w-full pl-8 pr-3 py-1.5 rounded-[9px] text-[12.5px]"
          />
        </div>
      </div>

      {/* Quotes List & Side-by-Side Option Comparison */}
      <div className="space-y-3">
        {loading ? (
          <div className="mac-surface rounded-[16px] p-10 text-center text-[13px] text-[var(--text-muted)]">
            Loading quotes...
          </div>
        ) : quotes.length === 0 ? (
          <div className="mac-surface rounded-[16px] p-10 text-center space-y-2">
            <div className="text-[14px] font-semibold text-[var(--text-primary)]">No quotes yet</div>
            <p className="text-[12.5px] text-[var(--text-muted)]">
              Click <strong>New Quote</strong> to search flights, compare options side-by-side, and send directly on WhatsApp.
            </p>
          </div>
        ) : (
          quotes.map((q) => {
            const opts = Array.isArray(q.options_json) ? q.options_json : [];
            const isExpanded = expandedId === q.id;
            return (
              <div key={q.id} className="mac-surface rounded-[14px] overflow-hidden">
                <button
                  onClick={() => setExpandedId(isExpanded ? null : q.id)}
                  className="w-full px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-[var(--bg-hover)] transition cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                        {q.client_name}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)] tabular-nums">{q.quote_ref}</span>
                      <span className={`text-[10.5px] font-medium px-2 py-0.5 rounded-full border ${STATUS_STYLE[q.status] || STATUS_STYLE.Draft}`}>
                        {q.status}
                      </span>
                    </div>
                    <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                      {q.origin_city ? `${q.origin_city} → ` : ''}
                      {q.destination}
                      {q.travel_date ? ` · ${q.travel_date}` : ''}
                      {q.passengers > 1 ? ` · ${q.passengers} pax` : ''} · {opts.length} option{opts.length === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="text-right">
                    {opts.length > 0 && (
                      <div className="text-[13px] font-semibold text-[var(--text-primary)] tabular-nums">
                        From {q.currency} ${Math.min(...opts.map((o) => Number(o.sellPrice || 0))).toFixed(2)}
                      </div>
                    )}
                    <div className="text-[11px] text-[var(--text-muted)]">{q.phone || 'No phone'}</div>
                  </div>
                </button>

                {isExpanded && (
                  <div className="px-4 pb-4 pt-2 border-t border-[var(--border-hairline)] space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {opts.map((o, idx) => {
                        const pax = Math.max(1, Number(q.passengers || 1));
                        const totalSell = Number(o.sellPrice || 0) * pax;
                        const totalProfit = Number(o.margin || 0) * pax;
                        return (
                          <div
                            key={idx}
                            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3.5 space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                                Option {idx + 1}: {o.airline}
                              </span>
                              <span className="text-[10.5px] text-[var(--text-muted)]">{o.stopsLabel}</span>
                            </div>
                            <div className="text-lg font-bold text-[var(--accent)] tabular-nums">
                              {o.currency || q.currency} ${Number(o.sellPrice || 0).toFixed(2)}
                              <span className="text-[11px] font-normal text-[var(--text-muted)]"> /pax</span>
                            </div>
                            <div className="text-[11px] text-[var(--text-secondary)] space-y-0.5">
                              <div>Total ({pax} pax): <strong>${totalSell.toFixed(2)}</strong> · Profit: <strong>${totalProfit.toFixed(2)}</strong></div>
                              <div>{[o.duration, o.baggage].filter(Boolean).join(' · ') || '—'}</div>
                            </div>
                            {q.status !== 'Accepted' && (
                              <button
                                disabled={busyId !== ''}
                                onClick={() => handleAcceptToBooking(q, idx)}
                                className="w-full mac-btn-primary py-1.5 rounded-lg text-[11.5px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Accept → Create Booking
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
                      <div className="flex flex-wrap items-center gap-2">
                        {q.status !== 'Accepted' && q.phone && opts.length > 0 && (
                          <button
                            disabled={busyId !== ''}
                            onClick={() => handleSendExisting(q)}
                            className="mac-btn-secondary px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5 text-emerald-600" />
                            {q.status === 'Sent' ? 'Resend on WhatsApp' : 'Send on WhatsApp'}
                          </button>
                        )}
                        <button
                          disabled={busyId !== ''}
                          onClick={() => handleCopyShareLink(q)}
                          className="mac-btn-secondary px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                        >
                          <Link2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                          Copy Link
                        </button>
                        <button
                          disabled={busyId !== ''}
                          onClick={() => handleOpenQuoteLink(q, 'share')}
                          className="mac-btn-secondary px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Client Page
                        </button>
                        <button
                          disabled={busyId !== ''}
                          onClick={() => handleOpenQuoteLink(q, 'pdf')}
                          className="mac-btn-secondary px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          PDF
                        </button>
                        {q.status === 'Accepted' && onNavigate && (
                          <button
                            onClick={() => onNavigate('bookings')}
                            className="mac-btn-secondary px-3 py-1.5 rounded-lg text-[12px] font-medium cursor-pointer"
                          >
                            View in Bookings →
                          </button>
                        )}
                      </div>
                      <button
                        disabled={busyId !== ''}
                        onClick={() => handleDelete(q)}
                        className="text-[12px] text-rose-500 hover:text-rose-600 flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Daily Executive Briefing Modal */}
      {showReport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="mac-surface-elevated rounded-[18px] max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[var(--accent)]" /> Daily Owner Briefing
              </h3>
              <button onClick={() => setShowReport(false)} className="text-[var(--text-muted)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {loadingReport ? (
              <div className="py-8 text-center text-[12.5px] text-[var(--text-muted)]">Generating live report...</div>
            ) : (
              <pre className="whitespace-pre-wrap text-[12.5px] leading-relaxed rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-4 text-[var(--text-primary)] font-sans">
                {report?.message || 'No data.'}
              </pre>
            )}
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowReport(false)}
                className="mac-btn-secondary px-3.5 py-2 rounded-[10px] text-[12px] font-medium cursor-pointer"
              >
                Close
              </button>
              <button
                disabled={sendingReport || loadingReport}
                onClick={sendReportNow}
                className="mac-btn-primary px-4 py-2 rounded-[10px] text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {sendingReport ? 'Sending...' : 'Send to Pankaj Ji WhatsApp'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
