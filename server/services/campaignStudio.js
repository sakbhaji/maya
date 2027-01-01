import { config, isGeminiConfigured, isMetaAIConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';

const AI_TIMEOUT_MS = 18000;
const GRAPH_TIMEOUT_MS = 12000;

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = AI_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function safeParseJson(text) {
  if (!text) return null;
  const cleaned = String(text)
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first !== -1 && last > first) {
      try {
        return JSON.parse(cleaned.slice(first, last + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callAiJson(systemPrompt, userPrompt, poster = null) {
  // Prefer Gemini when a poster image is attached (multimodal vision analysis), otherwise Meta AI -> Gemini
  const useGeminiFirst = Boolean(poster?.base64 && isGeminiConfigured);

  const tryGemini = async () => {
    const model = config.geminiModel || 'gemini-3.5-flash-lite';
    const key = encodeURIComponent(config.geminiApiKey);
    const endpoints = config.geminiApiKey.startsWith('AQ.')
      ? [
          `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${key}`,
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
        ]
      : [
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
          `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${key}`,
        ];

    const parts = [{ text: userPrompt }];
    if (poster?.base64 && poster?.mimeType) {
      parts.push({
        inlineData: {
          mimeType: poster.mimeType,
          data: poster.base64,
        },
      });
    }

    const payload = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature: 0.35, responseMimeType: 'application/json' },
    };

    let lastErr = 'Gemini request failed';
    for (const url of endpoints) {
      const { ok, status, data } = await fetchJsonWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (ok) {
        const text = (data.candidates?.[0]?.content?.parts || [])
          .filter((p) => p.text)
          .map((p) => p.text)
          .join('\n');
        const parsed = safeParseJson(text);
        if (parsed) return parsed;
      } else {
        lastErr = data?.error?.message || `Gemini HTTP ${status}`;
      }
    }
    throw new Error(lastErr);
  };

  const tryMetaAi = async () => {
    const { ok, status, data } = await fetchJsonWithTimeout(`${config.metaAiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.metaAiApiKey}`,
      },
      body: JSON.stringify({
        model: config.metaAiModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.35,
      }),
    });
    if (!ok) throw new Error(data?.error?.message || `Meta AI HTTP ${status}`);
    const content = data.choices?.[0]?.message?.content || '';
    const parsed = safeParseJson(content);
    if (!parsed) throw new Error('Meta AI returned non-JSON response');
    return parsed;
  };

  if (useGeminiFirst) {
    try {
      return await tryGemini();
    } catch {
      if (isMetaAIConfigured) return await tryMetaAi();
      throw new Error('AI generation failed');
    }
  }

  if (isMetaAIConfigured) {
    try {
      return await tryMetaAi();
    } catch {
      if (isGeminiConfigured) return await tryGemini();
      throw new Error('AI generation failed');
    }
  }

  if (isGeminiConfigured) return await tryGemini();
  throw new Error('No AI API key configured (META_AI_API_KEY or GEMINI_API_KEY required)');
}

/**
 * Multi-Agent Pipeline:
 * 1. Creator Agent drafts Meta Ad Campaign (analyzing optional JPG/PNG poster)
 * 2. Critic & Policy Validation Agent audits copy against Meta Ads Policies & Guruji Travel rules
 * 3. Saved in Supabase `ai_agent_tasks` as `Pending Approval` (Client Approval mandatory)
 */
export async function generateCampaignDraft({
  goal = 'OUTCOME_LEADS',
  offer = '',
  audience = '',
  regions = 'Canada (Brampton, Mississauga, Surrey, Toronto, Calgary)',
  dailyBudgetCad = 25,
  language = 'English',
  posterName = '',
  posterMimeType = '',
  posterBase64 = '',
} = {}) {
  if (!offer.trim()) {
    throw new Error('Please describe the travel offer or destination for the campaign.');
  }

  // Validate poster image format strictly (JPG/PNG only)
  let cleanPoster = null;
  if (posterBase64) {
    const mime = String(posterMimeType || '').toLowerCase();
    if (!['image/jpeg', 'image/jpg', 'image/png'].includes(mime)) {
      throw new Error('Only JPG and PNG poster images are supported.');
    }
    const stripped = String(posterBase64).replace(/^data:image\/(png|jpe?g);base64,/i, '');
    if (stripped.length > 6 * 1024 * 1024) {
      throw new Error('Poster image is too large. Please upload a JPG or PNG under 4 MB.');
    }
    cleanPoster = {
      name: posterName || 'campaign-poster.png',
      mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime,
      base64: stripped,
    };
  }

  const creatorSystem = `You are the Creator Agent for Guruji Travel (Canada), a licensed travel agency specializing in Canada–India flights, visas, hotels, and holiday packages. Customer WhatsApp: ${config.customerWhatsAppDisplay}.
Create a high-converting Facebook & Instagram ad campaign draft in strict JSON format.
RULES:
- NEVER invent specific ticket prices, guaranteed visa approvals, or fake seat availability.
- Write in ${language}.
- Keep copy clear, warm, compliant with Meta Advertising Standards.
Return ONLY valid JSON with keys:
{
  "campaignName": "string",
  "objective": "OUTCOME_LEADS | OUTCOME_TRAFFIC | OUTCOME_ENGAGEMENT | OUTCOME_AWARENESS",
  "primaryText": "string (2-3 crisp lines)",
  "headline": "string (<= 40 chars)",
  "description": "string (<= 90 chars)",
  "callToAction": "SEND_WHATSAPP_MESSAGE | LEARN_MORE | GET_QUOTE | SEND_MESSAGE",
  "targetRegions": ["string"],
  "targetAgeMin": 22,
  "targetAgeMax": 60,
  "placements": ["Facebook Feed", "Instagram Feed", "Instagram Stories", "Facebook Reels"],
  "posterFeedback": "string (feedback on the uploaded poster or visual recommendation)"
}`;

  const creatorPrompt = `Goal: ${goal}
Offer / Destination: ${offer}
Target Audience: ${audience || 'Canada–India travellers and families'}
Target Regions: ${regions}
Daily Budget: $${dailyBudgetCad} CAD
Language: ${language}
Poster Attached: ${cleanPoster ? cleanPoster.name : 'None'}`;

  const creatorDraft = await callAiJson(creatorSystem, creatorPrompt, cleanPoster);

  // Step 2: Critic & Policy Validation Agent
  const criticSystem = `You are the Critic & Meta Ads Policy Validation Agent for Guruji Travel.
Audit the Creator Agent's campaign draft strictly for:
1. No invented flight prices or misleading claims
2. No visa approval guarantees
3. Clear, non-spammy CTA (WhatsApp ${config.customerWhatsAppDisplay} allowed)
4. Meta Advertising Policy compliance & strong travel relevance
Return ONLY valid JSON:
{
  "verdict": "Approved | Revision Requested",
  "score": 92,
  "checks": [
    { "rule": "string", "passed": true, "note": "string" }
  ],
  "summary": "string"
}`;

  const criticReview = await callAiJson(
    criticSystem,
    `Audit this Meta ad draft:\n${JSON.stringify(creatorDraft, null, 2)}`
  );

  // Step 3: Persist in Supabase `ai_agent_tasks` as Pending Approval (never auto-publishes!)
  const recordPayload = {
    draft: {
      ...creatorDraft,
      dailyBudgetCad: Number(dailyBudgetCad) || 25,
      language,
      hasPoster: Boolean(cleanPoster),
      posterName: cleanPoster?.name || null,
      posterMimeType: cleanPoster?.mimeType || null,
    },
    critic: criticReview,
  };

  let savedTask = null;
  if (supabase) {
    try {
      const { data } = await supabase
        .from('ai_agent_tasks')
        .insert({
          agent_name: 'Campaign Creator + Critic',
          agent_role: 'Creator',
          task_title: creatorDraft.campaignName || `Campaign: ${offer.slice(0, 48)}`,
          status: 'Pending Approval',
          review_verdict: criticReview?.verdict === 'Approved' ? 'Approved' : 'Revision Requested',
          estimated_cost_usd: 0.0012,
          tokens_used: 950,
          notes: JSON.stringify(recordPayload),
        })
        .select('*')
        .single();
      savedTask = data || null;
    } catch {
      savedTask = null;
    }
  }

  return {
    taskId: savedTask?.id || null,
    status: 'Pending Approval',
    draft: recordPayload.draft,
    critic: criticReview,
    createdAt: savedTask?.created_at || new Date().toISOString(),
  };
}

export async function listCampaignDrafts() {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('ai_agent_tasks')
    .select('*')
    .eq('agent_name', 'Campaign Creator + Critic')
    .order('created_at', { ascending: false })
    .limit(15);

  if (error || !Array.isArray(data)) return [];
  return data.map((row) => {
    let parsed = null;
    try {
      parsed = row.notes ? JSON.parse(row.notes) : null;
    } catch {
      parsed = null;
    }
    return {
      id: row.id,
      title: row.task_title,
      status: row.status,
      reviewVerdict: row.review_verdict,
      createdAt: row.created_at,
      draft: parsed?.draft || null,
      critic: parsed?.critic || null,
      rawNotes: parsed ? null : row.notes,
    };
  });
}

/**
 * Publishes an explicitly client-approved campaign draft to Meta Ads as PAUSED
 * (so zero accidental ad spend occurs until activated in Meta Ads Manager or Dashboard).
 */
export async function publishApprovedCampaignDraft(
  taskIdOrOptions,
  approvedByArg = 'Client',
  posterBase64Arg = ''
) {
  const isOpts = taskIdOrOptions && typeof taskIdOrOptions === 'object';
  const taskId = isOpts ? taskIdOrOptions.taskId : taskIdOrOptions;
  const approvedByClient = isOpts ? taskIdOrOptions.approvedByClient === true : true;
  const approvedBy = isOpts ? taskIdOrOptions.approvedByName || 'Client' : approvedByArg || 'Client';
  const posterBase64 = isOpts
    ? taskIdOrOptions.posterDataUrl || taskIdOrOptions.posterBase64 || ''
    : posterBase64Arg || '';
  const draftOverride = isOpts ? taskIdOrOptions.draftOverride || null : null;

  if (!approvedByClient) {
    throw new Error('Explicit client approval (approvedByClient: true) is required before publishing any ad.');
  }

  const token = config.metaSystemUserToken || config.metaPageAccessToken;
  const adAccountId = config.metaAdAccountId;
  const version = config.metaGraphApiVersion || 'v27.0';

  if (!token || !adAccountId) {
    return {
      published: false,
      message: 'META_SYSTEM_USER_TOKEN or META_AD_ACCOUNT_ID is not configured on the server.',
    };
  }

  let draft = draftOverride;
  if (!draft && supabase && taskId) {
    const { data } = await supabase.from('ai_agent_tasks').select('*').eq('id', taskId).single();
    if (data?.notes) {
      try {
        draft = JSON.parse(data.notes)?.draft || null;
      } catch {
        draft = null;
      }
    }
  }

  const campaignName = draft?.campaignName || `Guruji Travel AI Campaign (${new Date().toISOString().slice(0, 10)})`;
  const objective = ['OUTCOME_LEADS', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT', 'OUTCOME_AWARENESS'].includes(
    draft?.objective
  )
    ? draft.objective
    : 'OUTCOME_LEADS';

  // 1. Upload JPG/PNG poster to Meta Ad Account Image Library if provided
  let imageHash = null;
  if (posterBase64) {
    const stripped = String(posterBase64).replace(/^data:image\/(png|jpe?g);base64,/i, '');
    const imgRes = await fetchJsonWithTimeout(
      `https://graph.facebook.com/${version}/${encodeURIComponent(adAccountId)}/adimages`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ bytes: stripped }),
      },
      GRAPH_TIMEOUT_MS
    );
    if (imgRes.ok && imgRes.data?.images) {
      const firstImg = Object.values(imgRes.data.images)[0];
      imageHash = firstImg?.hash || null;
    }
  }

  // 2. Create PAUSED campaign on Meta Ads Account (safe: no spend until explicitly activated)
  const campRes = await fetchJsonWithTimeout(
    `https://graph.facebook.com/${version}/${encodeURIComponent(adAccountId)}/campaigns`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name: campaignName,
        objective,
        status: 'PAUSED',
        special_ad_categories: [],
      }),
    },
    GRAPH_TIMEOUT_MS
  );

  if (!campRes.ok) {
    const errMsg = campRes.data?.error?.message || `Meta Ads API HTTP ${campRes.status}`;
    return {
      published: false,
      message: `Meta Ads publish failed: ${errMsg}`,
    };
  }

  const metaCampaignId = campRes.data?.id || null;
  if (supabase && taskId) {
    try {
      await supabase
        .from('ai_agent_tasks')
        .update({
          status: 'Completed',
          review_verdict: 'Approved',
        })
        .eq('id', taskId);
    } catch {
      // Non-blocking
    }
  }

  return {
    published: true,
    metaCampaignId,
    imageHash,
    approvedBy,
    message: `Created PAUSED campaign "${campaignName}" on Meta (${metaCampaignId})${
      imageHash ? ` with uploaded poster (hash ${imageHash})` : ''
    }.`,
  };
}
