import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { Sidebar } from './components/Sidebar';
import { AIChatView } from './components/AIChatView';
import { InboxView } from './components/InboxView';
import { OverviewView } from './components/OverviewView';
import { BookingsView } from './components/BookingsView';
import { LeadsView } from './components/LeadsView';
import { FollowUpsView } from './components/FollowUpsView';
import { TechnicalView } from './components/TechnicalView';
import { SainikCallerView } from './components/SainikCallerView';
import { AgentHubView } from './components/AgentHubView';

export default function App() {
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/sainik-caller')) {
    return <SainikCallerView />;
  }

  // Dashboard Home Page is dedicated exclusively to MAYA
  const [activeTab, setActiveTab] = useState('chat');
  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem('maya_theme_v2') || 'light';
    }
    return 'light';
  });
  const [status, setStatus] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [loadingDash, setLoadingDash] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingAIPrompt, setPendingAIPrompt] = useState('');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('maya_theme_v2', theme);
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

  const toggleTheme = () => setTheme((t) => (t === 'light' ? 'dark' : 'light'));

  return (
    <div className="min-h-screen mac-canvas flex flex-col lg:flex-row">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        status={status}
        onRefresh={fetchAll}
        refreshing={refreshing}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <main className="flex-1 min-w-0 min-h-screen">
        {activeTab === 'chat' ? (
          <AIChatView
            status={status}
            initialPrompt={pendingAIPrompt}
            onConsumeInitialPrompt={() => setPendingAIPrompt('')}
            onDataMutated={fetchAll}
          />
        ) : (
          <div className="max-w-[1360px] mx-auto px-4 sm:px-8 py-6 sm:py-7">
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
            {activeTab === 'agent-hub' && (
              <AgentHubView onDataMutated={fetchAll} />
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
          </div>
        )}
      </main>
    </div>
  );
}
