import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ImagePlus,
  Loader2,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../api';

export function CampaignStudioView({ onDataMutated }) {
  const fileInputRef = useRef(null);

  // Form state
  const [goal, setGoal] = useState('Generate WhatsApp flight & visa enquiries');
  const [offer, setOffer] = useState('Canada to India direct & one-stop flight deals + Canada Visitor/Super Visa assistance');
  const [audience, setAudience] = useState('Indian & Punjabi diaspora in GTA, Brampton, Mississauga, Surrey, Calgary (ages 24-60)');
  const [regions, setRegions] = useState('Ontario (Brampton, Mississauga, Toronto), British Columbia (Surrey, Vancouver), Alberta (Calgary, Edmonton)');
  const [dailyBudgetCad, setDailyBudgetCad] = useState('25');
  const [language, setLanguage] = useState('English');
  const [callToAction, setCallToAction] = useState('WhatsApp +1 (416) 827-4163');

  // Poster upload state (JPG / PNG)
  const [posterDataUrl, setPosterDataUrl] = useState('');
  const [posterName, setPosterName] = useState('');
  const [posterSizeKb, setPosterSizeKb] = useState(0);
  const [posterError, setPosterError] = useState('');

  // Generation & Approval state
  const [generating, setGenerating] = useState(false);
  const [activeDraft, setActiveDraft] = useState(null);
  const [clientApproved, setClientApproved] = useState(false);
  const [approving, setApproving] = useState(false);
  const [statusBanner, setStatusBanner] = useState(null);

  // Saved drafts queue
  const [queue, setQueue] = useState([]);
  const [loadingQueue, setLoadingQueue] = useState(true);

  const loadQueue = useCallback(async () => {
    setLoadingQueue(true);
    try {
      const res = await api.listCampaignDrafts();
      setQueue(Array.isArray(res?.drafts) ? res.drafts : []);
    } catch (err) {
      console.error('Failed to load campaign drafts:', err);
    } finally {
      setLoadingQueue(false);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const handlePosterSelect = (file) => {
    setPosterError('');
    if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      setPosterError('Only JPG (.jpg/.jpeg) and PNG (.png) poster images are supported.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setPosterError('Poster image must be under 6 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPosterDataUrl(String(reader.result || ''));
      setPosterName(file.name);
      setPosterSizeKb(Math.round(file.size / 1024));
    };
    reader.readAsDataURL(file);
  };

  const handleClearPoster = () => {
    setPosterDataUrl('');
    setPosterName('');
    setPosterSizeKb(0);
    setPosterError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleGenerate = async (e) => {
    e.preventDefault();
    setGenerating(true);
    setStatusBanner(null);
    setClientApproved(false);
    try {
      const result = await api.generateCampaignDraft({
        goal,
        offer,
        audience,
        regions,
        dailyBudgetCad: Number(dailyBudgetCad) || 25,
        language,
        callToAction,
        posterDataUrl: posterDataUrl || null,
        posterName: posterName || null,
      });
      setActiveDraft(result);
      setStatusBanner({
        type: 'purple',
        text: 'Creator → Critic → Policy Validation complete. Review below and check Client Approval before publishing.',
      });
      await loadQueue();
      if (onDataMutated) onDataMutated();
    } catch (err) {
      setStatusBanner({ type: 'red', text: err.message });
    } finally {
      setGenerating(false);
    }
  };

  const handleApproveAndPublish = async () => {
    if (!activeDraft || !clientApproved) return;
    setApproving(true);
    setStatusBanner(null);
    try {
      const taskId = activeDraft.taskId || `draft-${Date.now()}`;
      const res = await api.approveCampaignDraft(taskId, {
        approvedByClient: true,
        approvedByName: 'Guruji Travel Client',
        posterDataUrl: posterDataUrl || null,
        draft: activeDraft.creatorDraft,
      });
      setStatusBanner({
        type: 'green',
        text:
          res.message ||
          (res.metaCampaignId
            ? `Published as PAUSED draft in Meta Ads Manager (Campaign ID: ${res.metaCampaignId}).`
            : 'Client approval processed.'),
      });
      setClientApproved(false);
      await loadQueue();
      if (onDataMutated) onDataMutated();
    } catch (err) {
      setStatusBanner({ type: 'red', text: err.message });
    } finally {
      setApproving(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-purple-500/15 text-purple-300 border border-purple-500/30">
              <Sparkles className="w-3 h-3" /> Multi-Agent Workflow
            </span>
            <span className="text-xs text-zinc-500">Creator → Critic → Validation → Client Approval → PAUSED Draft</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-white mt-1.5 flex items-center gap-2.5">
            <Megaphone className="w-6 h-6 text-emerald-400" />
            AI Campaign Studio
          </h1>
        </div>
        <button
          onClick={loadQueue}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-zinc-200 transition cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingQueue ? 'animate-spin' : ''}`} />
          Refresh Queue
        </button>
      </div>

      {statusBanner && (
        <div
          className={`rounded-2xl px-4 py-3 text-sm border flex items-center gap-2.5 ${
            statusBanner.type === 'green'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : statusBanner.type === 'red'
              ? 'bg-red-500/10 border-red-500/30 text-red-200'
              : 'bg-purple-500/10 border-purple-500/30 text-purple-200'
          }`}
        >
          {statusBanner.type === 'green' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          ) : statusBanner.type === 'red' ? (
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
          ) : (
            <Sparkles className="w-4 h-4 shrink-0 text-purple-400" />
          )}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* Main 2-Column Builder + AI Review */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Campaign Brief + JPG/PNG Poster Upload */}
        <form
          onSubmit={handleGenerate}
          className="xl:col-span-5 rounded-3xl bg-[#0A120D]/90 border border-white/[0.08] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">1. Campaign Brief & Poster Creative</h2>
            <span className="text-[11px] text-zinc-400">FB & Instagram Ads</span>
          </div>

          {/* Poster Upload Dropzone */}
          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">
              Campaign Poster Image (JPG or PNG, max 6 MB)
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,.jpg,.jpeg,.png"
              className="hidden"
              onChange={(e) => handlePosterSelect(e.target.files?.[0])}
            />
            {posterDataUrl ? (
              <div className="relative rounded-2xl overflow-hidden border border-emerald-500/30 bg-black/40">
                <img
                  src={posterDataUrl}
                  alt="Uploaded campaign poster"
                  className="w-full max-h-60 object-contain bg-black/50"
                />
                <div className="flex items-center justify-between px-3 py-2 bg-black/70 text-xs">
                  <span className="text-emerald-300 truncate">{posterName} ({posterSizeKb} KB)</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-zinc-300 hover:text-white cursor-pointer"
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={handleClearPoster}
                      className="text-red-400 hover:text-red-300 cursor-pointer"
                      title="Remove poster"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handlePosterSelect(e.dataTransfer.files?.[0]);
                }}
                className="w-full rounded-2xl border-2 border-dashed border-white/[0.12] hover:border-emerald-400/50 bg-white/[0.02] hover:bg-emerald-950/20 p-6 flex flex-col items-center justify-center gap-2 transition cursor-pointer"
              >
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300">
                  <ImagePlus className="w-5 h-5" />
                </div>
                <div className="text-sm font-medium text-zinc-200">
                  Click or drag JPG / PNG poster here
                </div>
                <div className="text-xs text-zinc-500">
                  AI inspects your poster to craft matching headline, copy & Meta policy checks
                </div>
              </button>
            )}
            {posterError && <p className="text-xs text-red-400 mt-1.5">{posterError}</p>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Campaign Goal</label>
              <input
                type="text"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                required
                className="w-full rounded-xl bg-black/40 border border-white/[0.08] px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/50"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Daily Budget (CAD)</label>
              <input
                type="number"
                min="5"
                max="5000"
                step="1"
                value={dailyBudgetCad}
                onChange={(e) => setDailyBudgetCad(e.target.value)}
                required
                className="w-full rounded-xl bg-black/40 border border-white/[0.08] px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/50"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-zinc-400 mb-1">Offer / Route / Package Details</label>
            <textarea
              rows={2}
              value={offer}
              onChange={(e) => setOffer(e.target.value)}
              required
              className="w-full rounded-xl bg-black/40 border border-white/[0.08] px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/50"
            />
          </div>

          <div>
            <label className="block text-xs text-zinc-400 mb-1">Target Audience</label>
            <input
              type="text"
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              className="w-full rounded-xl bg-black/40 border border-white/[0.08] px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/50"
            />
          </div>

          <div>
            <label className="block text-xs text-zinc-400 mb-1">Target Regions / Cities</label>
            <input
              type="text"
              value={regions}
              onChange={(e) => setRegions(e.target.value)}
              className="w-full rounded-xl bg-black/40 border border-white/[0.08] px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/50"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Ad Copy Language</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full rounded-xl bg-black/60 border border-white/[0.08] px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/50"
              >
                <option value="English">English</option>
                <option value="Hindi">Hindi</option>
                <option value="Punjabi">Punjabi</option>
                <option value="Bilingual (English + Punjabi)">Bilingual (English + Punjabi)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Call to Action</label>
              <input
                type="text"
                value={callToAction}
                onChange={(e) => setCallToAction(e.target.value)}
                className="w-full rounded-xl bg-black/40 border border-white/[0.08] px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/50"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={generating}
            className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-lime-400 text-[#061009] font-semibold text-sm flex items-center justify-center gap-2 hover:brightness-110 transition disabled:opacity-60 cursor-pointer"
          >
            {generating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Running Creator → Critic AI...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Generate Campaign with AI
              </>
            )}
          </button>
        </form>

        {/* Right: Creator Output + Critic Policy Review + Mandatory Client Approval Gate */}
        <div className="xl:col-span-7 rounded-3xl bg-[#0A120D]/90 border border-white/[0.08] p-5 flex flex-col justify-between gap-4">
          {!activeDraft ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-16 px-4">
              <div className="w-14 h-14 rounded-2xl bg-purple-500/10 border border-purple-500/25 flex items-center justify-center text-purple-300 mb-3">
                <Upload className="w-6 h-6" />
              </div>
              <h3 className="text-base font-semibold text-white">Ready to Draft Your Next Meta Ad</h3>
              <p className="text-xs text-zinc-400 max-w-md mt-1.5 leading-relaxed">
                Upload a JPG or PNG poster on the left and click <strong className="text-zinc-200">Generate Campaign with AI</strong>.
                Our Creator Agent drafts the ad copy and targeting, the Critic Agent checks Meta Ad Policies and compliance,
                and nothing is published to Meta Ads Manager until you explicitly approve it.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-4">
                {/* Pipeline Pills */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      1. Creator Drafted
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/30">
                      2. Critic Score: {activeDraft.criticReview?.score ?? '—'}/100
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      3. Awaiting Client Approval
                    </span>
                  </div>
                  <span className="text-[11px] text-zinc-500">
                    {activeDraft.posterAttached ? `Poster: ${activeDraft.posterName || 'Attached'}` : 'Text-only draft'}
                  </span>
                </div>

                {/* Creator Ad Preview */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-2xl bg-black/40 border border-white/[0.07] p-4 space-y-2.5">
                    <div className="text-xs font-semibold text-emerald-300 uppercase tracking-wider">
                      Creator Agent Output
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Campaign Name</div>
                      <div className="text-sm font-semibold text-white">
                        {activeDraft.creatorDraft?.campaignName || '—'}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-zinc-500 block text-[11px]">Objective</span>
                        <span className="text-blue-300 font-medium">{activeDraft.creatorDraft?.objective || 'OUTCOME_LEADS'}</span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block text-[11px]">Daily Budget</span>
                        <span className="text-emerald-300 font-medium">
                          ${activeDraft.creatorDraft?.dailyBudgetCad ?? dailyBudgetCad} CAD/day
                        </span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Headline</div>
                      <div className="text-xs font-medium text-zinc-100">
                        {activeDraft.creatorDraft?.headline || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Primary Ad Text</div>
                      <div className="text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap">
                        {activeDraft.creatorDraft?.primaryText || '—'}
                      </div>
                    </div>
                    {activeDraft.creatorDraft?.targetingSummary && (
                      <div>
                        <div className="text-[11px] text-zinc-500">Targeting Strategy</div>
                        <div className="text-xs text-zinc-400">
                          {activeDraft.creatorDraft.targetingSummary}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Critic Agent Policy Review */}
                  <div className="rounded-2xl bg-black/40 border border-purple-500/20 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="text-xs font-semibold text-purple-300 uppercase tracking-wider flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4" /> Critic & Policy Check
                      </div>
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                          activeDraft.criticReview?.passed
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {activeDraft.criticReview?.passed ? 'Policy Passed' : 'Needs Review'}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-300 leading-relaxed">
                      {activeDraft.criticReview?.summary || 'Policy & compliance check completed.'}
                    </p>
                    {Array.isArray(activeDraft.criticReview?.checks) && activeDraft.criticReview.checks.length > 0 && (
                      <ul className="space-y-1.5">
                        {activeDraft.criticReview.checks.map((chk, idx) => (
                          <li key={idx} className="text-xs flex items-start gap-2 text-zinc-300">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                            <span>{chk}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {Array.isArray(activeDraft.criticReview?.warnings) && activeDraft.criticReview.warnings.length > 0 && (
                      <ul className="space-y-1.5 pt-1 border-t border-white/[0.06]">
                        {activeDraft.criticReview.warnings.map((w, idx) => (
                          <li key={idx} className="text-xs flex items-start gap-2 text-amber-300">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{w}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>

              {/* Mandatory Client Approval Gate */}
              <div className="rounded-2xl bg-amber-500/[0.07] border border-amber-500/30 p-4 space-y-3">
                <label className="flex items-start gap-2.5 text-xs text-amber-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={clientApproved}
                    onChange={(e) => setClientApproved(e.target.checked)}
                    className="mt-0.5 accent-emerald-400"
                  />
                  <span>
                    <strong>Client Approval Required:</strong> I approve this campaign creative and budget to be created
                    as a <strong>PAUSED</strong> draft in Meta Ads Manager (no ad spend occurs until you switch it ACTIVE).
                  </span>
                </label>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={!clientApproved || approving}
                    onClick={handleApproveAndPublish}
                    className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-[#061009] font-semibold text-xs flex items-center gap-2 transition cursor-pointer"
                  >
                    {approving ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Publishing PAUSED Draft...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve & Create PAUSED Meta Campaign
                      </>
                    )}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Saved Drafts & Approval Queue */}
      <div className="rounded-3xl bg-[#0A120D]/90 border border-white/[0.08] p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-400" />
            Campaign Approval Queue & History
          </h2>
          <span className="text-xs text-zinc-500">{queue.length} saved drafts in Supabase</span>
        </div>

        {loadingQueue ? (
          <div className="text-xs text-zinc-400 py-6 text-center">Loading saved campaign drafts...</div>
        ) : queue.length === 0 ? (
          <div className="text-xs text-zinc-500 py-6 text-center">
            No AI campaign drafts yet. Generate your first campaign above to start the Creator → Critic → Approval pipeline.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.07] text-zinc-400">
                  <th className="py-2 pr-3 font-medium">Campaign</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Critic Score</th>
                  <th className="py-2 pr-3 font-medium">Created</th>
                  <th className="py-2 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {queue.map((item) => {
                  const statusColor =
                    item.status === 'Completed'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : item.status === 'Failed'
                      ? 'bg-red-500/15 text-red-300'
                      : 'bg-amber-500/15 text-amber-300';
                  return (
                    <tr key={item.id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 pr-3 text-zinc-100 font-medium">{item.title || 'Untitled Campaign'}</td>
                      <td className="py-2.5 pr-3">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${statusColor}`}>
                          {item.status}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-purple-300">
                        {item.payload?.criticReview?.score ? `${item.payload.criticReview.score}/100` : '—'}
                      </td>
                      <td className="py-2.5 pr-3 text-zinc-400">
                        {item.created_at ? new Date(item.created_at).toLocaleString() : '—'}
                      </td>
                      <td className="py-2.5 text-right">
                        {item.payload?.creatorDraft && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveDraft({
                                taskId: item.id,
                                creatorDraft: item.payload.creatorDraft,
                                criticReview: item.payload.criticReview,
                                posterAttached: Boolean(item.payload.posterAttached),
                                posterName: item.payload.posterName || '',
                              });
                              setClientApproved(false);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="text-emerald-300 hover:text-emerald-200 font-medium cursor-pointer"
                          >
                            Review
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
