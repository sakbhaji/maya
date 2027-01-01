import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Edit3,
  FlaskConical,
  Lock,
  Play,
  Power,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../api';

const SAMPLE_PROMPTS = {
  'meta-ads': 'Draft a $35 CAD/day Brampton & Surrey Toronto-to-Delhi flight lead ad campaign.',
  'campaign-auditing': 'Audit our last 30 days Meta Ads spend and identify the top performing Canadian region.',
  'customer-communication': 'Sat Sri Akal ji, Toronto to Amritsar flight ticket price kitna hai?',
  'travel-sales': 'Qualify a hot lead asking for 2 return tickets YYZ to DEL in December + Super Visa info.',
  'follow-ups': 'Draft a polite 24-hour WhatsApp follow-up for a quoted Calgary-to-Delhi flight lead.',
  analytics: 'Prepare the 6 AM America/Toronto executive summary for yesterday leads, bookings, and ad spend.',
  'ai-calling': 'Write a 15-second bilingual Hinglish/English AI voice callback opener for a hot flight lead.',
  'resource-optimization': 'Audit our token-saving fast path and confirm spending limits before publishing any ad.',
};

export function SkillLibrarySection() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [editingSkill, setEditingSkill] = useState(null);
  const [editForm, setEditForm] = useState({ content_md: '', max_budget_cad: 0, max_tokens: 600, requires_approval: false });
  const [savingEdit, setSavingEdit] = useState(false);

  const [testingSkill, setTestingSkill] = useState(null);
  const [testPrompt, setTestPrompt] = useState('');
  const [testBudget, setTestBudget] = useState('25');
  const [runningTest, setRunningTest] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [notice, setNotice] = useState('');

  const loadSkills = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.listSkills();
      setData(res);
    } catch (err) {
      setError(err.message || 'Failed to load Skill Library');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSkills();
  }, [loadSkills]);

  const handleToggleEnabled = async (skill) => {
    setBusyId(skill.skill_id);
    setNotice('');
    try {
      await api.updateSkill(skill.skill_id, { enabled: !skill.enabled });
      setNotice(`Skill "${skill.skill_id}" ${!skill.enabled ? 'enabled' : 'disabled'}.`);
      await loadSkills();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  };

  const openEditor = (skill) => {
    setEditingSkill(skill);
    setEditForm({
      content_md: skill.content_md || '',
      max_budget_cad: Number(skill.max_budget_cad || 0),
      max_tokens: Number(skill.max_tokens || 600),
      requires_approval: Boolean(skill.requires_approval),
    });
    setError('');
  };

  const handleSaveEdit = async () => {
    if (!editingSkill) return;
    setSavingEdit(true);
    setError('');
    try {
      await api.updateSkill(editingSkill.skill_id, {
        content_md: editForm.content_md,
        max_budget_cad: Number(editForm.max_budget_cad || 0),
        max_tokens: Number(editForm.max_tokens || 600),
        requires_approval: Boolean(editForm.requires_approval),
      });
      setNotice(`Saved & security-verified "${editingSkill.skill_id}".`);
      setEditingSkill(null);
      await loadSkills();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  const openTester = (skill) => {
    setTestingSkill(skill);
    setTestPrompt(SAMPLE_PROMPTS[skill.skill_id] || `Test ${skill.skill_id} for Guruji Travel.`);
    setTestBudget(String(skill.max_budget_cad || 25));
    setTestResult(null);
    setError('');
  };

  const handleRunTest = async () => {
    if (!testingSkill || !testPrompt.trim()) return;
    setRunningTest(true);
    setTestResult(null);
    setError('');
    try {
      const res = await api.testSkill(testingSkill.skill_id, {
        prompt: testPrompt,
        budgetCad: Number(testBudget || 0),
      });
      setTestResult(res);
      await loadSkills();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunningTest(false);
    }
  };

  const skills = data?.skills || [];
  const summary = data?.summary || { total: 0, enabled: 0, disabled: 0, verified: 0, fastPathCount: 0, totalTokensSaved: 0 };

  return (
    <section className="glass-panel rounded-[24px] p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-purple-400" />
            7. Modular Skill Library & Admin Control
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Agent Skills Open Standard (<span className="font-mono text-zinc-300">/src/skills/</span>) • Progressive dynamic loading • Creator/Critic &amp; Spending Limits
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <ShieldCheck className="w-3.5 h-3.5" />
            {summary.verified}/{summary.total} Security Verified
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-purple-500/15 text-purple-300 border border-purple-500/30">
            <Zap className="w-3.5 h-3.5" />
            {Number(summary.totalTokensSaved || 0).toLocaleString()} Tokens Saved
          </span>
          <button
            onClick={loadSkills}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white/5 hover:bg-white/10 text-zinc-200 border border-white/10 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Reload
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2 text-xs text-emerald-300 flex items-center justify-between">
          <span>{notice}</span>
          <button onClick={() => setNotice('')} className="underline text-[11px] cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2 text-xs text-red-300">
          {error}
        </div>
      )}

      {loading && skills.length === 0 ? (
        <div className="py-10 text-center text-xs text-zinc-400">Loading modular Guruji Travel skills...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {skills.map((skill) => (
            <div
              key={skill.skill_id}
              className={`rounded-2xl p-4 border flex flex-col justify-between gap-3 transition ${
                skill.enabled
                  ? 'bg-white/[0.025] border-white/[0.08] hover:border-purple-500/35'
                  : 'bg-black/30 border-white/[0.04] opacity-65'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-purple-300 font-semibold">
                      {skill.category}
                    </div>
                    <div className="text-sm font-semibold text-white font-mono mt-0.5">{skill.skill_id}</div>
                  </div>
                  <button
                    disabled={busyId === skill.skill_id}
                    onClick={() => handleToggleEnabled(skill)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-semibold border cursor-pointer transition ${
                      skill.enabled
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                        : 'bg-zinc-800 text-zinc-400 border-white/10 hover:text-white'
                    }`}
                    title={skill.enabled ? 'Disable skill' : 'Enable skill'}
                  >
                    <Power className="w-3 h-3" />
                    {skill.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <p className="text-[11px] text-zinc-400 leading-relaxed line-clamp-3">{skill.description}</p>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-300 text-[10px] border border-emerald-500/20">
                    <CheckCircle2 className="w-2.5 h-2.5" /> {skill.security_status}
                  </span>
                  {skill.requires_approval && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-500/10 text-orange-300 text-[10px] border border-orange-500/20">
                      <Lock className="w-2.5 h-2.5" /> Approval Gate
                    </span>
                  )}
                  {Number(skill.max_budget_cad) > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-300 text-[10px] border border-blue-500/20">
                      Cap ${skill.max_budget_cad} CAD
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-white/[0.06]">
                <span className="text-[10px] text-zinc-500 truncate" title={skill.license}>
                  {skill.max_tokens} tok max
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => openEditor(skill)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/10 text-zinc-200 text-[11px] font-medium border border-white/10 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" /> Edit
                  </button>
                  <button
                    onClick={() => openTester(skill)}
                    disabled={!skill.enabled}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 text-[11px] font-medium border border-purple-500/35 cursor-pointer disabled:opacity-40"
                  >
                    <FlaskConical className="w-3 h-3" /> Test
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Admin Edit Skill Modal */}
      {editingSkill && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl rounded-2xl bg-[#0a120e] border border-white/15 p-5 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs text-purple-400 font-semibold uppercase">Edit SKILL.md (Security Scanned)</div>
                <h3 className="text-lg font-bold text-white font-mono">{editingSkill.skill_id}</h3>
              </div>
              <button
                onClick={() => setEditingSkill(null)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Daily Spending Cap (CAD)</label>
                <input
                  type="number"
                  min="0"
                  value={editForm.max_budget_cad}
                  onChange={(e) => setEditForm((f) => ({ ...f, max_budget_cad: e.target.value }))}
                  className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Max AI Tokens</label>
                <input
                  type="number"
                  min="100"
                  max="2000"
                  value={editForm.max_tokens}
                  onChange={(e) => setEditForm((f) => ({ ...f, max_tokens: e.target.value }))}
                  className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer pb-2">
                  <input
                    type="checkbox"
                    checked={editForm.requires_approval}
                    onChange={(e) => setEditForm((f) => ({ ...f, requires_approval: e.target.checked }))}
                    className="rounded border-white/20"
                  />
                  Require Client Approval Gate
                </label>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">SKILL.md Content (YAML Frontmatter + Instructions)</label>
              <textarea
                rows={14}
                value={editForm.content_md}
                onChange={(e) => setEditForm((f) => ({ ...f, content_md: e.target.value }))}
                className="w-full rounded-xl bg-black/60 border border-white/15 p-3 text-xs font-mono text-zinc-200 leading-relaxed"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setEditingSkill(null)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveEdit}
                disabled={savingEdit}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-semibold text-xs cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {savingEdit ? 'Scanning & Saving...' : 'Scan & Save Skill'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Test Skill Modal */}
      {testingSkill && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-[#0a120e] border border-purple-500/30 p-5 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs text-purple-400 font-semibold uppercase flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> Live Skill Test Runner (Creator → Critic)
                </div>
                <h3 className="text-lg font-bold text-white font-mono">{testingSkill.skill_id}</h3>
              </div>
              <button
                onClick={() => setTestingSkill(null)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Test Event / Prompt</label>
                <textarea
                  rows={3}
                  value={testPrompt}
                  onChange={(e) => setTestPrompt(e.target.value)}
                  className="w-full rounded-xl bg-black/60 border border-white/15 p-3 text-xs text-white"
                />
              </div>

              {Number(testingSkill.max_budget_cad) > 0 && (
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Simulated Daily Budget (CAD) — Skill Cap: ${testingSkill.max_budget_cad} CAD
                  </label>
                  <input
                    type="number"
                    value={testBudget}
                    onChange={(e) => setTestBudget(e.target.value)}
                    className="w-40 rounded-xl bg-black/60 border border-white/15 px-3 py-1.5 text-xs text-white"
                  />
                </div>
              )}

              <button
                onClick={handleRunTest}
                disabled={runningTest}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-purple-500 to-blue-500 text-white font-semibold text-xs cursor-pointer disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {runningTest ? 'Running Creator → Critic...' : 'Run Skill Test'}
              </button>
            </div>

            {testResult && (
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full font-semibold border ${
                      testResult.status === 'Completed'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : testResult.status === 'Awaiting Approval'
                        ? 'bg-orange-500/15 text-orange-300 border-orange-500/30'
                        : 'bg-red-500/15 text-red-300 border-red-500/30'
                    }`}
                  >
                    Status: {testResult.status}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/30">
                    {testResult.usedFastPath
                      ? `Zero-Token Fast Path (Saved ~${testResult.tokensSaved} tokens)`
                      : `AI Executed (${testResult.provider || 'LLM'})`}
                  </span>
                  <span className="text-zinc-400">{testResult.durationMs}ms</span>
                </div>

                <div>
                  <div className="text-[10px] uppercase text-zinc-400 font-semibold mb-1">Creator Output</div>
                  <div className="rounded-lg bg-black/50 border border-white/[0.06] p-3 text-zinc-100 whitespace-pre-wrap leading-relaxed">
                    {testResult.creatorOutput}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] uppercase text-zinc-400 font-semibold mb-1">Critic Review</div>
                  <div className="text-zinc-200">
                    <strong className="text-white">{testResult.criticVerdict}:</strong> {testResult.criticNotes}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
