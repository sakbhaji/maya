import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { TopNav } from './components/TopNav';
import { SideRail } from './components/SideRail';
import { AIChatView } from './components/AIChatView';
import { InboxView } from './components/InboxView';
import { DashboardView } from './components/DashboardView';
import { BookingsView } from './components/BookingsView';
import { LeadsView } from './components/LeadsView';
import { FollowUpsView } from './components/FollowUpsView';
import { AppsView } from './components/AppsView';
import { HelpView } from './components/HelpView';
import { SainikCallerView } from './components/SainikCallerView';

export default function App() {
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/sainik-caller')) {
    return <SainikCallerView />;
  }

  const [activeTab, setActiveTab] = useState('chat');
  const [status, setStatus] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [loadingDash, setLoadingDash] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingAIPrompt, setPendingAIPrompt] = useState('');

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

  return (
    <div className="min-h-screen luxury-backdrop text-zinc-100 p-3 sm:p-5">
      <div className="max-w-[1520px] mx-auto rounded-[32px] border border-white/[0.08] bg-[#060A08]/80 shadow-[0_30px_100px_-20px_rgba(0,0,0,0.95)] p-3 sm:p-5 backdrop-blur-2xl">
        <TopNav
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          status={status}
          onRefresh={fetchAll}
          refreshing={refreshing}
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
            {activeTab === 'inbox' && (
              <InboxView onDataMutated={fetchAll} onAskAI={handleAskAI} />
            )}
            {activeTab === 'dashboard' && (
              <DashboardView
                data={dashboard}
                loading={loadingDash}
                onAskAI={handleAskAI}
                onNavigate={setActiveTab}
              />
            )}
            {activeTab === 'bookings' && (
              <BookingsView onDataMutated={fetchAll} onAskAI={handleAskAI} />
            )}
            {activeTab === 'leads' && (
              <LeadsView onDataMutated={fetchAll} onAskAI={handleAskAI} />
            )}
            {activeTab === 'followups' && <FollowUpsView onAskAI={handleAskAI} />}
            {activeTab === 'apps' && <AppsView />}
            {activeTab === 'help' && <HelpView status={status} />}
          </main>
        </div>
      </div>
    </div>
  );
}
