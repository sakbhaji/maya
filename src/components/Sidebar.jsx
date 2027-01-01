import React, { useState } from 'react';
import {
  Bot,
  CalendarClock,
  CalendarDays,
  Calculator,
  DollarSign,
  FileText,
  Inbox,
  LayoutGrid,
  Kanban,
  LogOut,
  Menu,
  Moon,
  Plane,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  Wrench,
  X,
} from 'lucide-react';

const PRIMARY_NAV = [
  { id: 'chat', label: 'Maya', icon: Sparkles },
  { id: 'dashboard', label: 'Overview', icon: LayoutGrid },
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'leads', label: 'CRM', icon: Users },
  { id: 'team-pipeline', label: 'Pipeline & Team', icon: Kanban },
  { id: 'quotes', label: 'Quotes', icon: Calculator },
  { id: 'followups', label: 'Follow-ups', icon: CalendarClock },
  { id: 'bookings', label: 'Bookings', icon: Plane },
  { id: 'visas', label: 'Visas & Reminders', icon: ShieldCheck },
  { id: 'content-calendar', label: 'Content Calendar', icon: CalendarDays },
  { id: 'wa-templates', label: 'WA Templates', icon: FileText },
  { id: 'wa-expenses', label: 'WA Expenses', icon: DollarSign },
  { id: 'agent-hub', label: 'Agent Hub', icon: Bot },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  status,
  onRefresh,
  refreshing,
  theme = 'light',
  onToggleTheme,
  passwordProtected = false,
  onLogout,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const isOnline = Boolean(status?.supabaseConnected || status?.metaAiConnected);

  const handleNav = (id) => {
    onSelectTab(id);
    setMobileOpen(false);
  };

  const renderSidebarBody = () => (
    <div className="flex flex-col h-full">
      {/* Brand Header */}
      <div className="px-4 pt-5 pb-4 flex items-center justify-between">
        <button
          onClick={() => handleNav('chat')}
          className="flex items-center gap-2.5 text-left focus:outline-none cursor-pointer"
        >
          <div className="w-8 h-8 rounded-[9px] bg-[#1D1D1F] dark:bg-white flex items-center justify-center text-[11px] font-semibold tracking-tight text-white dark:text-[#1D1D1F] shadow-xs">
            GT
          </div>
          <div>
            <div className="font-display text-[13.5px] font-semibold leading-tight text-[var(--text-primary)]">
              Guruji Travel
            </div>
            <div className="text-[11px] text-[var(--text-muted)] leading-tight mt-0.5">
              MAYA Workspace
            </div>
          </div>
        </button>

        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 px-2.5 py-2 space-y-0.5 overflow-y-auto">
        <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Workspace
        </div>
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => handleNav(item.id)}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-[13px] font-medium transition cursor-pointer ${
                active
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Bottom Pinned: Technical + Theme + Sync */}
      <div className="p-2.5 border-t border-[var(--border-hairline)] space-y-1">
        <button
          onClick={() => handleNav('technical')}
          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-[13px] font-medium transition cursor-pointer ${
            activeTab === 'technical'
              ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Wrench
            className={`w-4 h-4 shrink-0 ${
              activeTab === 'technical' ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
            }`}
          />
          <span>Technical</span>
        </button>

        <div className="flex items-center justify-between px-2.5 pt-2 pb-1">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <span
              className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-400'}`}
            />
            <span>{isOnline ? 'Connected' : 'Syncing'}</span>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={onRefresh}
              title="Refresh data"
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[var(--accent)]' : ''}`} />
            </button>
            <button
              onClick={onToggleTheme}
              title={theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
            >
              {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            </button>
            {passwordProtected && onLogout && (
              <button
                onClick={onLogout}
                title="Lock dashboard"
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-500 hover:bg-[var(--bg-hover)] transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Top Bar */}
      <div className="lg:hidden flex items-center justify-between px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)] sticky top-0 z-30">
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setMobileOpen(true)}
            className="p-1.5 rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="font-display text-sm font-semibold text-[var(--text-primary)]">
            Guruji Travel
          </span>
        </div>
        <button
          onClick={onToggleTheme}
          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
        >
          {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>
      </div>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div className="w-[240px] mac-sidebar h-full shadow-2xl">{renderSidebarBody()}</div>
          <div className="flex-1 bg-black/25 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Desktop Fixed macOS Sidebar */}
      <aside className="hidden lg:block w-[232px] shrink-0 mac-sidebar h-screen sticky top-0">
        {renderSidebarBody()}
      </aside>
    </>
  );
}
