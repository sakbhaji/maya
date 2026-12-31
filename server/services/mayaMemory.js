import crypto from 'crypto';
import { config, isGeminiConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';

const VALID_CATEGORIES = new Set([
  'semantic',
  'episodic',
  'procedural',
  'goal',
  'decision',
  'operational',
  'failure',
]);

export const LIVING_MEMORY_SESSION_TITLE = '__MAYA_LIVING_MEMORY__';

// Fast in-memory cache so chat prompts & lessons stay <5ms on warm paths
const localMemoryStore = new Map();
let lastPromptCache = { ts: 0, text: '' };
const PROMPT_CACHE_TTL_MS = 60 * 1000;

let mayaMemoryTableWritable = null; // null = unknown, true = direct maya_memory, false = fallback to chat_messages
let fallbackSessionIdCache = null;

function makeId(prefix = 'mem') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function invalidatePromptCache() {
  lastPromptCache = { ts: 0, text: '' };
}

function containsSecretPattern(text = '') {
  return /(?:ghp_[A-Za-z0-9]{20,}|AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{20,}|EAA[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._-]{20,})/i.test(
    String(text || '')
  );
}

async function getFallbackMemorySessionId() {
  if (!supabase) return null;
  if (fallbackSessionIdCache) return fallbackSessionIdCache;
  try {
    const { data: existing } = await supabase
      .from('chat_sessions')
      .select('id')
      .eq('title', LIVING_MEMORY_SESSION_TITLE)
      .limit(1);
    if (existing && existing[0]?.id) {
      fallbackSessionIdCache = existing[0].id;
      return fallbackSessionIdCache;
    }
    const { data: created } = await supabase
      .from('chat_sessions')
      .insert({ title: LIVING_MEMORY_SESSION_TITLE })
      .select('id')
      .single();
    if (created?.id) {
      fallbackSessionIdCache = created.id;
      return fallbackSessionIdCache;
    }
  } catch {
    // ignore
  }
  return null;
}

async function loadFromFallbackStore() {
  const sessionId = await getFallbackMemorySessionId();
  if (!sessionId || !supabase) return [];
  try {
    const { data, error } = await supabase
      .from('chat_messages')
      .select('id, content, actions_json, created_at')
      .eq('session_id', sessionId)
      .order('created_at', { ascending: false })
      .limit(150);
    if (error || !Array.isArray(data)) return [];
    const records = [];
    for (const row of data) {
      const meta = Array.isArray(row.actions_json) ? row.actions_json[0] : row.actions_json;
      if (meta && typeof meta === 'object' && meta.mem_id && !meta.deleted) {
        records.push({
          id: meta.mem_id,
          _row_id: row.id,
          category: meta.category || 'semantic',
          scope: meta.scope || 'business',
          text: String(row.content || meta.text || '').trim(),
          source: meta.source || 'maya',
          importance: Number(meta.importance) || 60,
          verified: Boolean(meta.verified),
          expires_at: meta.expires_at || null,
          created_at: meta.created_at || row.created_at,
          updated_at: meta.updated_at || row.created_at,
        });
      }
    }
    // Keep latest record per mem_id
    const byId = new Map();
    for (const r of records) {
      if (!byId.has(r.id)) byId.set(r.id, r);
    }
    return Array.from(byId.values());
  } catch {
    return [];
  }
}

async function saveToFallbackStore(record) {
  const sessionId = await getFallbackMemorySessionId();
  if (!sessionId || !supabase) return false;
  try {
    const { error } = await supabase.from('chat_messages').insert({
      session_id: sessionId,
      role: 'assistant',
      content: record.text,
      actions_json: [
        {
          mem_id: record.id,
          category: record.category,
          scope: record.scope,
          source: record.source,
          importance: record.importance,
          verified: record.verified,
          expires_at: record.expires_at || null,
          created_at: record.created_at,
          updated_at: record.updated_at,
          deleted: Boolean(record.deleted),
        },
      ],
    });
    return !error;
  } catch {
    return false;
  }
}

export async function writeMemory({
  category = 'semantic',
  scope = 'business',
  text = '',
  source = 'maya',
  importance = 60,
  verified = false,
  expiresAt = null,
} = {}) {
  const cleanCat = VALID_CATEGORIES.has(category) ? category : 'semantic';
  const cleanText = String(text || '').trim().slice(0, 1500);
  if (!cleanText || containsSecretPattern(cleanText)) return null;

  const norm = cleanText.toLowerCase();
  for (const item of localMemoryStore.values()) {
    if (item.scope === scope && item.category === cleanCat && item.text.toLowerCase() === norm) {
      return item;
    }
  }

  const nowIso = new Date().toISOString();
  const record = {
    id: makeId(scope === 'chat_lesson' ? 'lesson' : scope === 'owner_rule' ? 'rule' : 'mem'),
    category: cleanCat,
    scope: String(scope || 'business'),
    text: cleanText,
    source: String(source || 'maya'),
    importance: Math.max(1, Math.min(100, Number(importance) || 60)),
    verified: Boolean(verified),
    expires_at: expiresAt,
    created_at: nowIso,
    updated_at: nowIso,
  };

  localMemoryStore.set(record.id, record);
  invalidatePromptCache();

  if (supabase) {
    if (mayaMemoryTableWritable !== false) {
      try {
        const { data: dup, error: selErr } = await supabase
          .from('maya_memory')
          .select('id')
          .eq('scope', record.scope)
          .eq('category', record.category)
          .ilike('text', record.text)
          .limit(1);
        if (selErr) {
          if (/permission denied|does not exist/i.test(selErr.message)) {
            mayaMemoryTableWritable = false;
          }
        } else {
          mayaMemoryTableWritable = true;
          if (dup && dup.length > 0) {
            return { ...record, id: dup[0].id, deduplicated: true };
          }
          const { error: insErr } = await supabase.from('maya_memory').insert(record);
          if (!insErr) return record;
          if (/permission denied|does not exist/i.test(insErr.message)) {
            mayaMemoryTableWritable = false;
          }
        }
      } catch {
        mayaMemoryTableWritable = false;
      }
    }

    if (mayaMemoryTableWritable === false) {
      // Deduplicate against fallback store before inserting
      const existing = await loadFromFallbackStore();
      const dup = existing.find(
        (m) => m.scope === record.scope && m.category === record.category && m.text.toLowerCase() === norm
      );
      if (dup) return { ...dup, deduplicated: true };
      await saveToFallbackStore(record);
    }
  }

  return record;
}

export async function updateMemory(
  id,
  { text, category, scope, importance, verified, source = 'maya:auto_update' } = {}
) {
  const targetId = String(id || '').trim();
  if (!targetId) return null;
  if (text && containsSecretPattern(text)) return null;

  const existingList = await listMemories({ limit: 100 });
  const current = existingList.find((m) => m.id === targetId) || localMemoryStore.get(targetId);
  if (!current) return null;

  const updated = {
    ...current,
    text: text ? String(text).trim().slice(0, 1500) : current.text,
    category: category && VALID_CATEGORIES.has(category) ? category : current.category,
    scope: scope ? String(scope) : current.scope,
    importance: importance !== undefined ? Math.max(1, Math.min(100, Number(importance) || 60)) : current.importance,
    verified: verified !== undefined ? Boolean(verified) : current.verified,
    source: source || current.source,
    updated_at: new Date().toISOString(),
  };

  localMemoryStore.set(targetId, updated);
  invalidatePromptCache();

  if (supabase) {
    if (mayaMemoryTableWritable !== false) {
      try {
        const { error } = await supabase
          .from('maya_memory')
          .update({
            text: updated.text,
            category: updated.category,
            scope: updated.scope,
            importance: updated.importance,
            verified: updated.verified,
            source: updated.source,
            updated_at: updated.updated_at,
          })
          .eq('id', targetId);
        if (!error) return updated;
        if (/permission denied|does not exist/i.test(error.message)) {
          mayaMemoryTableWritable = false;
        }
      } catch {
        mayaMemoryTableWritable = false;
      }
    }
    if (mayaMemoryTableWritable === false) {
      if (current._row_id) {
        await supabase
          .from('chat_messages')
          .update({
            content: updated.text,
            actions_json: [
              {
                mem_id: updated.id,
                category: updated.category,
                scope: updated.scope,
                source: updated.source,
                importance: updated.importance,
                verified: updated.verified,
                expires_at: updated.expires_at || null,
                created_at: updated.created_at,
                updated_at: updated.updated_at,
                deleted: false,
              },
            ],
          })
          .eq('id', current._row_id);
      } else {
        await saveToFallbackStore(updated);
      }
    }
  }

  return updated;
}

export async function deleteMemory(id) {
  const targetId = String(id || '').trim();
  if (!targetId) return { deleted: false };

  localMemoryStore.delete(targetId);
  invalidatePromptCache();

  if (supabase) {
    if (mayaMemoryTableWritable !== false) {
      try {
        const { error } = await supabase.from('maya_memory').delete().eq('id', targetId);
        if (!error) return { deleted: true, id: targetId };
        if (/permission denied|does not exist/i.test(error.message)) {
          mayaMemoryTableWritable = false;
        }
      } catch {
        mayaMemoryTableWritable = false;
      }
    }
    if (mayaMemoryTableWritable === false) {
      const existing = await loadFromFallbackStore();
      const match = existing.find((m) => m.id === targetId);
      if (match?._row_id) {
        await supabase.from('chat_messages').delete().eq('id', match._row_id);
      }
      return { deleted: Boolean(match), id: targetId };
    }
  }

  return { deleted: true, id: targetId };
}

export async function listMemories({ scope = null, category = null, limit = 25 } = {}) {
  const cap = Math.max(1, Math.min(100, Number(limit) || 25));
  if (supabase) {
    if (mayaMemoryTableWritable !== false) {
      try {
        let q = supabase
          .from('maya_memory')
          .select('*')
          .neq('scope', 'system')
          .order('verified', { ascending: false })
          .order('importance', { ascending: false })
          .order('updated_at', { ascending: false })
          .limit(cap);
        if (scope) q = q.eq('scope', scope);
        if (category) q = q.eq('category', category);
        const { data, error } = await q;
        if (!error && Array.isArray(data)) {
          mayaMemoryTableWritable = true;
          return data.filter((m) => !m.expires_at || Date.parse(m.expires_at) > Date.now());
        }
        if (error && /permission denied|does not exist/i.test(error.message)) {
          mayaMemoryTableWritable = false;
        }
      } catch {
        mayaMemoryTableWritable = false;
      }
    }

    if (mayaMemoryTableWritable === false) {
      const rows = await loadFromFallbackStore();
      return rows
        .filter((m) => m.scope !== 'system')
        .filter((m) => (!scope || m.scope === scope) && (!category || m.category === category))
        .filter((m) => !m.expires_at || Date.parse(m.expires_at) > Date.now())
        .sort(
          (a, b) =>
            Number(b.verified) - Number(a.verified) ||
            b.importance - a.importance ||
            Date.parse(b.updated_at || 0) - Date.parse(a.updated_at || 0)
        )
        .slice(0, cap);
    }
  }

  return Array.from(localMemoryStore.values())
    .filter((m) => m.scope !== 'system')
    .filter((m) => (!scope || m.scope === scope) && (!category || m.category === category))
    .filter((m) => !m.expires_at || Date.parse(m.expires_at) > Date.now())
    .sort((a, b) => Number(b.verified) - Number(a.verified) || b.importance - a.importance)
    .slice(0, cap);
}

/**
 * Dynamic Living Memory prompt block injected into MAYA's system prompt.
 * Combines Verified Owner Rules, Auto-Updated Business/Client Memory, and Self-Learned Chat Lessons.
 */
export async function getActiveChatLessonsBlock(limit = 8) {
  const now = Date.now();
  if (lastPromptCache.ts && now - lastPromptCache.ts < PROMPT_CACHE_TTL_MS) {
    return lastPromptCache.text;
  }

  try {
    const [ownerRules, businessMems, chatLessons] = await Promise.all([
      listMemories({ scope: 'owner_rule', limit: 8 }),
      listMemories({ scope: 'business', limit: 12 }),
      listMemories({ scope: 'chat_lesson', limit }),
    ]);

    const lines = [];
    if (ownerRules.length > 0) {
      lines.push('VERIFIED OWNER RULES (HIGHEST PRIORITY — ALWAYS OBEY):');
      for (const r of ownerRules) {
        lines.push(`- ${r.text}`);
      }
    }
    if (businessMems.length > 0) {
      lines.push('MAYA LIVING BUSINESS & CLIENT MEMORY (AUTO-UPDATED ACROSS CONVERSATIONS):');
      for (const m of businessMems) {
        lines.push(`- ${m.text}`);
      }
    }
    if (chatLessons.length > 0) {
      lines.push('SELF-LEARNED CHAT STYLE IMPROVEMENTS (AVOID PAST MISTAKES):');
      for (const l of chatLessons) {
        lines.push(`- ${l.text}`);
      }
    }

    const block = lines.length > 0 ? `\n\n${lines.join('\n')}` : '';
    lastPromptCache = { ts: now, text: block };
    return block;
  } catch {
    return '';
  }
}

/**
 * Autonomous Self-Updating Living Memory Extractor:
 * Runs silently in the background after owner conversations (zero latency added to replies).
 * Uses fast Gemini Flash-Lite to extract enduring rules, preferences, decisions, or client facts,
 * automatically updating outdated memories or removing contradicted ones.
 */
export async function autoExtractAndUpdateMemory({
  userMessage = '',
  mayaReply = '',
  source = 'owner_chat',
} = {}) {
  const msg = String(userMessage || '').trim();
  if (!isGeminiConfigured || msg.length < 12) return { operations: [] };
  if (/^(hi|hello|hey|ok|okay|thanks|thank you|good morning|good night|gdnght|haji|ji|haan|done)\W*$/i.test(msg)) {
    return { operations: [] };
  }

  try {
    const existing = await listMemories({ limit: 30 });
    const existingSummary = existing
      .filter((m) => ['owner_rule', 'business', 'decision'].includes(m.scope))
      .slice(0, 25)
      .map((m) => `[id:${m.id} | scope:${m.scope}] ${m.text}`)
      .join('\n');

    const prompt = `You are MAYA's Living Memory Manager for Guruji Travel (Canada).
Analyze the latest conversation turn and decide if ANY enduring, reusable business fact, owner rule, workflow preference, client VIP preference, or decision should be added, updated, or forgotten in MAYA's permanent memory.

EXISTING MEMORIES:
${existingSummary || '(none yet)'}

LATEST OWNER MESSAGE:
${msg.slice(0, 1200)}

MAYA REPLY:
${String(mayaReply || '').slice(0, 800)}

STRICT RULES:
1. Extract ONLY enduring, verified facts/rules/preferences explicitly stated by the owner (e.g., office hours, preferred airlines, alert preferences, tone rules, VIP client notes, pricing/process rules, follow-up preferences).
2. NEVER store one-off greetings, temporary questions, unverified flight prices, fake PNRs, API keys, tokens, or passwords.
3. If the owner updates or contradicts an existing memory, use action "update" with its exact "replaces_id" so memory stays clean and self-healing.
4. If the owner explicitly asks to forget/cancel an existing memory, use action "forget" with its exact "replaces_id".
5. If there is nothing enduring to remember, return {"operations":[]}.

Return STRICT JSON ONLY:
{"operations":[{"action":"add|update|forget","scope":"owner_rule|business","category":"procedural|semantic|decision|operational","text":"concise 1-sentence fact or rule","importance":75,"replaces_id":"optional_existing_id"}]}`;

    const model = config.geminiModel || 'gemini-3.5-flash-lite';
    const key = encodeURIComponent(config.geminiApiKey);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    let rawText = '';
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 350, responseMimeType: 'application/json' },
        }),
        signal: controller.signal,
      });
      if (!res.ok) return { operations: [] };
      const data = await res.json();
      rawText = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
    } finally {
      clearTimeout(timer);
    }

    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { operations: [] };
    const parsed = JSON.parse(jsonMatch[0]);
    const ops = Array.isArray(parsed?.operations) ? parsed.operations.slice(0, 3) : [];
    const applied = [];

    for (const op of ops) {
      const action = String(op?.action || '').toLowerCase();
      const text = String(op?.text || '').trim();
      const scope = op?.scope === 'owner_rule' ? 'owner_rule' : 'business';
      const category = VALID_CATEGORIES.has(op?.category) ? op.category : 'semantic';
      const importance = Math.max(40, Math.min(95, Number(op?.importance) || 75));

      if (action === 'forget' && op?.replaces_id) {
        const res = await deleteMemory(op.replaces_id);
        applied.push({ action: 'forget', id: op.replaces_id, ok: res.deleted });
      } else if (action === 'update' && op?.replaces_id && text) {
        const res = await updateMemory(op.replaces_id, {
          text,
          scope,
          category,
          importance,
          verified: scope === 'owner_rule',
          source: `auto_memory:${source}`,
        });
        if (res) applied.push({ action: 'update', id: res.id, text: res.text });
      } else if (action === 'add' && text) {
        const res = await writeMemory({
          text,
          scope,
          category,
          importance,
          verified: scope === 'owner_rule',
          source: `auto_memory:${source}`,
        });
        if (res) applied.push({ action: 'add', id: res.id, text: res.text });
      }
    }

    return { operations: applied };
  } catch {
    return { operations: [] };
  }
}

