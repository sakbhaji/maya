import React, { useEffect, useState } from 'react';
import {
  Activity,
  Brain,
  Cpu,
  GitPullRequest,
  Plug,
  RefreshCw,
  Settings,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { DashboardView } from './DashboardView';
import { AppsView } from './AppsView';
import { HelpView } from './HelpView';

const SUB_TABS = [
  { id: 'brain', label: 'AI Brain & Memory', icon: Brain },
  { id: 'command', label: 'Command Centre & Ads', icon: Activity },
  { id: 'apps', label: 'Apps & Integrations', icon: Plug },
  { id: 'setup', label: 'Setup & Deploy', icon: Settings },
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
        fetch('/api/maya/status').then((r) => r.json()),
        fetch('/api/maya/memory').then((r) => r.json()),
        fetch('/api/maya/self-heal/prs').then((r) => r.json()),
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
      const res = await fetch('/api/maya/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'owner_rule', text }),
      }).then((r) => r.json());
      if (res?.ok) {
        setNewRule('');
        await loadBrain();
      }
    } finally {
      setSavingRule(false);
    }
  };

  return (
    <div className="space-y-5 pb-4">
      {/* Header & Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-1">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-violet-500/25 via-blue-500/20 to-pink-500/20 border border-violet-400/35 flex items-center justify-center">
            <Wrench className="w-5 h-5 text-violet-300" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white">Technical</h1>
            <p className="text-xs text-zinc-400">
              AI Brain, persistent memory rules, self-healing PRs, Meta Ads command centre, apps &amp; system setup.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
          {SUB_TABS.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-violet-500 to-blue-500 text-white preserve-white shadow-md'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sub-tab 1: AI Brain & Persistent Memory */}
      {subTab === 'brain' && (
        <div className="space-y-5">
          {/* Status Badges */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="glass-card rounded-2xl p-4">
              <div className="text-xs text-zinc-400 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-emerald-400" /> Emergency Stop
              </div>
              <div className="font-display text-lg font-bold text-white mt-1">
                {mayaStatus?.emergencyStop?.on ? 'ACTIVE (Paused)' : 'Normal (Running)'}
              </div>
            </div>
            <div className="glass-card rounded-2xl p-4">
              <div className="text-xs text-zinc-400 flex items-center gap-1.5">
                <Brain className="w-3.5 h-3.5 text-violet-400" /> Owner Rules &amp; Lessons
              </div>
              <div className="font-display text-lg font-bold text-white mt-1">
                {mayaStatus?.ownerRulesCount ?? 0} rules • {mayaStatus?.selfLearnedLessonsCount ?? 0} learned
              </div>
            </div>
            <div className="glass-card rounded-2xl p-4">
              <div className="text-xs text-zinc-400 flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-blue-400" /> Live Flight &amp; Infra
              </div>
              <div className="font-display text-sm font-semibold text-white mt-1.5">
                Flights: {mayaStatus?.serpApiConfigured ? 'Live' : 'Off'} • Vercel:{' '}
                {mayaStatus?.vercelConfigured ? 'Connected' : 'Off'}
              </div>
            </div>
            <div className="glass-card rounded-2xl p-4">
              <div className="text-xs text-zinc-400 flex items-center gap-1.5">
                <GitPullRequest className="w-3.5 h-3.5 text-pink-400" /> Self-Heal PRs
              </div>
              <div className="font-display text-lg font-bold text-white mt-1">
                {prs.length} open
              </div>
            </div>
          </div>

          {/* Add Permanent Owner Rule */}
          <section className="glass-panel rounded-3xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  MAYA Persistent Memory &amp; Owner Rules
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Rules saved here are permanently stored in Supabase and automatically injected into MAYA&apos;s brain.
                </p>
              </div>
              <button
                onClick={loadBrain}
                className="p-2 rounded-full bg-white/[0.05] hover:bg-violet-500/20 text-zinc-400 hover:text-white transition cursor-pointer"
                title="Refresh Brain Status"
              >
                <RefreshCw className={`w-4 h-4 ${loadingBrain ? 'animate-spin text-violet-400' : ''}`} />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="flex gap-2.5 mb-5">
              <input
                type="text"
                value={newRule}
                onChange={(e) => setNewRule(e.target.value)}
                placeholder="Add a permanent rule for MAYA (e.g. Always format routes with IATA airport codes)..."
                className="flex-1 rounded-2xl bg-white/[0.04] border border-white/[0.1] px-4 py-2.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-violet-400/50"
              />
              <button
                type="submit"
                disabled={!newRule.trim() || savingRule}
                className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-violet-500 to-blue-500 text-white preserve-white text-xs font-semibold hover:brightness-110 disabled:opacity-40 transition cursor-pointer"
              >
                {savingRule ? 'Saving...' : 'Save Rule'}
              </button>
            </form>

            <div className="space-y-2">
              {memories.length === 0 ? (
                <div className="text-xs text-zinc-500 py-4 text-center">
                  No rules loaded yet. Add one above or send &quot;REMEMBER ...&quot; from Owner WhatsApp.
                </div>
              ) : (
                memories.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-start justify-between gap-3 p-3.5 rounded-2xl bg-white/[0.025] border border-white/[0.07]"
                  >
                    <div className="text-sm text-zinc-200">{m.text}</div>
                    <span className="text-[10px] px-2.5 py-1 rounded-full bg-violet-500/15 text-violet-300 border border-violet-400/25 shrink-0">
                      {m.scope || 'rule'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* Sub-tab 2: Full Command Centre & Meta Ads (existing DashboardView preserved intact) */}
      {subTab === 'command' && (
        <DashboardView
          data={dashboard}
          loading={loadingDash}
          onAskAI={onAskAI}
          onNavigate={onNavigate}
        />
      )}

      {/* Sub-tab 3: Apps & Integrations */}
      {subTab === 'apps' && <AppsView />}

      {/* Sub-tab 4: Setup & Deploy */}
      {subTab === 'setup' && <HelpView status={status} />}
    </div>
  );
}
