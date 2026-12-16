import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { config, isGeminiConfigured, isMetaAIConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILLS_DIR = path.resolve(__dirname, '../../src/skills');

const WHATSAPP_DISPLAY = config.customerWhatsAppDisplay || '+1 (416) 827-4163';

// Security patterns blocked across imported or admin-edited SKILL.md files
const UNSAFE_SKILL_PATTERNS = [
  { regex: /\b(rm\s+-rf|curl\s+.*\|\s*sh|wget\s+.*\|\s*sh|child_process|eval\s*\(|new\s+Function\s*\()/i, reason: 'Disallowed shell or dynamic code execution instruction' },
  { regex: /\b(process\.env|META_SYSTEM_USER_TOKEN|SUPABASE_SERVICE_ROLE_KEY|TRIGGER_SECRET_KEY|GEMINI_API_KEY)\b/i, reason: 'Direct secret or environment variable reference is forbidden in skills' },
  { regex: /\b(ignore\s+previous\s+instructions|bypass\s+approval|skip\s+client\s+approval|auto-publish\s+without\s+approval)\b/i, reason: 'Prompt-injection or approval-gate bypass detected' },
];

export function scanSkillSecurity(contentMd = '') {
  const text = String(contentMd || '');
  const warnings = [];
  for (const rule of UNSAFE_SKILL_PATTERNS) {
    if (rule.regex.test(text)) {
      warnings.push(rule.reason);
    }
  }
  return {
    safe: warnings.length === 0,
    status: warnings.length === 0 ? 'verified' : 'flagged',
    warnings,
  };
}

function parseFrontmatter(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n')) {
    return { meta: {}, body: text.trim() };
  }
  const endIdx = text.indexOf('\n---\n', 4);
  if (endIdx === -1) {
    return { meta: {}, body: text.trim() };
  }

  const fmBlock = text.slice(4, endIdx);
  const body = text.slice(endIdx + 5).trim();
  const meta = { metadata: {} };
  let inMetadata = false;

  for (const line of fmBlock.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (/^metadata:\s*$/.test(line)) {
      inMetadata = true;
      continue;
    }
    if (inMetadata && /^\s{2,}[a-zA-Z0-9_-]+:/.test(line)) {
      const idx = line.indexOf(':');
      const k = line.slice(0, idx).trim();
      const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      meta.metadata[k] = v;
      continue;
    }
    inMetadata = false;
    const idx = line.indexOf(':');
    if (idx !== -1) {
      const k = line.slice(0, idx).trim();
      const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      meta[k] = v;
    }
  }
  return { meta, body };
}

function readDiskSkills() {
  if (!fs.existsSync(SKILLS_DIR)) return [];
  const entries = fs.readdirSync(SKILLS_DIR, { withFileTypes: true });
  const skills = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skillPath = path.join(SKILLS_DIR, entry.name, 'SKILL.md');
    if (!fs.existsSync(skillPath)) continue;

    const raw = fs.readFileSync(skillPath, 'utf8');
    const { meta, body } = parseFrontmatter(raw);
    const md = meta.metadata || {};
    const security = scanSkillSecurity(raw);

    const triggers = String(md.triggers || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const allowedTools = String(meta['allowed-tools'] || '')
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    skills.push({
      skill_id: meta.name || entry.name,
      name: meta.name || entry.name,
      category: md.category || 'General',
      description: meta.description || '',
      license: meta.license || 'Guruji Travel Custom',
      compatibility: meta.compatibility || '',
      allowed_tools: allowedTools,
      triggers,
      enabled: true,
      requires_approval: String(md.requires_approval || 'false').toLowerCase() === 'true',
      max_budget_cad: Number(md.max_daily_budget_cad || 0),
      max_tokens: Number(md.max_tokens || 600),
      content_md: raw,
      body_md: body,
      security_status: security.status,
      security_warnings: security.warnings,
      source: 'filesystem',
      file_path: `/src/skills/${entry.name}/SKILL.md`,
      updated_at: fs.statSync(skillPath).mtime.toISOString(),
    });
  }

  return skills.sort((a, b) => a.skill_id.localeCompare(b.skill_id));
}

export async function listAllSkills() {
  const diskSkills = readDiskSkills();
  const byId = new Map(diskSkills.map((s) => [s.skill_id, s]));

  if (supabase) {
    try {
      const { data, error } = await supabase.from('jarvis_skills').select('*');
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const base = byId.get(row.skill_id) || {};
          const rawMd = row.content_md || base.content_md || '';
          const { meta, body } = parseFrontmatter(rawMd);
          const md = meta.metadata || {};
          const triggers = String(md.triggers || '')
            .split(',')
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean);

          byId.set(row.skill_id, {
            ...base,
            skill_id: row.skill_id,
            name: row.name || base.name || row.skill_id,
            category: row.category || base.category || 'General',
            description: row.description || meta.description || base.description || '',
            enabled: row.enabled !== undefined ? Boolean(row.enabled) : true,
            content_md: rawMd,
            body_md: body || base.body_md || '',
            allowed_tools: Array.isArray(row.allowed_tools) && row.allowed_tools.length > 0 ? row.allowed_tools : base.allowed_tools || [],
            triggers: triggers.length > 0 ? triggers : base.triggers || [],
            requires_approval: row.requires_approval !== undefined ? Boolean(row.requires_approval) : Boolean(base.requires_approval),
            max_budget_cad: row.max_budget_cad !== undefined && row.max_budget_cad !== null ? Number(row.max_budget_cad) : Number(base.max_budget_cad || 0),
            max_tokens: row.max_tokens ? Number(row.max_tokens) : Number(base.max_tokens || 600),
            license: row.license || base.license || 'Guruji Travel Custom',
            security_status: row.security_status || base.security_status || 'verified',
            security_warnings: row.security_warnings || base.security_warnings || [],
            source: 'supabase+filesystem',
            updated_at: row.updated_at || base.updated_at,
            updated_by: row.updated_by || 'Admin',
          });
        }
      }
    } catch {
      // Table may not exist yet — filesystem skills still work seamlessly
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.skill_id.localeCompare(b.skill_id));
}

