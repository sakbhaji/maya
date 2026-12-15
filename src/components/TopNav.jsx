import React from 'react';
import { Compass, RefreshCw } from 'lucide-react';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'campaigns', label: 'AI Campaigns' },
  { id: 'chat', label: 'AI Chat' },
  { id: 'bookings', label: 'Bookings' },
  { id: 'leads', label: 'Leads' },
  { id: 'followups', label: 'Follow-ups' },
  { id: 'apps', label: 'Apps' },
  { id: 'help', label: 'Setup' },
];

export function TopNav({ activeTab, onSelectTab, status, onRefresh, refreshing }) {
  const isOnline = Boolean(status?.supabaseConnected || status?.metaAiConnected);

  return (
    <header className="flex flex-wrap items-center justify-between gap-4 px-2 pb-4">
      {/* Left Brand Mark + Floating Pill Nav */}
      <div className="flex items-center gap-4">
        <button
          onClick={() => onSelectTab('dashboard')}
          className="group flex items-center gap-2.5 focus:outline-none"
          title="Guruji Travel AI"
        >
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-lime-400 via-emerald-400 to-emerald-600 p-[1px] shadow-[0_0_24px_rgba(74,222,128,0.35)]">
            <div className="w-full h-full rounded-[11px] bg-[#08120B] flex items-center justify-center group-hover:bg-[#0B1A10] transition">
              <Compass className="w-5 h-5 text-lime-300" />
            </div>
          </div>
          <div className="hidden sm:block text-left">
            <div className="font-display font-bold text-sm tracking-tight text-white leading-none">
              Guruji Travel
            </div>
            <div className="text-[11px] text-emerald-400/80 font-medium mt-0.5">
              Canada • MAYA Suite
            </div>
          </div>
        </button>

        {/* Center-Left Floating Pill Bar */}
        <nav className="flex items-center gap-1 p-1.5 rounded-full bg-[#09100C]/90 border border-white/[0.07] backdrop-blur-xl shadow-lg">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-all duration-200 cursor-pointer ${
                  active
                    ? 'emerald-glow-border bg-emerald-950/60 text-white'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Right Blinking Signal Band & Avatar */}
      <div className="flex items-center gap-2.5">
        <div
          title={isOnline ? 'MAYA Online' : 'Connecting...'}
          className="flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-[#09100C]/90 border border-emerald-400/20 shadow-[0_0_20px_rgba(34,197,94,0.12)]"
        >
          {/* Glowing Blinking Dot */}
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-lime-400 shadow-[0_0_8px_#4ade80]" />
          </span>

          {/* Animated Signal Band Bars */}
          <div className="flex items-end gap-[3px] h-3.5">
            <span className="w-[3px] h-2 rounded-full bg-emerald-400 signal-bar-1 origin-bottom" />
            <span className="w-[3px] h-3.5 rounded-full bg-lime-300 signal-bar-2 origin-bottom" />
            <span className="w-[3px] h-2.5 rounded-full bg-emerald-400 signal-bar-3 origin-bottom" />
            <span className="w-[3px] h-3 rounded-full bg-lime-400 signal-bar-4 origin-bottom" />
          </div>
        </div>

        <button
          onClick={onRefresh}
          title="Refresh data"
          className="w-9 h-9 rounded-full bg-[#09100C]/90 border border-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-emerald-300 hover:border-emerald-500/40 transition cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-emerald-400' : ''}`} />
        </button>

        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-emerald-500/30 to-lime-400/20 border border-emerald-400/40 flex items-center justify-center text-xs font-bold text-emerald-200 shadow-[0_0_16px_rgba(34,197,94,0.2)]">
          GT
        </div>
      </div>
    </header>
  );
}
