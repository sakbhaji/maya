import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { api } from '../api';

function fmtCad(n) {
  return `$${Math.round(Number(n || 0)).toLocaleString('en-CA')}`;
}

function sourceDot(source = '') {
  const s = String(source || '').toLowerCase();
  if (s.includes('whatsapp')) return { dot: 'bg-emerald-500', label: 'WhatsApp' };
  if (s.includes('insta')) return { dot: 'bg-pink-500', label: 'Instagram' };
  if (s.includes('face')) return { dot: 'bg-blue-600', label: 'Facebook' };
  return { dot: 'bg-slate-400', label: source || 'Direct' };
}

function tempStyle(temp = 'Warm') {
  const t = String(temp || '').toLowerCase();
  if (t === 'hot') return 'bg-red-500/10 text-red-600 dark:text-red-400';
  if (t === 'cold') return 'bg-slate-500/10 text-slate-600 dark:text-slate-400';
  return 'bg-amber-500/10 text-amber-700 dark:text-amber-400';
}

export function OverviewView({ data, loading, onAskAI, onNavigate, onBuildQuote }) {
  const kpis = data?.kpis || {};
  const recentLeads = (data?.recentLeads || []).slice(0, 6);
  const recentBookings = (data?.recentBookings || []).slice(0, 6);
  const [insights, setInsights] = useState(null);

  useEffect(() => {
    let active = true;
    api.getGrowthInsights()
      .then((res) => {
        if (active && res?.ok) setInsights(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [data]);

  const metrics = [
    {
      label: 'Total Enquiries',
      value: loading ? '—' : String(kpis.totalLeads ?? 0),
      detail: `${kpis.newLeads ?? 0} new · ${kpis.fbLeads ?? 0} Facebook · ${kpis.waLeads ?? 0} WhatsApp`,
      onClick: () => onNavigate?.('leads'),
    },
    {
      label: 'Active Bookings',
      value: loading ? '—' : String(kpis.totalBookings ?? 0),
      detail: `${fmtCad(kpis.totalRevenue)} CAD gross revenue`,
      onClick: () => onNavigate?.('bookings'),
    },
    {
      label: 'Net Profit',
      value: loading ? '—' : `${fmtCad(kpis.totalProfit)} CAD`,
      detail: `${kpis.conversionRate ?? 0}% lead conversion rate`,
      onClick: () => onNavigate?.('bookings'),
    },
    {
      label: 'Pending Visas & Dues',
      value: loading ? '—' : String(kpis.pendingVisas ?? 0),
      detail: `${fmtCad(kpis.pendingPayments)} CAD pending collection`,
      onClick: () => onNavigate?.('visas'),
    },
  ];

  return (
    <div className="space-y-7">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
            Overview
          </h1>
          <p className="text-[13px] text-[var(--text-muted)] mt-1">
            Key enquiries, bookings, and pending actions for Guruji Travel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => onNavigate?.('quotes')}
            className="mac-btn-secondary px-3.5 py-2 rounded-[10px] text-[13px] font-medium cursor-pointer"
          >
            Quotes
          </button>
          <button
            onClick={() => onNavigate?.('team-pipeline')}
            className="mac-btn-secondary px-3.5 py-2 rounded-[10px] text-[13px] font-medium cursor-pointer"
          >
            Pipeline
          </button>
          <button
            onClick={() => onNavigate?.('inbox')}
            className="mac-btn-secondary px-3.5 py-2 rounded-[10px] text-[13px] font-medium cursor-pointer"
          >
            Open Inbox
          </button>
          <button
            onClick={() =>
              onAskAI?.(
                "Maya, give me today's Guruji Travel business report — leads, Meta Ads spend, Gmail, and Calendar."
              )
            }
            className="mac-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] text-[13px] font-medium cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Today&apos;s Report
          </button>
        </div>
      </div>

      {/* 4 Clean Executive Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {metrics.map((m) => (
          <button
            key={m.label}
            onClick={m.onClick}
            className="group text-left mac-surface rounded-[14px] p-5 hover:border-[var(--border-strong)] transition cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-[var(--text-muted)]">{m.label}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-muted)] opacity-0 group-hover:opacity-100 transition" />
            </div>
            <div className="font-display text-[26px] font-semibold text-[var(--text-primary)] mt-2 tabular-nums leading-none">
              {m.value}
            </div>
            <div className="text-[12px] text-[var(--text-secondary)] mt-2.5 truncate">
              {m.detail}
            </div>
          </button>
        ))}
      </div>

      {/* Priority Actions Today (powered by Growth & Ad-Waste Insights) */}
      {insights?.actions?.length > 0 && (
        <section className="mac-surface rounded-[14px] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
                Priority Actions Today
              </h2>
              <p className="text-[12px] text-[var(--text-muted)]">
                {insights.summary?.staleHotLeadsCount || 0} hot leads waiting · {insights.summary?.unansweredQuotesCount || 0} unanswered quotes · {fmtCad(insights.summary?.pendingBalanceCad)} CAD pending · {insights.summary?.wastedAdCampaignsCount || 0} ad-waste alerts
                {insights.summary?.adSpend30dCad > 0 ? ` · ${fmtCad(insights.summary.adSpend30dCad)} 30d ad spend` : ''}
              </p>
            </div>
            <button
              onClick={() => onNavigate?.('bookings')}
              className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              Attribution &amp; Ads →
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {insights.actions.slice(0, 4).map((a, idx) => (
              <div
                key={`${a.category}-${a.targetId || idx}`}
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3.5 flex flex-col justify-between gap-2.5"
              >
                <div className="space-y-1">
                  <span
                    className={`inline-block text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      a.priority === 'HIGH'
                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        : a.priority === 'MEDIUM'
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {a.priority}
                  </span>
                  <div className="text-[12.5px] font-semibold text-[var(--text-primary)] leading-snug">
                    {a.title}
                  </div>
                  <div className="text-[11.5px] text-[var(--text-secondary)] leading-snug">
                    {a.detail}
                  </div>
                </div>
                <div className="flex items-center gap-3 pt-0.5">
                  {a.category === 'stale_hot_lead' && (
                    <button
                      onClick={() => (onBuildQuote ? onBuildQuote(a.targetId) : onNavigate?.('quotes'))}
                      className="text-[11.5px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      Build Quote →
                    </button>
                  )}
                  {a.category === 'pending_payment' && (
                    <button
                      onClick={() => onNavigate?.('bookings')}
                      className="text-[11.5px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      View Booking →
                    </button>
                  )}
                  {a.category === 'unanswered_quote' && (
                    <button
                      onClick={() => onNavigate?.('quotes')}
                      className="text-[11.5px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      Open Quote →
                    </button>
                  )}
                  {onAskAI && a.aiPrompt && (
                    <button
                      onClick={() => onAskAI(a.aiPrompt)}
                      className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3 text-[var(--accent)]" /> Ask MAYA
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Two Clean Tables: Recent Enquiries & Recent Bookings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Recent Enquiries */}
        <section className="mac-surface rounded-[14px] overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
            <h2 className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
              Recent Enquiries
            </h2>
            <button
              onClick={() => onNavigate?.('leads')}
              className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              View all
            </button>
          </div>

          <div className="divide-y divide-[var(--border-hairline)]">
            {recentLeads.length === 0 ? (
              <div className="px-5 py-10 text-center text-[13px] text-[var(--text-muted)]">
                No enquiries recorded yet.
              </div>
            ) : (
              recentLeads.map((lead) => {
                const src = sourceDot(lead.source);
                return (
                  <div
                    key={lead.id}
                    onClick={() => onNavigate?.('inbox')}
                    className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                          {lead.client_name || 'Customer'}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                          <span className={`w-1.5 h-1.5 rounded-full ${src.dot}`} />
                          {src.label}
                        </span>
                      </div>
                      <div className="text-[12px] text-[var(--text-secondary)] truncate mt-0.5">
                        {lead.route_or_destination || lead.service_interest || 'Travel enquiry'}
                        {lead.travel_month ? ` · ${lead.travel_month}` : ''}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-md shrink-0 ${tempStyle(
                        lead.temperature
                      )}`}
                    >
                      {lead.temperature || 'Warm'}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Recent Bookings */}
        <section className="mac-surface rounded-[14px] overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
            <h2 className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
              Recent Bookings
            </h2>
            <button
              onClick={() => onNavigate?.('bookings')}
              className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              View all
            </button>
          </div>

          <div className="divide-y divide-[var(--border-hairline)]">
            {recentBookings.length === 0 ? (
              <div className="px-5 py-10 text-center text-[13px] text-[var(--text-muted)]">
                No bookings recorded yet.
              </div>
            ) : (
              recentBookings.map((b) => (
                <div
                  key={b.id}
                  onClick={() => onNavigate?.('bookings')}
                  className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] transition cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                        {b.client_name}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {b.service_type}
                      </span>
                    </div>
                    <div className="text-[12px] text-[var(--text-secondary)] truncate mt-0.5">
                      {b.origin_city ? `${b.origin_city} → ` : ''}
                      {b.destination}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[13px] font-semibold text-[var(--text-primary)] tabular-nums">
                      {fmtCad(b.amount_cad)} CAD
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {b.booking_status || 'Confirmed'}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