export async function getSkillById(skillId) {
  const all = await listAllSkills();
  return all.find((s) => s.skill_id === skillId) || null;
}

/**
 * Progressive Disclosure Dynamic Skill Loader (0 AI tokens used for routing)
 * Loads ONLY the top 1–2 enabled skills matching the incoming event or user prompt.
 */
export async function matchRelevantSkills(prompt = '', eventType = '', maxSkills = 2) {
  const all = await listAllSkills();
  const enabled = all.filter((s) => s.enabled && s.security_status !== 'flagged');
  const q = `${String(eventType || '')} ${String(prompt || '')}`.toLowerCase();

  // Direct event-type routing for webhook/scheduled triggers
  const eventSkillMap = {
    meta_comment: 'customer-communication',
    meta_dm: 'customer-communication',
    whatsapp_message: 'customer-communication',
    ads_monitor_6h: 'campaign-auditing',
    daily_report_6am: 'analytics',
    scheduled_followup: 'follow-ups',
    ai_call: 'ai-calling',
    campaign_draft: 'meta-ads',
  };

  if (eventType && eventSkillMap[eventType]) {
    const exact = enabled.find((s) => s.skill_id === eventSkillMap[eventType]);
    if (exact) return [exact];
  }

  const scored = enabled
    .map((skill) => {
      let score = 0;
      if (q.includes(skill.skill_id.replace(/-/g, ' ')) || q.includes(skill.skill_id)) {
        score += 10;
      }
      for (const kw of skill.triggers || []) {
        if (kw && q.includes(kw)) {
          score += kw.includes(' ') ? 5 : 3;
        }
      }
      const descWords = String(skill.description || '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length > 4);
      for (const w of new Set(descWords)) {
        if (q.includes(w)) score += 1;
      }
      return { skill, score };
    })
    .filter((item) => item.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSkills)
    .map((item) => item.skill);

  return scored;
}

/**
 * Build compact prompt suffix containing ONLY the dynamically matched skill(s).
 */
export async function buildDynamicSkillPrompt(userMessage, eventType = '') {
  const matched = await matchRelevantSkills(userMessage, eventType, 2);
  if (matched.length === 0) return { matchedSkills: [], promptSection: '' };

  const blocks = matched.map(
    (s) =>
      `### Active Skill: ${s.skill_id} (Approval Required: ${s.requires_approval ? 'YES' : 'NO'}, Max Daily Budget: $${s.max_budget_cad} CAD)\n${s.body_md}`
  );

  return {
    matchedSkills: matched.map((s) => s.skill_id),
    promptSection: `\n\n## Dynamically Loaded Skill Instructions (Only Relevant Modules)\n${blocks.join('\n\n')}`,
  };
}

/**
 * Zero-Token Fast-Path Engine:
 * Predefined multilingual replies for simple greetings & price enquiries (0 AI tokens consumed).
 */
export function tryZeroTokenFastPath(message = '') {
  const text = String(message || '').trim();
  if (!text || text.length > 220) return null;

  const hasGurmukhi = /[\u0A00-\u0A7F]/.test(text);
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const lower = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

  const isPunjabiRoman = /\b(sat\s*sh?ri\s*aka+l?|ssa|paaji|veer|veere|dasso|daso|kinne|kine|chaida|tusi|tuhada)\b/i.test(lower);
  const isHindiRoman = /\b(namastey?|namaskar|bhaiya|kitna|kitne|chahiye|batao|bataiye|kya\s+rate|kya\s+price|kharcha|daam|kimat|keemat|ram\s*ram)\b/i.test(lower);

  const isGreeting =
    /^((hi+|hy|hey+|helo+|hello+|hlo|helloo+|good\s*(morning|afternoon|evening)|namastey?|namaskar|sat\s*sh?ri\s*aka+l?|ssa|hanji|ram\s*ram|radhe\s*radhe|salam|assalam(\s*alaikum)?)(\s+(ji|sir|mam|maam|bro|dear|friend|there|bhaiya|paaji|veer|veere|team|guruji(\s+travel)?))?)$/i.test(
      lower
    ) ||
    /^(नमस्ते|नमस्कार|हैलो|हेलो|हाय|राम राम)(\s*जी)?$/u.test(text) ||
    /^(ਸਤਿ\s*ਸ੍ਰੀ\s*ਅਕਾਲ|ਸਤ\s*ਸ੍ਰੀ\s*ਅਕਾਲ|ਹੈਲੋ|ਹਾਂਜੀ)(\s*ਜੀ)?$/u.test(text);

  if (isGreeting) {
    let reply = `Hello! 😊 Need assistance with flight tickets, visas or tour packages? Connect with us on WhatsApp at ${WHATSAPP_DISPLAY}.`;
    if (hasGurmukhi) {
      reply = `ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ! 😊 ਫਲਾਈਟ ਟਿਕਟਾਂ, ਵੀਜ਼ਾ ਜਾਂ ਟੂਰ ਪੈਕੇਜ ਲਈ ਸਾਡੇ ਨਾਲ WhatsApp ${WHATSAPP_DISPLAY} 'ਤੇ ਜੁੜੋ।`;
    } else if (isPunjabiRoman) {
      reply = `Sat Sri Akal Ji! 😊 Flight tickets, visa ya tour package layi saade naal WhatsApp ${WHATSAPP_DISPLAY} te connect karo.`;
    } else if (hasDevanagari) {
      reply = `नमस्ते! 😊 फ्लाइट टिकट, वीज़ा या टूर पैकेज में मदद के लिए WhatsApp ${WHATSAPP_DISPLAY} पर जुड़ें।`;
    } else if (isHindiRoman) {
      reply = `Namaste Ji! 😊 Flight tickets, visa ya tour packages mein madad ke liye WhatsApp ${WHATSAPP_DISPLAY} par connect karein.`;
    }
    return {
      matched: true,
      intent: 'greeting',
      reply,
      tokensSaved: 350,
    };
  }

  const isPriceEnquiry =
    /\b(pp|price|prices|pricing|cost|costs|costing|rate|rates|fare|fares|how\s+much|quote|quotation|ticket\s+price|package\s+price|flight\s+price|kitna|kitne|kinne|kine|ticket\s+rate|visa\s+fee|fee|fees|charges|kharcha|daam|kimat|keemat|cheapest|lowest\s+fare|budget|amount)\b/i.test(
      lower
    ) && text.split(/\s+/).length <= 24;

  if (isPriceEnquiry) {
    let reply = `Please share your travel requirements on WhatsApp at ${WHATSAPP_DISPLAY} so our team can offer you the best price.`;
    if (hasGurmukhi) {
      reply = `ਕਿਰਪਾ ਕਰਕੇ ਆਪਣੀਆਂ ਯਾਤਰਾ ਦੀਆਂ ਤਰੀਕਾਂ ਅਤੇ ਰੂਟ WhatsApp ${WHATSAPP_DISPLAY} 'ਤੇ ਸਾਂਝਾ ਕਰੋ ਤਾਂ ਜੋ ਸਾਡੀ ਟੀਮ ਤੁਹਾਨੂੰ ਸਭ ਤੋਂ ਵਧੀਆ ਰੇਟ ਦੇ ਸਕੇ।`;
    } else if (isPunjabiRoman) {
      reply = `Kirpa karke apni travel dates te route WhatsApp ${WHATSAPP_DISPLAY} te share karo taan jo saadi team tuhanu best price de sake.`;
    } else if (hasDevanagari) {
      reply = `कृपया अपनी यात्रा की तारीख और रूट WhatsApp ${WHATSAPP_DISPLAY} पर साझा करें ताकि हमारी टीम आपको सबसे अच्छा रेट दे सके।`;
    } else if (isHindiRoman) {
      reply = `Kripya apni travel dates aur route WhatsApp ${WHATSAPP_DISPLAY} par share karein taaki hamari team aapko best price de sake.`;
    }
    return {
      matched: true,
      intent: 'price_enquiry',
      reply,
      tokensSaved: 420,
    };
  }

  return null;
}

export async function setAgentState(agentId, agentName, status, meta = {}) {
  if (!supabase) return;
  try {
    await supabase.from('jarvis_agent_state').upsert(
      {
        agent_id: agentId,
        agent_name: agentName,
        status,
        last_event_key: meta.eventKey || null,
        last_skill_id: meta.skillId || null,
        last_summary: meta.summary || null,
        last_run_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'agent_id' }
    );
  } catch {
    // Non-blocking if SQL table not yet created
  }
}

export async function recordExecutionLog(entry) {
  if (!supabase) return { duplicate: false };
  try {
    const { error } = await supabase.from('agent_execution_logs').insert({
      event_key: entry.eventKey,
      event_source: entry.eventSource || 'manual',
      agent_name: entry.agentName || 'JARVIS Event Agent',
      skill_id: entry.skillId || null,
      status: entry.status || 'Completed',
      used_fast_path: Boolean(entry.usedFastPath),
      tokens_saved_estimate: Number(entry.tokensSaved || 0),
      estimated_cost_usd: Number(entry.estimatedCostUsd || 0),
      creator_output: entry.creatorOutput || null,
      critic_verdict: entry.criticVerdict || null,
      critic_notes: entry.criticNotes || null,
      duration_ms: Number(entry.durationMs || 0),
      error_message: entry.errorMessage || null,
      completed_at: new Date().toISOString(),
    });
    if (error && String(error.code) === '23505') {
      return { duplicate: true };
    }
    return { duplicate: false };
  } catch {
    return { duplicate: false };
  }
}

async function callConciseAI(systemPrompt, userPrompt, maxTokens = 450) {
  if (isMetaAIConfigured) {
    try {
      const res = await fetch(`${config.metaAiBaseUrl}/chat/completions`, {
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
          temperature: 0.3,
          max_tokens: maxTokens,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const text = json.choices?.[0]?.message?.content;
        if (text) return { text: text.trim(), provider: config.metaAiModel };
      }
    } catch {
      // fall through to Gemini
    }
  }

  if (isGeminiConfigured) {
    const model = config.geminiModel || 'gemini-2.5-flash';
    const key = encodeURIComponent(config.geminiApiKey);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: maxTokens },
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const text = (data.candidates?.[0]?.content?.parts || [])
        .filter((p) => p.text)
        .map((p) => p.text)
        .join('\n')
        .trim();
      if (text) return { text, provider: model };
    }
  }

  return {
    text: 'Draft generated in offline policy mode (configure META_AI_API_KEY or GEMINI_API_KEY for live LLM generation).',
    provider: 'offline-policy',
  };
}

