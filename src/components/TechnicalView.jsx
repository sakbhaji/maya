import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { DashboardView } from './DashboardView';
import { AppsView } from './AppsView';
import { HelpView } from './HelpView';
import { MetaReviewPanel } from './MetaReviewPanel';

const SUB_TABS = [
  { id: 'brain', label: 'AI Brain & Memory' },
  { id: 'meta-review', label: 'Meta App Review' },
  { id: 'command', label: 'Command Centre & Ads' },
  { id: 'apps', label: 'Apps & Integrations' },
  { id: 'setup', label: 'Setup & Deploy' },
];

export function TechnicalView({ dashboard, loadingDash, status, onAskAI, onNavigate }) {
  const [subTab, setSubTab] = useState('brain');
  const [mayaStatus, setMayaStatus] = useState(null);
  const [memories, setMemories] = useState([]);
  const [prs, setPrs] = useState([]);
  const [newRule, setNewRule] = useState('');
  const [loadingBrain, setLoadingBrain] = useState(false);
  const [savingRule, setSavingRule] = useState(false);

  const loadBrain = async () => {
    setLoadingBrain(true);
    try {
      const [stRes, memRes, prRes] = await Promise.allSettled([
        fetch('/api/maya/status', { credentials: 'same-origin' }).then((r) => r.json()),
        fetch('/api/maya/memory', { credentials: 'same-origin' }).then((r) => r.json()),
        fetch('/api/maya/self-heal/prs', { credentials: 'same-origin' }).then((r) => r.json()),
      ]);
      if (stRes.status === 'fulfilled' && stRes.value?.ok) setMayaStatus(stRes.value);
      if (memRes.status === 'fulfilled' && memRes.value?.ok) setMemories(memRes.value.items || []);
      if (prRes.status === 'fulfilled' && prRes.value?.ok) setPrs(prRes.value.prs || []);
    } catch {
      // non-blocking
    } finally {
      setLoadingBrain(false);
    }
  };

  useEffect(() => {
    if (subTab === 'brain') loadBrain();
  }, [subTab]);

  const handleSaveRule = async (e) => {
    e.preventDefault();
    const text = newRule.trim();
    if (!text || savingRule) return;
    setSavingRule(true);
    try {
      const response = await fetch('/api/maya/memory', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'owner_rule', text }),
      });
      const res = await response.json().catch(() => ({}));
      if (!response.ok || !res?.ok) {
        window.alert(res?.error || `Failed to save rule (${response.status})`);
        return;
      }
      setNewRule('');
      await loadBrain();
    } finally {
      setSavingRule(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + macOS Segmented Control */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
            Technical
          </h1>
          <p className="text-[13px] text-[var(--text-muted)] mt-1">
            AI Brain, persistent rules, self-healing PRs, Meta Ads logs, and system configuration.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center p-1 rounded-[11px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
          {SUB_TABS.map((t) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-1.5 rounded-[8px] text-[12px] font-medium transition cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {subTab === 'brain' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="mac-surface rounded-[14px] p-4">
              <div className="text-[12px] text-[var(--text-muted)]">Emergency Stop</div>
              <div className="font-display text-[17px] font-semibold text-[var(--text-primary)] mt-1.5">
                {mayaStatus?.emergencyStop?.on ? 'Paused' : 'Running'}
              </div>
            </div>
            <div className="mac-surface rounded-[14px] p-4">
              <div className="text-[12px] text-[var(--text-muted)]">Saved Rules &amp; Lessons</div>
              <div className="font-display text-[17px] font-semibold text-[var(--text-primary)] mt-1.5 tabular-nums">
                {mayaStatus?.ownerRulesCount ?? 0} rules · {mayaStatus?.selfLearnedLessonsCount ?? 0} learned
              </div>
            </div>
            <div className="mac-surface rounded-[14px] p-4">
              <div className="text-[12px] text-[var(--text-muted)]">Flights &amp; Hosting</div>
              <div className="font-display text-[15px] font-semibold text-[var(--text-primary)] mt-1.5">
                Flights: {mayaStatus?.serpApiConfigured ? 'Live' : 'Off'} · Vercel:{' '}
                {mayaStatus?.vercelConfigured ? 'Connected' : 'Off'}
              </div>
            </div>
            <div className="mac-surface rounded-[14px] p-4">
              <div className="text-[12px] text-[var(--text-muted)]">Self-Heal PRs</div>
              <div className="font-display text-[17px] font-semibold text-[var(--text-primary)] mt-1.5 tabular-nums">
                {prs.length} open
              </div>
            </div>
          </div>

          <section className="mac-surface rounded-[14px] overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
              <div>
                <h2 className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
                  Persistent Memory &amp; Owner Rules
                </h2>
                <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                  Permanent instructions stored in Supabase and automatically followed by Maya.
                </p>
              </div>
              <button
                onClick={loadBrain}
                className="mac-btn-secondary p-2 rounded-[9px] cursor-pointer"
                title="Refresh"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingBrain ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <form onSubmit={handleSaveRule} className="flex gap-2.5">
                <input
                  type="text"
                  value={newRule}
                  onChange={(e) => setNewRule(e.target.value)}
                  placeholder="Add a permanent rule for Maya..."
                  className="mac-input flex-1 rounded-[10px] px-3.5 py-2 text-[13px]"
                />
                <button
                  type="submit"
                  disabled={!newRule.trim() || savingRule}
                  className="mac-btn-primary px-4 py-2 rounded-[10px] text-[13px] font-medium disabled:opacity-40 cursor-pointer"
                >
                  {savingRule ? 'Saving...' : 'Save Rule'}
                </button>
              </form>

              <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-[11px] overflow-hidden">
                {memories.length === 0 ? (
                  <div className="px-4 py-6 text-center text-[12px] text-[var(--text-muted)]">
                    No rules saved yet.
                  </div>
                ) : (
                  memories.map((m) => (
                    <div key={m.id} className="px-4 py-3 flex items-center justify-between gap-3 bg-[var(--bg-surface)]">
                      <span className="text-[13px] text-[var(--text-primary)]">{m.text}</span>
                      <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] text-[var(--text-muted)] shrink-0">
                        {m.scope || 'rule'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {subTab === 'meta-review' && <MetaReviewPanel />}

      {subTab === 'command' && (
        <DashboardView
          data={dashboard}
          loading={loadingDash}
          onAskAI={onAskAI}
          onNavigate={onNavigate}
        />
      )}

      {subTab === 'apps' && <AppsView />}

      {subTab === 'setup' && <HelpView status={status} />}
    </div>
  );
}
