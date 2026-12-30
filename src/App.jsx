import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { TopNav } from './components/TopNav';
import { SideRail } from './components/SideRail';
import { AIChatView } from './components/AIChatView';
import { InboxView } from './components/InboxView';
import { OverviewView } from './components/OverviewView';
import { BookingsView } from './components/BookingsView';
import { LeadsView } from './components/LeadsView';
import { FollowUpsView } from './components/FollowUpsView';
import { TechnicalView } from './components/TechnicalView';
import { SainikCallerView } from './components/SainikCallerView';

export default function App() {
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/sainik-caller')) {
    return <SainikCallerView />;
  }

  // Dashboard Home Page is dedicated to MAYA
  const [activeTab, setActiveTab] = useState('chat');
  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem('maya_theme') || 'dark';
    }
    return 'dark';
  });
  const [status, setStatus] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [loadingDash, setLoadingDash] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingAIPrompt, setPendingAIPrompt] = useState('');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('maya_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const fetchAll = useCallback(async () => {
    setRefreshing(true);
    try {
      const [stRes, dashRes] = await Promise.allSettled([api.getStatus(), api.getDashboard()]);
      if (stRes.status === 'fulfilled') setStatus(stRes.value);
      if (dashRes.status === 'fulfilled') setDashboard(dashRes.value);
    } catch (err) {
      console.error('Failed to load dashboard:', err);
    } finally {
      setLoadingDash(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleAskAI = (prompt) => {
    setPendingAIPrompt(prompt);
    setActiveTab('chat');
  };

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  return (
    <div className="min-h-screen luxury-backdrop text-zinc-100 p-2.5 sm:p-4 transition-colors duration-300">
      <div className="max-w-[1520px] mx-auto rounded-[28px] app-shell p-3 sm:p-5 backdrop-blur-2xl">
        <TopNav
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          status={status}
          onRefresh={fetchAll}
          refreshing={refreshing}
          theme={theme}
          onToggleTheme={toggleTheme}
        />

        <div className="flex gap-3 sm:gap-4">
          <SideRail activeTab={activeTab} onSelectTab={setActiveTab} />

          <main className="flex-1 min-w-0">
            {activeTab === 'chat' && (
              <AIChatView
                status={status}
                initialPrompt={pendingAIPrompt}
                onConsumeInitialPrompt={() => setPendingAIPrompt('')}
                onDataMutated={fetchAll}
              />
            )}
            {activeTab === 'dashboard' && (
              <OverviewView
                data={dashboard}
                loading={loadingDash}
                onAskAI={handleAskAI}
                onNavigate={setActiveTab}
              />
            )}
            {activeTab === 'inbox' && (
              <InboxView onDataMutated={fetchAll} onAskAI={handleAskAI} />
            )}
            {activeTab === 'leads' && (
              <LeadsView onDataMutated={fetchAll} onAskAI={handleAskAI} />
            )}
            {activeTab === 'followups' && <FollowUpsView onAskAI={handleAskAI} />}
            {activeTab === 'bookings' && (
              <BookingsView onDataMutated={fetchAll} onAskAI={handleAskAI} />
            )}
            {activeTab === 'technical' && (
              <TechnicalView
                dashboard={dashboard}
                loadingDash={loadingDash}
                status={status}
                onAskAI={handleAskAI}
                onNavigate={setActiveTab}
              />
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
