import React from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  CartesianGrid,
} from 'recharts';
import {
  DollarSign,
  TrendingUp,
  Plane,
  Users,
  Sparkles,
  ArrowUpRight,
  Clock,
} from 'lucide-react';

const SERVICE_COLORS = ['#4ade80', '#a3e635', '#10b981', '#2dd4bf'];

function formatCAD(val) {
  return `$${Number(val || 0).toLocaleString('en-CA', { maximumFractionDigits: 0 })}`;
}

function StatusBadge({ status }) {
  const map = {
    Confirmed: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    Completed: 'bg-lime-500/15 text-lime-300 border-lime-400/30',
    'In Progress': 'bg-sky-500/15 text-sky-300 border-sky-400/30',
    'Pending Docs': 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    Cancelled: 'bg-red-500/15 text-red-300 border-red-400/30',
    Paid: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    Partial: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    Pending: 'bg-zinc-500/20 text-zinc-300 border-zinc-500/30',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
        map[status] || 'bg-white/10 text-zinc-300 border-white/15'
      }`}
    >
      {status}
    </span>
  );
}

const DarkTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl bg-[#08100B]/95 border border-emerald-400/30 px-3.5 py-2.5 shadow-2xl backdrop-blur-xl text-xs">
      {label && <div className="text-zinc-400 font-medium mb-1">{label}</div>}
      {payload.map((entry, idx) => (
        <div key={idx} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-zinc-300">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
            {entry.name}
          </span>
          <span className="font-semibold text-white">
            {entry.name.toLowerCase().includes('revenue') || entry.name.toLowerCase().includes('profit')
              ? `${formatCAD(entry.value)} CAD`
              : entry.value}
          </span>
        </div>
      ))}
    </div>
  );
};

export function DashboardView({ data, loading, onAskAI, onNavigate }) {
  if (loading || !data) {
    return (
      <div className="glass-panel rounded-[26px] p-12 flex items-center justify-center text-sm text-zinc-400 min-h-[540px]">
        Loading live Supabase analytics...
      </div>
    );
  }

  const { kpis, monthlyTrend, serviceBreakdown, leadSourceBreakdown, recentBookings } = data;

  const kpiCards = [
    {
      label: 'Total Revenue (CAD)',
      value: formatCAD(kpis.totalRevenue),
      sub: `${kpis.totalBookings} active bookings`,
      icon: DollarSign,
      accent: 'from-lime-400/20 to-emerald-500/5',
    },
    {
      label: 'Net Agency Profit',
      value: formatCAD(kpis.totalProfit),
      sub: `${kpis.totalRevenue ? Math.round((kpis.totalProfit / kpis.totalRevenue) * 100) : 0}% avg margin`,
      icon: TrendingUp,
      accent: 'from-emerald-400/20 to-teal-500/5',
    },
    {
      label: 'FB & WhatsApp Leads',
      value: `${kpis.totalLeads}`,
      sub: `${kpis.fbLeads} Facebook • ${kpis.waLeads} WhatsApp`,
      icon: Users,
      accent: 'from-lime-300/15 to-emerald-500/5',
    },
    {
      label: 'Pending Visas & Dues',
      value: `${kpis.pendingVisas} Visas`,
      sub: `${formatCAD(kpis.pendingPayments)} CAD pending payment`,
      icon: Clock,
      accent: 'from-amber-400/15 to-emerald-500/5',
    },
  ];

  return (
    <div className="space-y-4">
      {/* Top Hero Strip */}
      <div className="glass-panel rounded-[24px] px-6 py-5 flex flex-wrap items-center justify-between gap-4 relative overflow-hidden">
        <div className="pointer-events-none absolute -top-20 left-1/3 w-72 h-72 rounded-full bg-emerald-500/10 blur-[80px]" />
        <div className="relative z-10">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-widest text-emerald-400">
            <Sparkles className="w-3.5 h-3.5" />
            Guruji Travel • Live Supabase Command Center
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1 tracking-tight">
            Executive Overview
          </h1>
        </div>

        <button
          onClick={() =>
            onAskAI('Give me a full executive report of Guruji Travel revenue, profit, pending visas, and hot FB/WhatsApp leads.')
          }
          className="relative z-10 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-lime-400 to-emerald-500 text-zinc-950 font-semibold text-xs sm:text-sm shadow-[0_0_28px_rgba(74,222,128,0.35)] hover:brightness-110 transition cursor-pointer"
        >
          <Sparkles className="w-4 h-4" />
          Ask Guruji AI to Analyze
        </button>
      </div>

      {/* 4 Luxury KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="glass-card glass-card-hover rounded-[22px] p-5 relative overflow-hidden"
            >
              <div
                className={`pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b ${card.accent} opacity-60`}
              />
              <div className="relative z-10 flex items-start justify-between">
                <div>
                  <div className="text-xs font-medium text-zinc-400">{card.label}</div>
                  <div className="font-display text-2xl sm:text-3xl font-bold text-white mt-2 tabular-nums tracking-tight">
                    {card.value}
                  </div>
                  <div className="text-xs text-emerald-300/80 mt-2">{card.sub}</div>
                </div>
                <div className="w-10 h-10 rounded-xl bg-emerald-500/12 border border-emerald-400/25 flex items-center justify-center text-lime-300">
                  <Icon className="w-5 h-5" />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Charts Row 1: Revenue Trend + Service Mix */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Monthly Revenue & Profit Area Chart */}
        <div className="glass-panel rounded-[24px] p-6 xl:col-span-2">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="font-display font-semibold text-base text-white">
                Revenue & Profit Trend (CAD)
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Last 6 months live aggregation from Supabase bookings
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-zinc-300">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                Revenue
              </span>
              <span className="flex items-center gap-1.5 text-zinc-300">
                <span className="w-2.5 h-2.5 rounded-full bg-lime-300" />
                Profit
              </span>
            </div>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlyTrend} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4ade80" stopOpacity={0.38} />
                    <stop offset="95%" stopColor="#4ade80" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="profGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#bef264" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#bef264" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" stroke="#71717a" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis
                  stroke="#71717a"
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `$${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                />
                <Tooltip content={<DarkTooltip />} />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  name="Revenue"
                  stroke="#4ade80"
                  strokeWidth={2.5}
                  fill="url(#revGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="profit"
                  name="Profit"
                  stroke="#bef264"
                  strokeWidth={2}
                  fill="url(#profGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Service Breakdown Donut */}
        <div className="glass-panel rounded-[24px] p-6 flex flex-col">
          <h2 className="font-display font-semibold text-base text-white">Service Revenue Mix</h2>
          <p className="text-xs text-zinc-400 mt-0.5 mb-3">
            Flights, Holiday Packages, Visas & Hotels
          </p>

          <div className="h-[190px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={serviceBreakdown.filter((s) => s.revenue > 0)}
                  dataKey="revenue"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={54}
                  outerRadius={80}
                  paddingAngle={4}
                  stroke="none"
                >
                  {serviceBreakdown.map((entry, index) => (
                    <Cell key={entry.name} fill={SERVICE_COLORS[index % SERVICE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip content={<DarkTooltip />} />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="space-y-2 mt-auto pt-2">
            {serviceBreakdown.map((item, idx) => (
              <div key={item.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-zinc-300">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: SERVICE_COLORS[idx % SERVICE_COLORS.length] }}
                  />
                  {item.name} ({item.count})
                </span>
                <span className="font-semibold text-white tabular-nums">
                  {formatCAD(item.revenue)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Charts Row 2: Lead Channels + Recent Supabase Entries */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Facebook vs WhatsApp Lead Sources */}
        <div className="glass-panel rounded-[24px] p-6">
          <h2 className="font-display font-semibold text-base text-white">
            Facebook & WhatsApp Channels
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5 mb-4">
            Leads vs Confirmed Bookings by source
          </p>

          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={leadSourceBreakdown} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="source" stroke="#71717a" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#71717a" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip content={<DarkTooltip />} />
                <Bar dataKey="leads" name="Leads" fill="#a3e635" radius={[6, 6, 0, 0]} />
                <Bar dataKey="bookings" name="Bookings" fill="#22c55e" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Recent Supabase Bookings Table */}
        <div className="glass-panel rounded-[24px] p-6 xl:col-span-2 overflow-hidden">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display font-semibold text-base text-white">
                Recent Supabase Entries
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Live bookings synced across Canada-India & global routes
              </p>
            </div>
            <button
              onClick={() => onNavigate('bookings')}
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-lime-300 transition cursor-pointer"
            >
              View All
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.07] text-zinc-400">
                  <th className="pb-3 font-medium">Client</th>
                  <th className="pb-3 font-medium">Service</th>
                  <th className="pb-3 font-medium">Route / Destination</th>
                  <th className="pb-3 font-medium">Source</th>
                  <th className="pb-3 font-medium text-right">Amount</th>
                  <th className="pb-3 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {recentBookings.map((b) => (
                  <tr
                    key={b.id}
                    className="hover:bg-white/[0.025] transition cursor-pointer"
                    onClick={() =>
                      onAskAI(`Tell me all details of booking ${b.booking_ref} for ${b.client_name} and ask if I want to update anything.`)
                    }
                  >
                    <td className="py-3 pr-3">
                      <div className="font-medium text-white">{b.client_name}</div>
                      <div className="text-[11px] text-zinc-500">{b.booking_ref}</div>
                    </td>
                    <td className="py-3 pr-3">
                      <span className="inline-flex items-center gap-1 text-zinc-300">
                        <Plane className="w-3 h-3 text-emerald-400" />
                        {b.service_type}
                      </span>
                    </td>
                    <td className="py-3 pr-3 text-zinc-300">
                      {b.origin_city ? `${b.origin_city} → ` : ''}
                      {b.destination}
                    </td>
                    <td className="py-3 pr-3 text-zinc-400">{b.lead_source}</td>
                    <td className="py-3 pr-3 text-right font-semibold text-white tabular-nums">
                      {formatCAD(b.amount_cad)}
                    </td>
                    <td className="py-3 text-right">
                      <StatusBadge status={b.booking_status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
