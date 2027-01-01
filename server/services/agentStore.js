import crypto from 'crypto';
import { supabase } from '../supabaseClient.js';

export const DEFAULT_CLIENT_ID = 'guruji_travel';
export const AGENT_STORE_SESSION_TITLE = '__JARVIS_AGENT_STORE__';

let cachedStoreSessionId = null;
const memoryFallback = {
  clients: new Map(),
  credentials: new Map(),
  memory: new Map(),
  approvals: new Map(),
  jobs: new Map(),
  drafts: new Map(),
  audit: [],
  assets: new Map(),
};

const DEFAULT_GURUJI_CLIENT = {
  client_id: DEFAULT_CLIENT_ID,
  business_name: 'Guruji Travel',
  industry: 'International Travel Agency (Canada–India Specialist)',
  timezone: 'America/Edmonton',
  currency: 'CAD',
  brand_guidelines: {
    palette: { primary: '#0B1D3A', accent: '#C8A24A', canvas: '#FAF7F2' },
    typography: 'Condé Nast editorial serif headlines + clean light sans-serif',
    styleRule:
      'Authentic 35mm luxury editorial travel photography; strictly no generic AI clipart or cartoon fireworks.',
    footer: '+1 780-263-2221 | @gurujiinternationaltravel',
    instagram: '@gurujiinternationaltravel',
    approvalRule: 'Always require owner approval for poster, caption, and hashtags before publishing.',
  },
  services: [
    'Canada–India Flights (YYZ / YVR / YEG / YYC to DEL / ATQ / BOM / AMD)',
    'Canada Visitor & Super Visa Assistance',
    'International Holiday Packages',
    'Hotel Bookings & Travel Insurance',
  ],
  products: [
    'Round-trip & One-way Consolidator Airfares',
    'Family & Student Travel Desk',
    'Custom Dubai, Europe & Asia Holiday Packages',
  ],
  verified_offers: [
    {
      title: 'Canada–India Agency Desk Fares',
      verified: true,
      note: 'Quotes confirmed by Pankaj Ji desk; never fabricate unverified fares.',
    },
  ],
  owner_contacts: {
    officeWhatsApp: '+1 780-263-2221',
    primaryOwner: 'Pankaj Ji',
    coOwner: 'Avadh Ji',
    email: 'info@gurujitravel.ca',
    address: 'Unit 103, 9271 34 Avenue NW, Edmonton, Alberta, Canada',
  },
  status: 'active',
};

const DEFAULT_DAILY_POSTER_JOB = {
  id: 'job_daily_7am_poster_guruji',
  client_id: DEFAULT_CLIENT_ID,
  job_key: 'daily_7am_branded_poster',
  name: 'Daily 7:00 AM Canada Branded Poster & Caption',
  job_type: 'daily_branded_poster',
  timezone: 'America/Edmonton',
  schedule_cron: '0 7 * * *',
  schedule_hour: 7,
  schedule_minute: 0,
  recurring: true,
  status: 'active',
  payload: {
    aspectRatio: '4:5',
    stylePreset: 'luxury-editorial',
    notifyOwnerWhatsApp: true,
    requireApproval: true,
  },
  webhook_url: null,
  idempotency_key: null,
  last_run_at: null,
  last_run_date_local: null,
  next_run_at: null,
  retry_count: 0,
  max_retries: 3,
  last_error: null,
  last_result: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

memoryFallback.clients.set(DEFAULT_CLIENT_ID, DEFAULT_GURUJI_CLIENT);
memoryFallback.jobs.set(DEFAULT_DAILY_POSTER_JOB.id, DEFAULT_DAILY_POSTER_JOB);

// Redact any accidental secrets before logging or returning
const SECRET_KEY_RE = /(password|secret|token|api[_-]?key|service[_-]?role|authorization|cookie|private[_-]?key)/i;
export function redactSensitiveObject(obj, depth = 0) {
  if (depth > 4 || obj === null || obj === undefined) return obj;
  if (typeof obj === 'string') {
    return obj.length > 600 ? `${obj.slice(0, 600)}…` : obj;
  }
  if (Array.isArray(obj)) {
    return obj.slice(0, 20).map((item) => redactSensitiveObject(item, depth + 1));
  }
  if (typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (SECRET_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveObject(v, depth + 1);
      }
    }
    return out;
  }
  return obj;
}

