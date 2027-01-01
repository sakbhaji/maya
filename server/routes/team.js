import crypto from 'crypto';
import express from 'express';
import { supabase } from '../supabaseClient.js';

const router = express.Router();

export const TEAM_ROLES = ['owner', 'sales_agent', 'visa_specialist', 'marketing'];

export const ROLE_LABELS = {
  owner: 'Owner (Full Access)',
  sales_agent: 'Sales Agent',
  visa_specialist: 'Visa Specialist',
  marketing: 'Marketing',
};

const memoryUsers = new Map();
const memoryActivity = [];

function isMissingTable(err) {
  const msg = String(err?.message || err || '');
  const code = String(err?.code || '');
  return code === 'PGRST205' || code === '42P01' || /could not find the table|relation .* does not exist/i.test(msg);
}

export function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(plainPassword), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(plainPassword, storedHash) {
  if (!plainPassword || !storedHash || !String(storedHash).includes(':')) return false;
  const [salt, expectedHex] = String(storedHash).split(':');
  if (!salt || !expectedHex) return false;
  try {
    const actual = crypto.scryptSync(String(plainPassword), salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export async function findTeamUserByEmail(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  if (supabase) {
    const { data, error } = await supabase
      .from('team_users')
      .select('*')
      .ilike('email', cleanEmail)
      .limit(1)
      .maybeSingle();
    if (!error && data) return data;
    if (error && !isMissingTable(error)) return null;
  }
  for (const u of memoryUsers.values()) {
    if (u.email === cleanEmail) return u;
  }
  return null;
}

export async function appendTeamActivity({
  actorName = 'Owner',
  actorEmail = null,
  actorRole = 'owner',
  action = 'action',
  entityType = null,
  entityId = null,
  summary = '',
} = {}) {
  const entry = {
    actor_name: String(actorName || 'Owner'),
    actor_email: actorEmail ? String(actorEmail).toLowerCase() : null,
    actor_role: String(actorRole || 'owner'),
    action: String(action || 'action'),
    entity_type: entityType || null,
    entity_id: entityId || null,
    summary: String(summary || '').slice(0, 500),
  };
  if (supabase) {
    try {
      const { error } = await supabase.from('team_activity_logs').insert(entry);
      if (!error) return;
    } catch {
      // fallback below
    }
  }
  memoryActivity.unshift({ id: crypto.randomUUID(), ...entry, created_at: new Date().toISOString() });
  if (memoryActivity.length > 200) memoryActivity.length = 200;
}

function sanitizeUser(u) {
  if (!u) return null;
  const { password_hash, ...safe } = u;
  return safe;
}

function requireOwnerRole(req, res) {
  if (req.authPrincipal?.role !== 'owner') {
    res.status(403).json({ ok: false, error: 'Owner permission required.' });
    return false;
  }
  return true;
}

// GET /api/team/me — Current signed-in user info
router.get('/me', (req, res) => {
  const p = req.authPrincipal || {};
  return res.json({
    ok: true,
    user: {
      name: p.name || 'Owner',
      email: p.email || null,
      role: p.role || 'owner',
      roleLabel: ROLE_LABELS[p.role || 'owner'] || p.role,
    },
  });
});

// GET /api/team/pipeline — Kanban board data grouped by lead stage
router.get('/pipeline', async (_req, res) => {
  try {
    const stages = ['New', 'Contacted', 'Quoted', 'Converted', 'Lost'];
    const columns = Object.fromEntries(stages.map((s) => [s, []]));

    if (supabase) {
      const [{ data: leads, error }, quotesRes] = await Promise.all([
        supabase.from('leads').select('*').order('updated_at', { ascending: false }).limit(250),
        supabase.from('quotes').select('id, lead_id, status, quote_ref').limit(300),
      ]);
      if (error) throw new Error(error.message);

      const quoteCountByLead = new Map();
      if (!quotesRes.error) {
        for (const q of quotesRes.data || []) {
          if (!q.lead_id) continue;
          quoteCountByLead.set(q.lead_id, (quoteCountByLead.get(q.lead_id) || 0) + 1);
        }
      }

      for (const l of leads || []) {
        const st = stages.includes(l.status) ? l.status : 'New';
        columns[st].push({
          ...l,
          quoteCount: quoteCountByLead.get(l.id) || 0,
        });
      }
    }

    return res.json({
      ok: true,
      stages,
      columns,
      counts: Object.fromEntries(stages.map((s) => [s, columns[s].length])),
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/team/users — List staff members with basic CRM stats (never exposes password_hash)
router.get('/users', async (req, res) => {
  try {
    let users = [];
    let tableReady = true;
    if (supabase) {
      const { data, error } = await supabase.from('team_users').select('*').order('created_at', { ascending: true });
      if (!error) users = (data || []).map(sanitizeUser);
      else if (isMissingTable(error)) tableReady = false;
      else throw new Error(error.message);
    } else {
      tableReady = false;
    }
    if (!tableReady) users = Array.from(memoryUsers.values()).map(sanitizeUser);

    // Enrich with assigned lead counts
    const leadStats = new Map();
    if (supabase) {
      const { data: leads } = await supabase.from('leads').select('assigned_to, status').limit(500);
      for (const l of leads || []) {
        const key = String(l.assigned_to || '').trim().toLowerCase();
        if (!key) continue;
        const entry = leadStats.get(key) || { assigned: 0, converted: 0 };
        entry.assigned += 1;
        if (l.status === 'Converted') entry.converted += 1;
        leadStats.set(key, entry);
      }
    }

    const enriched = users.map((u) => {
      const st = leadStats.get(String(u.email || '').toLowerCase()) || leadStats.get(String(u.name || '').toLowerCase()) || { assigned: 0, converted: 0 };
      return {
        ...u,
        roleLabel: ROLE_LABELS[u.role] || u.role,
        assignedLeads: st.assigned,
        convertedLeads: st.converted,
      };
    });

    return res.json({
      ok: true,
      tableReady,
      migrationRequired: tableReady ? null : 'Run supabase/phase3_team_rbac_migration.sql in Supabase SQL Editor.',
      users: enriched,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/team/users — Owner-only: create staff member
router.post('/users', async (req, res) => {
  if (!requireOwnerRole(req, res)) return;
  try {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const role = TEAM_ROLES.includes(body.role) ? body.role : 'sales_agent';
    const password = String(body.password || '');

    if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ ok: false, error: 'Valid name and email are required.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ ok: false, error: 'Password must be at least 8 characters.' });
    }

    const record = {
      name,
      email,
      role,
      password_hash: hashPassword(password),
      status: 'active',
    };

    let created = null;
    let tableReady = true;
    if (supabase) {
      const { data, error } = await supabase.from('team_users').insert(record).select('*').single();
      if (!error && data) {
        created = sanitizeUser(data);
      } else if (error && isMissingTable(error)) {
        tableReady = false;
      } else if (error) {
        const msg = /duplicate|unique/i.test(error.message) ? 'A user with this email already exists.' : error.message;
        return res.status(400).json({ ok: false, error: msg });
      }
    } else {
      tableReady = false;
    }

    if (!tableReady) {
      if (Array.from(memoryUsers.values()).some((u) => u.email === email)) {
        return res.status(400).json({ ok: false, error: 'A user with this email already exists.' });
      }
      const nowIso = new Date().toISOString();
      const mem = { id: crypto.randomUUID(), ...record, last_login_at: null, created_at: nowIso, updated_at: nowIso };
      memoryUsers.set(mem.id, mem);
      created = sanitizeUser(mem);
    }

    await appendTeamActivity({
      actorName: req.authPrincipal?.name || 'Owner',
      actorEmail: req.authPrincipal?.email || null,
      actorRole: req.authPrincipal?.role || 'owner',
      action: 'team:create_user',
      entityType: 'team_user',
      entityId: created.id,
      summary: `Created ${role} account for ${name} (${email})`,
    });

    return res.status(201).json({ ok: true, tableReady, user: created });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// PATCH /api/team/users/:id — Owner-only: update role, status, name, or reset password
router.patch('/users/:id', async (req, res) => {
  if (!requireOwnerRole(req, res)) return;
  try {
    const body = req.body || {};
    const patch = {};
    if (body.name !== undefined && String(body.name).trim()) patch.name = String(body.name).trim();
    if (body.role && TEAM_ROLES.includes(body.role)) patch.role = body.role;
    if (body.status && ['active', 'paused', 'disabled'].includes(body.status)) patch.status = body.status;
    if (body.password) {
      if (String(body.password).length < 8) {
        return res.status(400).json({ ok: false, error: 'Password must be at least 8 characters.' });
      }
      patch.password_hash = hashPassword(body.password);
    }

    let updated = null;
    if (supabase) {
      const { data, error } = await supabase.from('team_users').update(patch).eq('id', req.params.id).select('*').single();
      if (!error && data) updated = sanitizeUser(data);
      else if (error && !isMissingTable(error)) return res.status(500).json({ ok: false, error: error.message });
    }
    if (!updated) {
      const existing = memoryUsers.get(req.params.id);
      if (!existing) return res.status(404).json({ ok: false, error: 'Team member not found.' });
      const next = { ...existing, ...patch, updated_at: new Date().toISOString() };
      memoryUsers.set(req.params.id, next);
      updated = sanitizeUser(next);
    }

    await appendTeamActivity({
      actorName: req.authPrincipal?.name || 'Owner',
      actorEmail: req.authPrincipal?.email || null,
      actorRole: 'owner',
      action: 'team:update_user',
      entityType: 'team_user',
      entityId: updated.id,
      summary: `Updated ${updated.name} (${Object.keys(patch).filter((k) => k !== 'password_hash').join(', ') || 'password'})`,
    });

    return res.json({ ok: true, user: updated });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// DELETE /api/team/users/:id — Owner-only
router.delete('/users/:id', async (req, res) => {
  if (!requireOwnerRole(req, res)) return;
  try {
    if (supabase) {
      const { error } = await supabase.from('team_users').delete().eq('id', req.params.id);
      if (error && !isMissingTable(error)) return res.status(500).json({ ok: false, error: error.message });
    }
    memoryUsers.delete(req.params.id);
    await appendTeamActivity({
      actorName: req.authPrincipal?.name || 'Owner',
      actorEmail: req.authPrincipal?.email || null,
      actorRole: 'owner',
      action: 'team:delete_user',
      entityType: 'team_user',
      entityId: req.params.id,
      summary: `Removed team member ${req.params.id}`,
    });
    return res.json({ ok: true, deleted: req.params.id });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/team/activity — Recent staff & owner activity logs
router.get('/activity', async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 60));
    if (supabase) {
      const { data, error } = await supabase
        .from('team_activity_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (!error) return res.json({ ok: true, tableReady: true, logs: data || [] });
      if (!isMissingTable(error)) return res.status(500).json({ ok: false, error: error.message });
    }
    return res.json({ ok: true, tableReady: false, logs: memoryActivity.slice(0, limit) });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
