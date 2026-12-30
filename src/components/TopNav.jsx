import React from 'react';
import { Compass, Moon, RefreshCw, Sun } from 'lucide-react';

const NAV_ITEMS = [
  { id: 'chat', label: 'Maya' },
  { id: 'dashboard', label: 'Overview' },
  { id: 'inbox', label: 'Inbox' },
  { id: 'leads', label: 'CRM' },
  { id: 'followups', label: 'Follow-ups' },
  { id: 'bookings', label: 'Bookings' },
  { id: 'technical', label: 'Technical' },
];

export function TopNav({
  activeTab,
  onSelectTab,
  status,
  onRefresh,
  refreshing,
  theme = 'dark',
  onToggleTheme,
}) {
  const isOnline = Boolean(status?.supabaseConnected || status?.metaAiConnected);

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 px-2 pb-4">
      {/* Left Brand Mark + Minimal Floating Pill Nav */}
      <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
        <button
          onClick={() => onSelectTab('chat')}
          className="group flex items-center gap-2.5 focus:outline-none cursor-pointer"
          title="Guruji Travel — Maya Home"
        >
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-violet-500 via-blue-500 to-emerald-400 p-[1.5px] shadow-[0_0_24px_rgba(139,92,246,0.4)]">
            <div className="w-full h-full rounded-[14px] bg-[#0B0D1A] flex items-center justify-center group-hover:bg-[#13172C] transition">
              <Compass className="w-5 h-5 text-violet-300" />
            </div>
          </div>
          <div className="hidden sm:block text-left">
            <div className="font-display font-bold text-sm tracking-tight text-white leading-none">
              Guruji Travel
            </div>
            <div className="text-[11px] bg-gradient-to-r from-violet-400 via-blue-400 to-emerald-400 bg-clip-text text-transparent font-semibold mt-0.5">
              MAYA AI Workspace
            </div>
          </div>
        </button>

        {/* Minimal Navigation Bar — Maya First, Technical Last */}
        <nav className="flex items-center gap-1 p-1.5 rounded-full bg-white/[0.04] border border-white/[0.08] backdrop-blur-xl shadow-lg overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            const isTech = item.id === 'technical';
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`px-3.5 sm:px-4 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-all duration-200 cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-gradient-to-r from-violet-500 via-blue-500 to-emerald-400 text-white preserve-white shadow-[0_6px_20px_-6px_rgba(139,92,246,0.6)]'
                    : isTech
                    ? 'text-zinc-400 hover:text-violet-300 hover:bg-white/[0.05]'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Right Status Indicator, Light/Dark Mode & Refresh */}
      <div className="flex items-center gap-2">
        <div
          title={isOnline ? 'MAYA Online' : 'Connecting...'}
          className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.04] border border-emerald-400/25"
        >
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
          </span>
          <span className="text-[11px] font-medium text-emerald-400">Online</span>
        </div>

        <button
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="w-9 h-9 rounded-full bg-white/[0.04] border border-white/[0.09] flex items-center justify-center text-zinc-400 hover:text-violet-300 hover:border-violet-400/40 transition cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          onClick={onRefresh}
          title="Refresh data"
          className="w-9 h-9 rounded-full bg-white/[0.04] border border-white/[0.09] flex items-center justify-center text-zinc-400 hover:text-blue-300 hover:border-blue-400/40 transition cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-violet-400' : ''}`} />
        </button>

        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-violet-500/30 via-blue-500/25 to-pink-500/25 border border-violet-400/40 flex items-center justify-center text-xs font-bold text-white shadow-[0_0_16px_rgba(139,92,246,0.25)]">
          GT
        </div>
      </div>
    </header>
  );
}