async function getFallbackSessionId() {
  if (!supabase) return null;
  if (cachedStoreSessionId) return cachedStoreSessionId;
  try {
    const { data: existing } = await supabase
      .from('chat_sessions')
      .select('id')
      .eq('title', AGENT_STORE_SESSION_TITLE)
      .limit(1);
    if (existing?.[0]?.id) {
      cachedStoreSessionId = existing[0].id;
      return cachedStoreSessionId;
    }
    const { data: created } = await supabase
      .from('chat_sessions')
      .insert({ title: AGENT_STORE_SESSION_TITLE })
      .select('id')
      .single();
    if (created?.id) {
      cachedStoreSessionId = created.id;
      return cachedStoreSessionId;
    }
  } catch {
    // ignore
  }
  return null;
}

async function persistFallbackRecord(kind, id, clientId, data, deleted = false) {
  const sessionId = await getFallbackSessionId();
  if (!supabase || !sessionId) return;
  try {
    await supabase.from('chat_messages').insert({
      session_id: sessionId,
      role: 'assistant',
      content: JSON.stringify({ __jarvis_kind: kind, id, client_id: clientId, deleted, data, ts: new Date().toISOString() }),
      actions_json: [{ kind, id, client_id: clientId, deleted }],
    });
  } catch {
    // non-blocking
  }
}

async function hydrateFallbackKind(kind, clientId = null) {
  const sessionId = await getFallbackSessionId();
  if (!supabase || !sessionId) return null;
  try {
    const { data } = await supabase
      .from('chat_messages')
      .select('content')
      .eq('session_id', sessionId)
      .ilike('content', `%"__jarvis_kind":"${kind}"%`)
      .order('created_at', { ascending: false })
      .limit(500);
    const map = new Map();
    for (const row of (data || []).slice().reverse()) {
      try {
        const parsed = JSON.parse(row.content);
        if (parsed.__jarvis_kind !== kind) continue;
        if (clientId && parsed.client_id !== clientId) continue;
        if (parsed.deleted) {
          map.delete(parsed.id);
        } else {
          map.set(parsed.id, parsed.data);
        }
      } catch {
        // skip malformed
      }
    }
    return map;
  } catch {
    return null;
  }
}