/**
 * Self-Critique & Chat Style Monitor:
 * Runs after MAYA generates a customer reply. Detects mistakes deterministically (0 AI tokens)
 * and stores concrete behavioral lessons in `maya_memory` so future replies automatically adapt.
 */
export async function selfCritiqueAndLearn({
  customerText = '',
  mayaReply = '',
  history = [],
  channel = 'dm',
} = {}) {
  const cust = String(customerText || '').trim();
  const reply = String(mayaReply || '').trim();
  if (!cust || !reply) return { issues: [] };

  const issues = [];
  const custLower = cust.toLowerCase();
  const replyLower = reply.toLowerCase();

  // 1. Customer asked to send details in DM / declined phone, yet MAYA asked for phone/number again
  const declinedPhone =
    /\b(send\s+here|reply\s+here|share\s+here|yahin\s+bhej|yahi\s+bhej|no\s+number|don'?t\s+have\s+whatsapp|not\s+sharing|dm\s+only|here\s+only)\b/i.test(
      custLower
    );
  const askedPhone =
    /\b(phone\s*number|whatsapp\s*number|contact\s*number|alternate\s*contact|mobile\s*number|number\s+share|number\s+drop|calling\s*number)\b/i.test(
      replyLower
    );
  if (declinedPhone && askedPhone) {
    issues.push({
      code: 'repeat_phone_ask',
      lesson:
        'When a customer asks to receive details directly in DM or declines sharing a phone number, NEVER ask for an alternate/WhatsApp number again — politely confirm our team will reply right here in DM.',
    });
  }

  // 2. Repeated cold "Welcome to Guruji Travel" mid-conversation
  if (Array.isArray(history) && history.length >= 2 && /\bwelcome\s+to\s+guruji/i.test(replyLower)) {
    issues.push({
      code: 'mid_chat_welcome_repeat',
      lesson:
        'Never repeat "Welcome to Guruji Travel" or reset the conversation mid-chat when history already exists; directly answer the latest message.',
    });
  }

  // 3. Mentioned owner's personal name in a customer-facing chat
  if (/\bpankaj\b/i.test(replyLower)) {
    issues.push({
      code: 'named_owner_publicly',
      lesson:
        'Never mention Pankaj Ji by name in customer-facing chats; always refer to "our team" or "humari team".',
    });
  }

  // 4. Invented exact ticket price figure
  if (/(?:\$|cad|inr|rs\.?|₹)\s*\d{3,}/i.test(reply)) {
    issues.push({
      code: 'invented_fare_price',
      lesson:
        'Never quote unverified exact dollar/rupee ticket prices in customer replies unless explicitly provided by the owner; say our team will check live fares.',
    });
  }

  // 5. Offered cab/taxi booking instead of declining politely
  if (/\b(cab|taxi)\b/i.test(custLower) && !/\b(do\s+not|don'?t|nahi|nhi|not\s+offer|unavailable)\b/i.test(replyLower)) {
    issues.push({
      code: 'cab_booking_policy',
      lesson:
        'If a customer asks for cab or taxi booking, clearly and politely state that we do not offer cab booking, and pivot to flights, visas, hotels, or packages.',
    });
  }

  // 6. Reply too long for mobile DM
  if (reply.length > 520) {
    issues.push({
      code: 'reply_too_long',
      lesson:
        'Keep mobile DM/WhatsApp replies crisp (1–3 short sentences, under 350 characters) instead of long paragraphs.',
    });
  }

  for (const issue of issues) {
    await writeMemory({
      category: 'failure',
      scope: 'chat_lesson',
      text: issue.lesson,
      source: `self_critique:${channel}:${issue.code}`,
      importance: 85,
      verified: false,
    });
  }

  return { issues };
}
