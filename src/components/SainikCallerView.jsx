import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  MessageSquareText,
  PhoneCall,
  PhoneOutgoing,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';

async function apiReq(url, options = {}) {
  const { headers, ...rest } = options;
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...rest,
    headers: { 'Content-Type': 'application/json', ...(headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export function SainikCallerView() {
  const [parentName, setParentName] = useState('');
  const [phone, setPhone] = useState('');
  const [calling, setCalling] = useState(false);

  const [bulkText, setBulkText] = useState('');
  const [bulkCalling, setBulkCalling] = useState(false);

  const [logs, setLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadLogs = async () => {
    setLoadingLogs(true);
    try {
      const res = await apiReq('/api/sainik-calls/logs');
      setLogs(res.items || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const handleSingleCall = async (e) => {
    e.preventDefault();
    if (!phone.trim()) return;
    setCalling(true);
    setError('');
    setMessage('');
    try {
      await apiReq('/api/sainik-calls/outbound', {
        method: 'POST',
        body: JSON.stringify({ to: phone.trim(), parent_name: parentName.trim() }),
      });
      setMessage(`Maya is calling ${parentName.trim() || phone.trim()} now!`);
      setPhone('');
      setParentName('');
      setTimeout(loadLogs, 1200);
    } catch (err) {
      setError(err.message);
    } finally {
      setCalling(false);
    }
  };

  const handleBulkCall = async () => {
    const lines = bulkText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const contacts = lines
      .map((line) => {
        const parts = line.split(',').map((p) => p.trim());
        if (parts.length >= 2) {
          return { name: parts[0], phone: parts[1] };
        }
        return { name: '', phone: parts[0] };
      })
      .filter((c) => c.phone);

    if (contacts.length === 0) return;
    setBulkCalling(true);
    setError('');
    setMessage('');
    try {
      const res = await apiReq('/api/sainik-calls/bulk-outbound', {
        method: 'POST',
        body: JSON.stringify({ contacts }),
      });
      const okCount = (res.results || []).filter((r) => r.ok).length;
      setMessage(`Campaign triggered: ${okCount}/${contacts.length} parent calls started!`);
      setBulkText('');
      setTimeout(loadLogs, 1500);
    } catch (err) {
      setError(err.message);
    } finally {
      setBulkCalling(false);
    }
  };

  return (
    <div className="min-h-screen luxury-backdrop text-zinc-100 p-4 sm:p-6">
      <div className="max-w-[1200px] mx-auto space-y-6">
        {/* Top Header */}
        <header className="glass-panel rounded-[26px] p-6 flex flex-wrap items-center justify-between gap-4 border border-emerald-400/20">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-lime-400 to-emerald-600 p-[1px] shadow-[0_0_24px_rgba(74,222,128,0.3)]">
              <div className="w-full h-full rounded-[15px] bg-[#07120B] flex items-center justify-center">
                <ShieldCheck className="w-6 h-6 text-lime-300" />
              </div>
            </div>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
                Gokuldas Sainik School — Maya AI Outbound Caller
              </h1>
              <p className="text-xs text-emerald-300/80 mt-0.5">
                Khargone, Madhya Pradesh (GPS Team) • AISSEE Class 9 Admissions Hindi Voice Agent
              </p>
            </div>
          </div>

          <button
            onClick={loadLogs}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.04] border border-white/[0.1] hover:border-emerald-400/40 text-xs font-medium text-zinc-200 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-lime-300 ${loadingLogs ? 'animate-spin' : ''}`} />
            Refresh Call Logs
          </button>
        </header>

        {message && (
          <div className="px-4 py-3 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-lime-300 shrink-0" />
            {message}
          </div>
        )}

        {error && (
          <div className="px-4 py-3 rounded-2xl bg-red-500/15 border border-red-500/35 text-xs text-red-300">
            {error}
          </div>
        )}

        {/* Dialer Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Single Parent Call */}
          <form onSubmit={handleSingleCall} className="glass-panel rounded-[24px] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <PhoneOutgoing className="w-5 h-5 text-lime-300" />
              <h2 className="font-display font-semibold text-base text-white">Single Parent Test / Live Call</h2>
            </div>
            <p className="text-xs text-zinc-400">
              Maya Hindi me call karegi, AISSEE Class 9 form status puchhegi, WhatsApp updates offer karegi aur school details share karegi.
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Parent Name (Optional)</label>
                <input
                  value={parentName}
                  onChange={(e) => setParentName(e.target.value)}
                  placeholder="e.g. राजेश शर्मा"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-emerald-400/50"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Parent Mobile Number *</label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+919407401401"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-emerald-400/50"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={calling}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 text-xs font-semibold shadow-[0_0_20px_rgba(74,222,128,0.28)] hover:brightness-110 transition cursor-pointer disabled:opacity-50"
            >
              {calling ? <Loader2 className="w-4 h-4 animate-spin" /> : <PhoneCall className="w-4 h-4" />}
              {calling ? 'Dialing Parent...' : 'Call Parent with Maya'}
            </button>
          </form>

          {/* Bulk Campaign Dialer */}
          <div className="glass-panel rounded-[24px] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-lime-300" />
              <h2 className="font-display font-semibold text-base text-white">Bulk Parent Calling (Up to 25 / Batch)</h2>
            </div>
            <p className="text-xs text-zinc-400">
              Har line me <code>Name, +91Number</code> ya sirf <code>+91Number</code> paste karein:
            </p>

            <textarea
              rows={5}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`Rajesh Sharma, +9198XXXXXXXX\nSunita Verma, +9197XXXXXXXX`}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.1] text-xs text-white font-mono focus:outline-none focus:border-emerald-400/50"
            />

            <button
              type="button"
              disabled={bulkCalling || !bulkText.trim()}
              onClick={handleBulkCall}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-full bg-white/[0.06] hover:bg-emerald-500/20 border border-emerald-400/35 text-xs font-semibold text-lime-200 transition cursor-pointer disabled:opacity-50"
            >
              {bulkCalling ? <Loader2 className="w-4 h-4 animate-spin" /> : <PhoneOutgoing className="w-4 h-4" />}
              {bulkCalling ? 'Starting Calls...' : 'Start Bulk Outbound Calls'}
            </button>
          </div>
        </div>

        {/* Live Call Logs & Transcripts */}
        <section className="glass-panel rounded-[26px] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-semibold text-base text-white flex items-center gap-2">
              <MessageSquareText className="w-4 h-4 text-lime-300" />
              Recent Parent Call Logs & Transcripts
            </h2>
            <span className="text-xs text-zinc-400">{logs.length} call(s)</span>
          </div>

          {loadingLogs ? (
            <div className="py-8 text-center text-xs text-zinc-400">Loading call logs...</div>
          ) : logs.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-400">
              Abhi koi Gokuldas Sainik School call log nahi hai. Upar se apna test number dial karke try karein!
            </div>
          ) : (
            <div className="space-y-3">
              {logs.map((log) => (
                <div key={log.id} className="glass-card rounded-2xl p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-sm text-white">{log.client_name || 'Parent'}</span>
                      <span className="text-xs text-zinc-400 ml-2">{log.to_number}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                        {log.status}
                      </span>
                      <span className="text-[11px] text-zinc-500">
                        {log.created_at ? new Date(log.created_at).toLocaleString('en-IN') : ''}
                      </span>
                    </div>
                  </div>

                  {Array.isArray(log.transcript) && log.transcript.length > 0 && (
                    <div className="space-y-1.5 bg-black/30 rounded-xl p-3 border border-white/[0.06] max-h-48 overflow-y-auto">
                      {log.transcript.map((turn, idx) => (
                        <div key={idx} className="text-xs leading-relaxed">
                          <span
                            className={`font-semibold mr-1.5 ${
                              turn.role === 'assistant' ? 'text-lime-300' : 'text-sky-300'
                            }`}
                          >
                            {turn.role === 'assistant' ? 'Maya:' : 'Parent:'}
                          </span>
                          <span className="text-zinc-200">{turn.content}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