// Helper: try native Supabase table first; if table doesn't exist / permission denied, fall back gracefully
function isTableMissingError(err) {
  const msg = String(err?.message || '').toLowerCase();
  return (
    msg.includes('does not exist') ||
    msg.includes('permission denied') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

export const agentStore = {
  async getClient(clientId = DEFAULT_CLIENT_ID) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_clients')
        .select('*')
        .eq('client_id', cid)
        .maybeSingle();
      if (!error && data) return data;
      if (error && !isTableMissingError(error)) throw new Error(error.message);
    }
    const hydrated = await hydrateFallbackKind('client', cid);
    if (hydrated?.has(cid)) return hydrated.get(cid);
    return memoryFallback.clients.get(cid) || (cid === DEFAULT_CLIENT_ID ? DEFAULT_GURUJI_CLIENT : null);
  },

  async upsertClient(client) {
    const cid = String(client.client_id || DEFAULT_CLIENT_ID).trim();
    const record = {
      ...(await this.getClient(cid)),
      ...client,
      client_id: cid,
      updated_at: new Date().toISOString(),
    };
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_clients')
        .upsert(record, { onConflict: 'client_id' })
        .select()
        .single();
      if (!error && data) return data;
      if (error && !isTableMissingError(error)) throw new Error(error.message);
    }
    memoryFallback.clients.set(cid, record);
    await persistFallbackRecord('client', cid, cid, record);
    return record;
  },

  // --- Credentials (Separate ai_agent role) ---
  async listCredentials(clientId = DEFAULT_CLIENT_ID) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_credentials')
        .select('id, client_id, name, role, oauth_client_id, scopes, status, require_approval_for, last_used_at, expires_at, created_at, updated_at')
        .eq('client_id', cid)
        .order('created_at', { ascending: false });
      if (!error) return data || [];
      if (!isTableMissingError(error)) throw new Error(error.message);
    }
    const hydrated = await hydrateFallbackKind('credential', cid);
    const merged = new Map(
      Array.from(memoryFallback.credentials.values())
        .filter((c) => c.client_id === cid)
        .map((c) => [c.id, c])
    );
    if (hydrated) for (const [k, v] of hydrated) merged.set(k, v);
    return Array.from(merged.values())
      .map(({ token_hash, refresh_token_hash, ...safe }) => safe)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  async findCredentialByTokenHash(tokenHash) {
    if (!tokenHash) return null;
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_credentials')
        .select('*')
        .eq('token_hash', tokenHash)
        .maybeSingle();
      if (!error && data) return data;
      if (error && !isTableMissingError(error)) throw new Error(error.message);
    }
    for (const cred of memoryFallback.credentials.values()) {
      if (cred.token_hash === tokenHash) return cred;
    }
    const hydrated = await hydrateFallbackKind('credential');
    if (hydrated) {
      for (const cred of hydrated.values()) {
        memoryFallback.credentials.set(cred.id, cred);
        if (cred.token_hash === tokenHash) return cred;
      }
    }
    return null;
  },

  async findCredentialByOAuthClientId(oauthClientId) {
    if (!oauthClientId) return null;
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_credentials')
        .select('*')
        .eq('oauth_client_id', oauthClientId)
        .maybeSingle();
      if (!error && data) return data;
      if (error && !isTableMissingError(error)) throw new Error(error.message);
    }
    const hydrated = await hydrateFallbackKind('credential');
    if (hydrated) {
      for (const cred of hydrated.values()) {
        memoryFallback.credentials.set(cred.id, cred);
      }
    }
    for (const cred of memoryFallback.credentials.values()) {
      if (cred.oauth_client_id === oauthClientId) return cred;
    }
    return null;
  },

  async saveCredential(record) {
    const full = {
      id: record.id || crypto.randomUUID(),
      client_id: record.client_id || DEFAULT_CLIENT_ID,
      name: record.name || 'Authorized AI Agent',
      role: record.role || 'ai_agent',
      oauth_client_id: record.oauth_client_id || `gt_agent_${crypto.randomBytes(6).toString('hex')}`,
      token_hash: record.token_hash || null,
      refresh_token_hash: record.refresh_token_hash || null,
      scopes: Array.isArray(record.scopes) && record.scopes.length ? record.scopes : ['read'],
      status: record.status || 'active',
      require_approval_for: record.require_approval_for || ['publish', 'spend', 'destructive', 'sensitive'],
      last_used_at: record.last_used_at || null,
      expires_at: record.expires_at || null,
      created_at: record.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_credentials')
        .upsert(full, { onConflict: 'id' })
        .select()
        .single();
      if (!error && data) return data;
      if (error && !isTableMissingError(error)) throw new Error(error.message);
    }
    memoryFallback.credentials.set(full.id, full);
    await persistFallbackRecord('credential', full.id, full.client_id, full);
    return full;
  },

  async updateCredential(id, clientId, patch) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    const safePatch = { ...patch, updated_at: new Date().toISOString() };
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_credentials')
        .update(safePatch)
        .eq('id', id)
        .eq('client_id', cid)
        .select('id, client_id, name, role, oauth_client_id, scopes, status, require_approval_for, last_used_at, expires_at, created_at, updated_at')
        .maybeSingle();
      if (!error && data) return data;
      if (error && !isTableMissingError(error)) throw new Error(error.message);
    }
    const hydrated = await hydrateFallbackKind('credential', cid);
    if (hydrated) for (const [k, v] of hydrated) memoryFallback.credentials.set(k, v);
    const existing = memoryFallback.credentials.get(id);
    if (!existing || existing.client_id !== cid) throw new Error('Agent credential not found');
    const updated = { ...existing, ...safePatch };
    memoryFallback.credentials.set(id, updated);
    await persistFallbackRecord('credential', id, cid, updated);
    const { token_hash, refresh_token_hash, ...safe } = updated;
    return safe;
  },

  // --- Client-Isolated Business Memory & Decisions ---
  async listMemory(clientId = DEFAULT_CLIENT_ID, { memoryType = null, query = '', verifiedOnly = false, limit = 40 } = {}) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    let rows = [];
    if (supabase) {
      let q = supabase
        .from('agent_memory')
        .select('*')
        .eq('client_id', cid)
        .order('importance', { ascending: false })
        .order('updated_at', { ascending: false })
        .limit(limit);
      if (memoryType && memoryType !== 'all') q = q.eq('memory_type', memoryType);
      if (verifiedOnly) q = q.eq('verified', true);
      const { data, error } = await q;
      if (!error) {
        rows = data || [];
      } else if (!isTableMissingError(error)) {
        throw new Error(error.message);
      } else {
        rows = null;
      }
    } else {
      rows = null;
    }

    if (rows === null) {
      const hydrated = await hydrateFallbackKind('memory', cid);
      const merged = new Map(
        Array.from(memoryFallback.memory.values())
          .filter((m) => m.client_id === cid)
          .map((m) => [m.id, m])
      );
      if (hydrated) for (const [k, v] of hydrated) merged.set(k, v);
      rows = Array.from(merged.values());
      if (memoryType && memoryType !== 'all') rows = rows.filter((r) => r.memory_type === memoryType);
      if (verifiedOnly) rows = rows.filter((r) => r.verified === true);
      rows.sort((a, b) => (b.importance || 0) - (a.importance || 0) || new Date(b.updated_at) - new Date(a.updated_at));
    }

    if (query && query.trim()) {
      const needle = query.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          String(r.title || '').toLowerCase().includes(needle) ||
          String(r.content || '').toLowerCase().includes(needle) ||
          (r.tags || []).some((t) => String(t).toLowerCase().includes(needle))
      );
    }
    return rows.slice(0, limit);
  },

  async saveMemory(clientId = DEFAULT_CLIENT_ID, payload = {}) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    const validTypes = new Set(['fact', 'preference', 'approved_instruction', 'decision_log', 'task']);
    const record = {
      id: payload.id || crypto.randomUUID(),
      client_id: cid,
      memory_type: validTypes.has(payload.memory_type) ? payload.memory_type : 'fact',
      title: String(payload.title || 'Business Note').slice(0, 140),
      content: String(payload.content || '').slice(0, 2000),
      tags: Array.isArray(payload.tags) ? payload.tags.slice(0, 10) : [],
      verified: Boolean(payload.verified),
      source: String(payload.source || 'ai_agent').slice(0, 80),
      importance: Math.max(1, Math.min(100, Number(payload.importance) || 70)),
      metadata: redactSensitiveObject(payload.metadata || {}),
      created_at: payload.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_memory')
        .upsert(record, { onConflict: 'id' })
        .select()
        .single();
      if (!error && data) return data;
      if (error && !isTableMissingError(error)) throw new Error(error.message);
    }
    memoryFallback.memory.set(record.id, record);
    await persistFallbackRecord('memory', record.id, cid, record);
    return record;
  },

  async deleteMemory(clientId = DEFAULT_CLIENT_ID, id) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    if (supabase) {
      const { error } = await supabase.from('agent_memory').delete().eq('id', id).eq('client_id', cid);
      if (!error) return { deleted: true, id };
      if (!isTableMissingError(error)) throw new Error(error.message);
    }
    memoryFallback.memory.delete(id);
    await persistFallbackRecord('memory', id, cid, { id }, true);
    return { deleted: true, id };
  },

  // --- Approvals Queue ---
  async listApprovals(clientId = DEFAULT_CLIENT_ID, status = 'all') {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    if (supabase) {
      let q = supabase.from('agent_approvals').select('*').eq('client_id', cid).order('created_at', { ascending: false }).limit(50);
      if (status && status !== 'all') q = q.eq('status', status);
      const { data, error } = await q;
      if (!error) return data || [];
      if (!isTableMissingError(error)) throw new Error(error.message);
    }
    const hydrated = await hydrateFallbackKind('approval', cid);
    const merged = new Map(
      Array.from(memoryFallback.approvals.values())
        .filter((a) => a.client_id === cid)
        .map((a) => [a.id, a])
    );
    if (hydrated) for (const [k, v] of hydrated) merged.set(k, v);
    let rows = Array.from(merged.values());
    if (status && status !== 'all') rows = rows.filter((r) => r.status === status);
    return rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  async createApproval(clientId = DEFAULT_CLIENT_ID, payload = {}) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    const record = {
      id: payload.id || crypto.randomUUID(),
      client_id: cid,
      action_type: payload.action_type || 'sensitive',
      title: String(payload.title || 'Approval Requested').slice(0, 180),
      summary: String(payload.summary || '').slice(0, 1000),
      payload: redactSensitiveObject(payload.payload || {}),
      requested_by: payload.requested_by || 'ai_agent',
      status: 'pending',
      reviewed_by: null,
      review_note: null,
      reviewed_at: null,
      created_at: new Date().toISOString(),
    };
    if (supabase) {
      const { data, error } = await supabase.from('agent_approvals').insert(record).select().single();
      if (!error && data) return data;
      if (error && !isTableMissingError(error)) throw new Error(error.message);
    }
    memoryFallback.approvals.set(record.id, record);
    await persistFallbackRecord('approval', record.id, cid, record);
    return record;
  },

  async resolveApproval(clientId = DEFAULT_CLIENT_ID, id, { decision, reviewedBy = 'Owner', note = '' }) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    const statusMap = { approve: 'approved', approved: 'approved', reject: 'rejected', rejected: 'rejected', override: 'overridden', overridden: 'overridden', executed: 'executed' };
    const nextStatus = statusMap[String(decision || '').toLowerCase()] || 'approved';
    const patch = {
      status: nextStatus,
      reviewed_by: reviewedBy,
      review_note: note,
      reviewed_at: new Date().toISOString(),
    };
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_approvals')
        .update(patch)
        .eq('id', id)
        .eq('client_id', cid)
        .select()
        .maybeSingle();
      if (!error && data) return data;
      if (error && !isTableMissingError(error)) throw new Error(error.message);
    }
    const hydrated = await hydrateFallbackKind('approval', cid);
    if (hydrated) for (const [k, v] of hydrated) memoryFallback.approvals.set(k, v);
    const existing = memoryFallback.approvals.get(id);
    if (!existing || existing.client_id !== cid) throw new Error('Approval item not found');
    const updated = { ...existing, ...patch };
    memoryFallback.approvals.set(id, updated);
    await persistFallbackRecord('approval', id, cid, updated);
    return updated;
  },

  // --- Durable Scheduled Jobs ---
  async listJobs(clientId = DEFAULT_CLIENT_ID) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_scheduled_jobs')
        .select('*')
        .eq('client_id', cid)
        .order('created_at', { ascending: false });
      if (!error) return data || [];
      if (!isTableMissingError(error)) throw new Error(error.message);
    }
    const hydrated = await hydrateFallbackKind('job', cid);
    const merged = new Map(
      Array.from(memoryFallback.jobs.values())
        .filter((j) => j.client_id === cid)
        .map((j) => [j.id, j])
    );
    if (hydrated) for (const [k, v] of hydrated) merged.set(k, v);
    return Array.from(merged.values()).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  async saveJob(clientId = DEFAULT_CLIENT_ID, job) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    const record = {
      id: job.id || crypto.randomUUID(),
      client_id: cid,
      job_key: job.job_key || `job_${Date.now().toString(36)}`,
      name: job.name || 'Scheduled Agent Task',
      job_type: job.job_type || 'custom_agent_task',
      timezone: job.timezone || 'America/Edmonton',
      schedule_cron: job.schedule_cron || '0 7 * * *',
      schedule_hour: job.schedule_hour ?? 7,
      schedule_minute: job.schedule_minute ?? 0,
      recurring: job.recurring !== false,
      status: job.status || 'active',
      payload: job.payload || {},
      webhook_url: job.webhook_url || null,
      idempotency_key: job.idempotency_key || null,
      last_run_at: job.last_run_at || null,
      last_run_date_local: job.last_run_date_local || null,
      next_run_at: job.next_run_at || null,
      retry_count: Number(job.retry_count || 0),
      max_retries: Number(job.max_retries || 3),
      last_error: job.last_error || null,
      last_result: job.last_result || null,
      created_at: job.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_scheduled_jobs')
        .upsert(record, { onConflict: 'client_id,job_key' })
        .select()
        .single();
      if (!error && data) return data;
      if (error && !isTableMissingError(error)) throw new Error(error.message);
    }
    memoryFallback.jobs.set(record.id, record);
    await persistFallbackRecord('job', record.id, cid, record);
    return record;
  },

  async updateJob(clientId = DEFAULT_CLIENT_ID, id, patch) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    const safePatch = { ...patch, updated_at: new Date().toISOString() };
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_scheduled_jobs')
        .update(safePatch)
        .eq('id', id)
        .eq('client_id', cid)
        .select()
        .maybeSingle();
      if (!error && data) return data;
      if (error && !isTableMissingError(error)) throw new Error(error.message);
    }
    const jobs = await this.listJobs(cid);
    const existing = jobs.find((j) => j.id === id || j.job_key === id);
    if (!existing) throw new Error('Scheduled job not found');
    const updated = { ...existing, ...safePatch };
    memoryFallback.jobs.set(updated.id, updated);
    await persistFallbackRecord('job', updated.id, cid, updated);
    return updated;
  },

  // --- Content Drafts & Creative Studio ---
  async listDrafts(clientId = DEFAULT_CLIENT_ID, draftType = 'all') {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    if (supabase) {
      let q = supabase.from('agent_content_drafts').select('*').eq('client_id', cid).order('created_at', { ascending: false }).limit(40);
      if (draftType && draftType !== 'all') q = q.eq('draft_type', draftType);
      const { data, error } = await q;
      if (!error) return data || [];
      if (!isTableMissingError(error)) throw new Error(error.message);
    }
    const hydrated = await hydrateFallbackKind('draft', cid);
    const merged = new Map(
      Array.from(memoryFallback.drafts.values())
        .filter((d) => d.client_id === cid)
        .map((d) => [d.id, d])
    );
    if (hydrated) for (const [k, v] of hydrated) merged.set(k, v);
    let rows = Array.from(merged.values());
    if (draftType && draftType !== 'all') rows = rows.filter((r) => r.draft_type === draftType);
    return rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  async saveDraft(clientId = DEFAULT_CLIENT_ID, draft) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    const record = {
      id: draft.id || crypto.randomUUID(),
      client_id: cid,
      draft_type: draft.draft_type || 'social_poster',
      title: String(draft.title || 'Untitled Draft').slice(0, 180),
      body: String(draft.body || '').slice(0, 6000),
      hashtags: String(draft.hashtags || '').slice(0, 1000),
      asset_id: draft.asset_id || null,
      asset_url: draft.asset_url || null,
      status: draft.status || 'pending_approval',
      approval_id: draft.approval_id || null,
      metadata: draft.metadata || {},
      created_by: draft.created_by || 'ai_agent',
      created_at: draft.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_content_drafts')
        .upsert(record, { onConflict: 'id' })
        .select()
        .single();
      if (!error && data) return data;
      if (error && !isTableMissingError(error)) throw new Error(error.message);
    }
    memoryFallback.drafts.set(record.id, record);
    await persistFallbackRecord('draft', record.id, cid, record);
    return record;
  },

  // --- Immutable Audit Logs ---
  async appendAuditLog({
    clientId = DEFAULT_CLIENT_ID,
    actor = 'ai_agent',
    actorRole = 'ai_agent',
    channel = 'mcp',
    toolName = 'unknown',
    scopeRequired = 'read',
    status = 'allowed',
    summary = '',
    requestMeta = {},
  }) {
    const record = {
      id: crypto.randomUUID(),
      client_id: String(clientId || DEFAULT_CLIENT_ID).trim(),
      actor: String(actor || 'ai_agent').slice(0, 100),
      actor_role: String(actorRole || 'ai_agent').slice(0, 40),
      channel,
      tool_name: String(toolName || 'unknown').slice(0, 100),
      scope_required: scopeRequired,
      status,
      summary: String(summary || '').slice(0, 400),
      request_meta: redactSensitiveObject(requestMeta),
      created_at: new Date().toISOString(),
    };
    if (supabase) {
      const { error } = await supabase.from('agent_audit_logs').insert(record);
      if (!error) return record;
      if (!isTableMissingError(error)) {
        console.warn('[AgentAudit] insert warning:', error.message);
      }
    }
    memoryFallback.audit.unshift(record);
    if (memoryFallback.audit.length > 200) memoryFallback.audit.length = 200;
    await persistFallbackRecord('audit', record.id, record.client_id, record);
    return record;
  },

  async listAuditLogs(clientId = DEFAULT_CLIENT_ID, limit = 60) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    if (supabase) {
      const { data, error } = await supabase
        .from('agent_audit_logs')
        .select('*')
        .eq('client_id', cid)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (!error) return data || [];
      if (!isTableMissingError(error)) throw new Error(error.message);
    }
    const hydrated = await hydrateFallbackKind('audit', cid);
    const merged = new Map(
      memoryFallback.audit.filter((a) => a.client_id === cid).map((a) => [a.id, a])
    );
    if (hydrated) for (const [k, v] of hydrated) merged.set(k, v);
    return Array.from(merged.values())
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, limit);
  },

  // --- Private Asset Storage (client-isolated base64 assets) ---
  async savePrivateAsset(clientId = DEFAULT_CLIENT_ID, { filename = 'asset.png', mimeType = 'image/png', base64Data }) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    const assetId = `ast_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const accessToken = crypto.randomBytes(16).toString('hex');
    const record = {
      assetId,
      client_id: cid,
      filename,
      mimeType,
      accessToken,
      sizeKb: Math.round((String(base64Data || '').length * 0.75) / 1024),
      base64Data,
      created_at: new Date().toISOString(),
    };
    memoryFallback.assets.set(assetId, record);
    await persistFallbackRecord('private_asset', assetId, cid, record);
    return {
      assetId,
      filename,
      mimeType,
      sizeKb: record.sizeKb,
      privatePath: `/api/jarvis/assets/${assetId}?token=${accessToken}`,
    };
  },

  async getPrivateAsset(assetId) {
    if (memoryFallback.assets.has(assetId)) return memoryFallback.assets.get(assetId);
    const hydrated = await hydrateFallbackKind('private_asset');
    if (hydrated?.has(assetId)) {
      const rec = hydrated.get(assetId);
      memoryFallback.assets.set(assetId, rec);
      return rec;
    }
    return null;
  },

  async listPrivateAssets(clientId = DEFAULT_CLIENT_ID, limit = 30) {
    const cid = String(clientId || DEFAULT_CLIENT_ID).trim();
    const hydrated = await hydrateFallbackKind('private_asset', cid);
    const merged = new Map(
      Array.from(memoryFallback.assets.values())
        .filter((a) => a.client_id === cid)
        .map((a) => [a.assetId, a])
    );
    if (hydrated) {
      for (const [k, v] of hydrated) {
        if (v && v.client_id === cid) {
          memoryFallback.assets.set(k, v);
          merged.set(k, v);
        }
      }
    }
    return Array.from(merged.values())
      .map(({ base64Data, ...meta }) => meta)
      .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0))
      .slice(0, limit);
  },
};
