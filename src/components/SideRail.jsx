import React from 'react';
import {
  CalendarClock,
  Inbox,
  LayoutDashboard,
  Plane,
  Sparkles,
  Users,
  Wrench,
} from 'lucide-react';

const RAIL_ITEMS = [
  { id: 'chat', icon: Sparkles, label: 'Maya Home' },
  { id: 'dashboard', icon: LayoutDashboard, label: 'Overview' },
  { id: 'inbox', icon: Inbox, label: 'Live Inbox' },
  { id: 'leads', icon: Users, label: 'CRM' },
  { id: 'followups', icon: CalendarClock, label: 'Follow-ups' },
  { id: 'bookings', icon: Plane, label: 'Bookings' },
];

export function SideRail({ activeTab, onSelectTab }) {
  const techActive = activeTab === 'technical';

  return (
    <aside className="hidden lg:flex flex-col items-center justify-between py-3 px-1.5 w-14 shrink-0">
      <div className="flex flex-col items-center gap-2.5">
        {RAIL_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              title={item.label}
              className={`w-10 h-10 rounded-2xl flex items-center justify-center transition-all duration-200 cursor-pointer ${
                active
                  ? 'bg-gradient-to-br from-violet-500 via-blue-500 to-emerald-400 text-white preserve-white shadow-[0_8px_20px_-6px_rgba(139,92,246,0.6)]'
                  : 'bg-white/[0.03] border border-white/[0.07] text-zinc-400 hover:text-white hover:border-violet-400/35'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
            </button>
          );
        })}
      </div>

      <button
        onClick={() => onSelectTab('technical')}
        title="Technical"
        className={`w-10 h-10 rounded-2xl flex items-center justify-center transition-all duration-200 cursor-pointer ${
          techActive
            ? 'bg-gradient-to-br from-violet-500 to-pink-500 text-white preserve-white shadow-lg'
            : 'bg-white/[0.03] border border-white/[0.07] text-zinc-400 hover:text-violet-300 hover:border-violet-400/35'
        }`}
      >
        <Wrench className="w-[17px] h-[17px]" />
      </button>
    </aside>
  );
}