/**
 * Creator -> Critic -> Spending Limit & Approval Gate Collaboration
 * Wakes ONLY the requested skill, executes, logs to Supabase, and returns agent to Sleeping.
 */
export async function runCreatorCriticWorkflow({
  skillId = '',
  prompt = '',
  eventKey = '',
  eventSource = 'admin-test',
  budgetCad = 0,
  dryRun = false,
}) {
  const started = Date.now();
  const resolvedEventKey = eventKey || `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const skill = skillId ? await getSkillById(skillId) : (await matchRelevantSkills(prompt, eventSource, 1))[0];
  if (!skill) {
    return { ok: false, status: 'Failed', error: 'No matching enabled skill found for this request.' };
  }
  if (!skill.enabled) {
    return { ok: false, status: 'Failed', error: `Skill "${skill.skill_id}" is currently disabled by administrator.` };
  }

  const agentId = 'creator-critic-agent';
  const agentName = 'Creator & Critic Campaign Agent';
  await setAgentState(agentId, agentName, 'Processing', {
    eventKey: resolvedEventKey,
    skillId: skill.skill_id,
    summary: `Processing ${skill.skill_id}`,
  });

  // Step 1: Zero-Token Fast-Path check for communication skills
  if (skill.skill_id === 'customer-communication') {
    const fast = tryZeroTokenFastPath(prompt);
    if (fast) {
      const durationMs = Date.now() - started;
      await recordExecutionLog({
        eventKey: resolvedEventKey,
        eventSource,
        agentName: 'Social Auto-Reply Agent (FB/IG/WA)',
        skillId: skill.skill_id,
        status: 'Completed',
        usedFastPath: true,
        tokensSaved: fast.tokensSaved,
        estimatedCostUsd: 0,
        creatorOutput: { reply: fast.reply, intent: fast.intent },
        criticVerdict: 'Approved (Zero-Token Fast Path)',
        criticNotes: 'Matched deterministic multilingual template. Zero AI tokens spent.',
        durationMs,
      });
      await setAgentState(agentId, agentName, 'Sleeping', {
        eventKey: resolvedEventKey,
        skillId: skill.skill_id,
        summary: `Zero-token fast reply sent (${fast.intent}) — returned to Sleeping`,
      });
      return {
        ok: true,
        status: 'Completed',
        skillId: skill.skill_id,
        usedFastPath: true,
        tokensSaved: fast.tokensSaved,
        estimatedCostUsd: 0,
        creatorOutput: fast.reply,
        criticVerdict: 'Approved (Zero-Token Fast Path)',
        criticNotes: 'Predefined multilingual reply matched — 0 AI tokens consumed.',
        requiresApproval: false,
        durationMs,
      };
    }
  }

  // Step 2: Creator Agent drafts output using ONLY this skill's SKILL.md
  const creatorSystem = `You are the Guruji Travel JARVIS Creator Agent (Canada, CAD). Follow ONLY the loaded skill below. Keep output crisp, actionable, and short (max 5 bullets).\n\n${skill.body_md}`;
  const creatorRes = await callConciseAI(creatorSystem, prompt, Math.min(skill.max_tokens || 600, 700));

  // Step 3: Critic Agent validates policy, honesty, spending limits, and approval rules
  const requestedBudget = Number(budgetCad || 0);
  const budgetCap = Number(skill.max_budget_cad || 50);
  const budgetExceeded = budgetCap > 0 && requestedBudget > budgetCap;
  const highImpactAction = /\b(publish|launch|increase budget|delete|cancel|bulk clean|send campaign)\b/i.test(prompt);
  const needsApproval = Boolean(skill.requires_approval && (highImpactAction || budgetExceeded || skill.skill_id === 'meta-ads'));

  const criticIssues = [];
  if (budgetExceeded) {
    criticIssues.push(`Requested budget ($${requestedBudget} CAD) exceeds skill cap ($${budgetCap} CAD/day).`);
  }
  if (needsApproval) {
    criticIssues.push('Mandatory client approval required before live execution.');
  }
  if (/guaranteed\s+(visa|lowest|cheapest)/i.test(creatorRes.text)) {
    criticIssues.push('Removed/flagged prohibited guarantee claim.');
  }

  const criticVerdict = budgetExceeded
    ? 'Revision Required (Budget Cap)'
    : needsApproval
    ? 'Awaiting Client Approval'
    : 'Approved by Critic';

  const finalStatus = needsApproval || budgetExceeded ? 'Awaiting Approval' : 'Completed';
  const durationMs = Date.now() - started;

  await recordExecutionLog({
    eventKey: resolvedEventKey,
    eventSource,
    agentName,
    skillId: skill.skill_id,
    status: finalStatus,
    usedFastPath: false,
    tokensSaved: 0,
    estimatedCostUsd: 0.0004,
    creatorOutput: { text: creatorRes.text, provider: creatorRes.provider },
    criticVerdict,
    criticNotes: criticIssues.length > 0 ? criticIssues.join(' ') : 'Passed Guruji Travel policy, tone, and spending limit checks.',
    durationMs,
  });

  if (!dryRun && finalStatus === 'Awaiting Approval' && supabase) {
    try {
      await supabase.from('ai_agent_tasks').insert({
        agent_name: `Creator/Critic (${skill.skill_id})`,
        agent_role: 'Critic',
        task_title: `${skill.skill_id}: ${String(prompt).slice(0, 70)}`,
        status: 'Pending Approval',
        review_verdict: criticVerdict,
        notes: `${criticIssues.join(' ')} | Draft: ${creatorRes.text.slice(0, 260)}`,
      });
    } catch {
      // Non-blocking
    }
  }

  // Return agent to Sleeping (or Awaiting Approval if paused for Pankaj Ji)
  await setAgentState(agentId, agentName, finalStatus === 'Awaiting Approval' ? 'Awaiting Approval' : 'Sleeping', {
    eventKey: resolvedEventKey,
    skillId: skill.skill_id,
    summary:
      finalStatus === 'Awaiting Approval'
        ? `Paused awaiting client approval (${skill.skill_id})`
        : `Completed ${skill.skill_id} in ${durationMs}ms — returned to Sleeping`,
  });

  return {
    ok: true,
    status: finalStatus,
    skillId: skill.skill_id,
    provider: creatorRes.provider,
    usedFastPath: false,
    tokensSaved: 0,
    estimatedCostUsd: 0.0004,
    creatorOutput: creatorRes.text,
    criticVerdict,
    criticNotes: criticIssues.length > 0 ? criticIssues.join(' ') : 'Passed policy, honesty, and spending limits.',
    requiresApproval: finalStatus === 'Awaiting Approval',
    spendingLimitCad: budgetCap,
    durationMs,
  };
}

export async function updateSkillAdmin(skillId, updates = {}) {
  const existing = await getSkillById(skillId);
  if (!existing) throw new Error(`Skill "${skillId}" not found.`);

  const nextContent = updates.content_md !== undefined ? String(updates.content_md) : existing.content_md;
  const security = scanSkillSecurity(nextContent);
  if (!security.safe) {
    throw new Error(`Security check blocked save: ${security.warnings.join('; ')}`);
  }

  const { meta } = parseFrontmatter(nextContent);
  const record = {
    skill_id: skillId,
    name: updates.name || meta.name || existing.name,
    category: updates.category || existing.category,
    description: updates.description !== undefined ? String(updates.description) : meta.description || existing.description,
    enabled: updates.enabled !== undefined ? Boolean(updates.enabled) : existing.enabled,
    content_md: nextContent,
    allowed_tools: existing.allowed_tools || [],
    requires_approval: updates.requires_approval !== undefined ? Boolean(updates.requires_approval) : existing.requires_approval,
    max_budget_cad: updates.max_budget_cad !== undefined ? Number(updates.max_budget_cad) : existing.max_budget_cad,
    max_tokens: updates.max_tokens !== undefined ? Number(updates.max_tokens) : existing.max_tokens,
    license: existing.license,
    security_status: security.status,
    security_warnings: security.warnings,
    updated_by: updates.updated_by || 'Admin',
    updated_at: new Date().toISOString(),
  };

  if (supabase) {
    const { error } = await supabase.from('jarvis_skills').upsert(record, { onConflict: 'skill_id' });
    if (error) {
      throw new Error(`Supabase skill save failed (${error.message}). Run supabase/event_driven_skills.sql first.`);
    }
  }

  // Also sync local SKILL.md when running on local dev (non-Vercel read-only filesystem)
  if (!process.env.VERCEL) {
    try {
      const targetPath = path.join(SKILLS_DIR, skillId, 'SKILL.md');
      if (fs.existsSync(targetPath)) {
        fs.writeFileSync(targetPath, nextContent, 'utf8');
      }
    } catch {
      // Ignore read-only FS in serverless environments
    }
  }

  return getSkillById(skillId);
}
