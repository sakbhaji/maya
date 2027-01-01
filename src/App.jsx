import React, { useCallback, useEffect, useState } from 'react';
import { api, setUnauthorizedHandler } from './api';
import { Sidebar } from './components/Sidebar';
import { AIChatView } from './components/AIChatView';
import { InboxView } from './components/InboxView';
import { OverviewView } from './components/OverviewView';
import { BookingsView } from './components/BookingsView';
import { VisasView } from './components/VisasView';
import { LeadsView } from './components/LeadsView';
import { TeamPipelineView } from './components/TeamPipelineView';
import { QuotesView } from './components/QuotesView';
import { FollowUpsView } from './components/FollowUpsView';
import { TechnicalView } from './components/TechnicalView';
import { SainikCallerView } from './components/SainikCallerView';
import { AgentHubView } from './components/AgentHubView';
import { ContentCalendarView } from './components/ContentCalendarView';
import { WhatsAppTemplatesView } from './components/WhatsAppTemplatesView';
import { WhatsAppExpensesView } from './components/WhatsAppExpensesView';
import { LoginGate } from './components/LoginGate';

export default function App() {
  const isSainikRoute =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/sainik-caller');

  // Dashboard Home Page is dedicated exclusively to MAYA
  const [activeTab, setActiveTab] = useState('chat');
  const [authState, setAuthState] = useState({
    checking: true,
    authenticated: false,
    passwordProtected: false,
    error: '',
  });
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
  const [pendingQuoteLeadId, setPendingQuoteLeadId] = useState('');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('maya_theme_v2', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const checkSession = useCallback(async () => {
    try {
      const s = await api.authSession();
      setAuthState({
        checking: false,
        authenticated: Boolean(s.authenticated),
        passwordProtected: Boolean(s.passwordProtected),
        error: '',
      });
    } catch (err) {
      // Fail closed on network/server errors instead of unlocking the dashboard
      setAuthState({
        checking: false,
        authenticated: false,
        passwordProtected: true,
        error: err?.message || 'Unable to verify session. Please retry.',
      });
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthState({ checking: false, authenticated: false, passwordProtected: true, error: '' });
    });
    checkSession();
    return () => setUnauthorizedHandler(null);
  }, [checkSession]);

  const fetchAll = useCallback(async () => {
    if (!authState.authenticated || isSainikRoute) return;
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
  }, [authState.authenticated, isSainikRoute]);

  useEffect(() => {
    if (authState.authenticated && !isSainikRoute) {
      fetchAll();
    }
  }, [authState.authenticated, isSainikRoute, fetchAll]);

  const handleLogout = async () => {
    await api.authLogout().catch(() => {});
    setAuthState((prev) => ({ ...prev, authenticated: !prev.passwordProtected, error: '' }));
  };

  if (authState.checking) {
    return (
      <div className="min-h-screen mac-canvas flex items-center justify-center text-xs text-[var(--text-muted)]">
        Checking security session...
      </div>
    );
  }

  if (authState.error) {
    return (
      <div className="min-h-screen mac-canvas flex flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm font-medium text-[var(--text-primary)]">{authState.error}</p>
        <button
          onClick={() => {
            setAuthState((prev) => ({ ...prev, checking: true, error: '' }));
            checkSession();
          }}
          className="mac-btn-primary px-4 py-2 rounded-[10px] text-xs font-medium cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (authState.passwordProtected && !authState.authenticated) {
    return <LoginGate onAuthenticated={checkSession} />;
  }

  if (isSainikRoute) {
    return <SainikCallerView />;
  }

  const handleAskAI = (prompt) => {
    setPendingAIPrompt(prompt);
    setActiveTab('chat');
  };

  const handleBuildQuoteForLead = (leadId) => {
    setPendingQuoteLeadId(leadId || '');
    setActiveTab('quotes');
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
        passwordProtected={authState.passwordProtected}
        onLogout={handleLogout}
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
                onBuildQuote={handleBuildQuoteForLead}
              />
            )}
            {activeTab === 'inbox' && (
              <InboxView onDataMutated={fetchAll} onAskAI={handleAskAI} />
            )}
            {activeTab === 'leads' && (
              <LeadsView onDataMutated={fetchAll} onAskAI={handleAskAI} />
            )}
            {activeTab === 'team-pipeline' && (
              <TeamPipelineView
                onDataMutated={fetchAll}
                onNavigate={setActiveTab}
                onBuildQuote={handleBuildQuoteForLead}
              />
            )}
            {activeTab === 'quotes' && (
              <QuotesView
                onDataMutated={fetchAll}
                onNavigate={setActiveTab}
                initialLeadId={pendingQuoteLeadId}
                onConsumeInitialLeadId={() => setPendingQuoteLeadId('')}
              />
            )}
            {activeTab === 'followups' && <FollowUpsView onAskAI={handleAskAI} />}
            {activeTab === 'bookings' && (
              <BookingsView onDataMutated={fetchAll} onAskAI={handleAskAI} />
            )}
            {activeTab === 'visas' && <VisasView onDataMutated={fetchAll} />}
            {activeTab === 'content-calendar' && (
              <ContentCalendarView onDataMutated={fetchAll} />
            )}
            {activeTab === 'wa-templates' && <WhatsAppTemplatesView />}
            {activeTab === 'wa-expenses' && <WhatsAppExpensesView />}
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
