import React from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  Inbox,
  Plane,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';

function fmtCad(n) {
  return `$${Math.round(Number(n || 0)).toLocaleString('en-CA')} CAD`;
}

function sourceBadge(source = '') {
  const s = String(source || '').toLowerCase();
  if (s.includes('whatsapp')) return 'bg-emerald-500/15 text-emerald-400 border-emerald-400/30';
  if (s.includes('insta')) return 'bg-pink-500/15 text-pink-400 border-pink-400/30';
  if (s.includes('face')) return 'bg-blue-500/15 text-blue-400 border-blue-400/30';
  return 'bg-violet-500/15 text-violet-300 border-violet-400/30';
}

function tempBadge(temp = 'Warm') {
  const t = String(temp || '').toLowerCase();
  if (t === 'hot') return 'bg-rose-500/15 text-rose-400 border-rose-400/30';
  if (t === 'cold') return 'bg-sky-500/15 text-sky-400 border-sky-400/30';
  return 'bg-amber-500/15 text-amber-400 border-amber-400/30';
}

export function OverviewView({ data, loading, onAskAI, onNavigate }) {
  const kpis = data?.kpis || {};
  const recentLeads = (data?.recentLeads || []).slice(0, 5);
  const recentBookings = (data?.recentBookings || []).slice(0, 5);

  const cards = [
    {
      label: 'Total Enquiries',
      value: loading ? '—' : String(kpis.totalLeads ?? 0),
      sub: `${kpis.newLeads ?? 0} New • ${kpis.fbLeads ?? 0} FB • ${kpis.waLeads ?? 0} WA`,
      icon: Users,
      gradient: 'from-violet-500/20 via-purple-500/10 to-transparent',
      iconBg: 'bg-violet-500/20 text-violet-300 border-violet-400/30',
      onClick: () => onNavigate?.('leads'),
    },
    {
      label: 'Active Bookings',
      value: loading ? '—' : String(kpis.totalBookings ?? 0),
      sub: fmtCad(kpis.totalRevenue),
      icon: Plane,
      gradient: 'from-blue-500/20 via-sky-500/10 to-transparent',
      iconBg: 'bg-blue-500/20 text-blue-300 border-blue-400/30',
      onClick: () => onNavigate?.('bookings'),
    },
    {
      label: 'Conversion & Profit',
      value: loading ? '—' : `${kpis.conversionRate ?? 0}%`,
      sub: `Net Profit: ${fmtCad(kpis.totalProfit)}`,
      icon: TrendingUp,
      gradient: 'from-emerald-500/20 via-teal-500/10 to-transparent',
      iconBg: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30',
      onClick: () => onAskAI?.('Maya, aaj ka poora Guruji Travel business summary do — leads, Meta Ads, Gmail aur Calendar.'),
    },
    {
      label: 'Pending Visas & Dues',
      value: loading ? '—' : String(kpis.pendingVisas ?? 0),
      sub: `Pending Payment: ${fmtCad(kpis.pendingPayments)}`,
      icon: CalendarClock,
      gradient: 'from-pink-500/20 via-rose-500/10 to-transparent',
      iconBg: 'bg-pink-500/20 text-pink-300 border-pink-400/30',
      onClick: () => onNavigate?.('followups'),
    },
  ];

  return (
    <div className="space-y-6 pb-4">
      {/* Minimal Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-1">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Business Overview
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Only what matters today — enquiries, bookings, and follow-ups at a glance.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => onNavigate?.('inbox')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/[0.05] hover:bg-violet-500/15 border border-white/[0.1] hover:border-violet-400/40 text-xs sm:text-sm font-medium text-zinc-200 transition cursor-pointer"
          >
            <Inbox className="w-4 h-4 text-blue-400" />
            Open Live Inbox
          </button>
          <button
            onClick={() =>
              onAskAI?.(
                'Maya, aaj ka poora Guruji Travel business summary do — leads, Meta Ads, Gmail, Calendar aur Google tasks.'
              )
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-gradient-to-r from-violet-500 via-blue-500 to-emerald-400 text-white preserve-white text-xs sm:text-sm font-semibold shadow-[0_8px_24px_-6px_rgba(139,92,246,0.5)] hover:brightness-110 transition cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            Ask Maya for Today&apos;s Report
          </button>
        </div>
      </div>

      {/* 4 Minimal Colour-Coded KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              onClick={card.onClick}
              className={`group text-left glass-card glass-card-hover rounded-3xl p-5 relative overflow-hidden cursor-pointer`}
            >
              <div className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${card.gradient} opacity-75`} />
              <div className="relative z-10 flex items-start justify-between">
                <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center ${card.iconBg}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <ArrowUpRight className="w-4 h-4 text-zinc-500 group-hover:text-violet-300 transition" />
              </div>
              <div className="relative z-10 mt-5">
                <div className="text-xs font-medium text-zinc-400">{card.label}</div>
                <div className="font-display text-3xl font-bold text-white mt-1 tracking-tight">
                  {card.value}
                </div>
                <div className="text-xs text-zinc-400 mt-1.5 truncate">{card.sub}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* 2-Column Clean Activity Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Recent Enquiries */}
        <section className="glass-panel rounded-3xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-white">Recent Enquiries</h2>
              <p className="text-xs text-zinc-400 mt-0.5">Latest customer messages from IG, FB &amp; WhatsApp</p>
            </div>
            <button
              onClick={() => onNavigate?.('leads')}
              className="text-xs font-medium text-violet-400 hover:text-violet-300 cursor-pointer"
            >
              View all CRM →
            </button>
          </div>

          <div className="space-y-2.5">
            {recentLeads.length === 0 ? (
              <div className="text-xs text-zinc-500 py-8 text-center">No recent enquiries yet.</div>
            ) : (
              recentLeads.map((lead) => (
                <div
                  key={lead.id}
                  onClick={() => onNavigate?.('inbox')}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white/[0.025] hover:bg-violet-500/[0.08] border border-white/[0.06] hover:border-violet-400/30 transition cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-white truncate">
                        {lead.client_name || 'Customer'}
                      </span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${sourceBadge(lead.source)}`}>
                        {lead.source || 'Social'}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-400 truncate mt-1">
                      {lead.route_or_destination || lead.service_interest || 'Travel Enquiry'}
                      {lead.travel_month ? ` • ${lead.travel_month}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[10px] px-2.5 py-1 rounded-full border font-medium ${tempBadge(lead.temperature)}`}>
                      {lead.temperature || 'Warm'}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Recent Bookings */}
        <section className="glass-panel rounded-3xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-white">Recent Bookings</h2>
              <p className="text-xs text-zinc-400 mt-0.5">Confirmed tickets, visas &amp; holiday packages</p>
            </div>
            <button
              onClick={() => onNavigate?.('bookings')}
              className="text-xs font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
            >
              View all Bookings →
            </button>
          </div>

          <div className="space-y-2.5">
            {recentBookings.length === 0 ? (
              <div className="text-xs text-zinc-500 py-8 text-center">No bookings recorded yet.</div>
            ) : (
              recentBookings.map((b) => (
                <div
                  key={b.id}
                  onClick={() => onNavigate?.('bookings')}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white/[0.025] hover:bg-blue-500/[0.08] border border-white/[0.06] hover:border-blue-400/30 transition cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-white truncate">{b.client_name}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-400/25">
                        {b.service_type}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-400 truncate mt-1">
                      {b.origin_city ? `${b.origin_city} → ` : ''}
                      {b.destination}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-semibold text-emerald-400">{fmtCad(b.amount_cad)}</div>
                    <div className="text-[10px] text-zinc-400">{b.booking_status || 'Confirmed'}</div>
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
