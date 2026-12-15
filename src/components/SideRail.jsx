import React from 'react';
import {
  BarChart3,
  CalendarClock,
  Megaphone,
  MessageSquareText,
  Plane,
  Users,
  Settings,
  Sparkles,
} from 'lucide-react';

const RAIL_ITEMS = [
  { id: 'dashboard', icon: BarChart3, label: 'Dashboard' },
  { id: 'campaigns', icon: Megaphone, label: 'AI Campaigns' },
  { id: 'chat', icon: MessageSquareText, label: 'AI Chat' },
  { id: 'bookings', icon: Plane, label: 'Bookings' },
  { id: 'leads', icon: Users, label: 'FB & WA Leads' },
  { id: 'followups', icon: CalendarClock, label: 'Follow-ups' },
  { id: 'help', icon: Settings, label: 'Setup & Deploy' },
];

export function SideRail({ activeTab, onSelectTab }) {
  return (
    <aside className="hidden lg:flex flex-col items-center justify-between py-4 px-2 w-16 shrink-0">
      <div className="flex flex-col items-center gap-3">
        {RAIL_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              title={item.label}
              className={`w-11 h-11 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer ${
                active
                  ? 'emerald-glow-border bg-emerald-950/70 text-lime-300'
                  : 'bg-[#0A110D]/80 border border-white/[0.06] text-zinc-400 hover:text-zinc-100 hover:border-emerald-500/30'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
            </button>
          );
        })}
      </div>

      <button
        onClick={() => onSelectTab('chat')}
        title="Quick Ask Guruji AI"
        className="w-11 h-11 rounded-full bg-gradient-to-br from-lime-400/20 to-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-lime-300 hover:scale-105 transition cursor-pointer"
      >
        <Sparkles className="w-[18px] h-[18px]" />
      </button>
    </aside>
  );
}
