import crypto from 'crypto';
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

// Fast in-memory cache so chat prompts & lessons stay <5ms even on cold paths or before SQL migration
const localMemoryStore = new Map();
let lastPromptCache = { ts: 0, text: '' };
const PROMPT_CACHE_TTL_MS = 60 * 1000;

function makeId(prefix = 'mem') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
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
  if (!cleanText) return null;

  // Deduplicate exact text within same scope/category in local cache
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
  lastPromptCache = { ts: 0, text: '' };

  if (supabase) {
    try {
      const { data: dup } = await supabase
        .from('maya_memory')
        .select('id')
        .eq('scope', record.scope)
        .eq('category', record.category)
        .ilike('text', record.text)
        .limit(1);
      if (dup && dup.length > 0) {
        return { ...record, id: dup[0].id, deduplicated: true };
      }
      await supabase.from('maya_memory').insert(record);
    } catch {
      // Non-blocking if maya_memory table hasn't been created yet
    }
  }

  return record;
}

export async function listMemories({ scope = null, category = null, limit = 25 } = {}) {
  const cap = Math.max(1, Math.min(100, Number(limit) || 25));
  if (supabase) {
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
        return data.filter((m) => !m.expires_at || Date.parse(m.expires_at) > Date.now());
      }
    } catch {
      // fallback to local memory store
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
 * Dynamic prompt block injected into MAYA's DM/WhatsApp system prompt.
 * Verified owner rules ALWAYS take priority over self-learned chat lessons.
 */
export async function getActiveChatLessonsBlock(limit = 8) {
  const now = Date.now();
  if (lastPromptCache.ts && now - lastPromptCache.ts < PROMPT_CACHE_TTL_MS) {
    return lastPromptCache.text;
  }

  try {
    const [ownerRules, chatLessons] = await Promise.all([
      listMemories({ scope: 'owner_rule', limit: 6 }),
      listMemories({ scope: 'chat_lesson', limit }),
    ]);

    const lines = [];
    if (ownerRules.length > 0) {
      lines.push('VERIFIED OWNER RULES (HIGHEST PRIORITY — ALWAYS OBEY):');
      for (const r of ownerRules) {
        lines.push(`- ${r.text}`);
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
