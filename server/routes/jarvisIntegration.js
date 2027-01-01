import crypto from 'crypto';
import express from 'express';
import { agentStore, DEFAULT_CLIENT_ID } from '../services/agentStore.js';
import { authenticateAgentRequest, createAgentCredential } from '../services/agentAuth.js';
import { AGENT_TOOL_DEFINITIONS, invokeAgentTool } from '../services/agentTools.js';
import { executeScheduledJob, runDueScheduledJobs } from '../services/agentScheduler.js';
import { runJarvisOpenAiRuntime } from '../services/jarvisOpenAiRuntime.js';
import { listStoredPosters, publishInstagramPost } from '../services/posterStudio.js';
import {
  createWhatsAppTemplate,
  getWhatsAppPricingAnalytics,
  getWhatsAppTemplateStatus,
  listWhatsAppTemplates,
} from '../services/whatsappMetaService.js';
import {
  cancelScheduledPost,
  createScheduledPost,
  listScheduledPosts,
  publishScheduledPostNow,
  updateScheduledPost,
} from '../services/contentCalendarService.js';
import { getPublicOrigin } from './mcp.js';

const router = express.Router();

// Middleware: If Authorization header or x-jarvis-agent-key is supplied, enforce strict ai_agent OAuth/token auth.
// Otherwise allow same-origin owner dashboard calls (scoped to DEFAULT_CLIENT_ID).
async function resolveRequestContext(req, res, next) {
  const hasAgentAuth = Boolean(req.headers.authorization || req.headers['x-jarvis-agent-key']);
  if (hasAgentAuth) {
    const auth = await authenticateAgentRequest(req);
    if (!auth.ok) {
      return res.status(auth.status || 401).json({ ok: false, error: auth.error });
    }
    req.agentPrincipal = auth.principal;
    req.clientId = auth.principal.client_id;
    req.isExternalAgent = true;
    return next();
  }
  req.agentPrincipal = {
    id: 'owner_dashboard',
    client_id: String(req.query.client_id || req.body?.client_id || DEFAULT_CLIENT_ID),
    name: 'Owner Dashboard',
    role: 'owner',
    scopes: ['read', 'write', 'schedule', '*'],
    status: 'active',
  };
  req.clientId = req.agentPrincipal.client_id;
  req.isExternalAgent = false;
  return next();
}

// Public-tokenized private asset endpoint (no bearer required when ?token= matches; timing-safe compare)
router.get('/assets/:id', async (req, res) => {
  try {
    const asset = await agentStore.getPrivateAsset(req.params.id);
    if (!asset) return res.status(404).json({ ok: false, error: 'Asset not found' });
    const suppliedToken = String(req.query.token || '');
    const expectedToken = String(asset.accessToken || '');
    const a = Buffer.from(suppliedToken, 'utf8');
    const b = Buffer.from(expectedToken, 'utf8');
    if (!suppliedToken || !expectedToken || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).json({ ok: false, error: 'Invalid or missing private asset token' });
    }
    const buf = Buffer.from(asset.base64Data, 'base64');
    res.setHeader('Content-Type', asset.mimeType || 'image/png');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.status(200).send(buf);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Durable Scheduler Cron Tick (Vercel Cron calls GET/POST /api/jarvis/scheduler/tick hourly)
router.all('/scheduler/tick', async (req, res) => {
  try {
    const cronSecret = (process.env.CRON_SECRET || '').trim();
    if (!cronSecret) {
      if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
        console.error('[Scheduler Tick] CRON_SECRET is not set in production.');
        return res.status(503).json({ ok: false, error: 'CRON_SECRET is not configured on the server.' });
      }
    } else {
      const expected = Buffer.from(`Bearer ${cronSecret}`, 'utf8');
      const supplied = Buffer.from(String(req.headers.authorization || ''), 'utf8');
      if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
        return res.status(401).json({ ok: false, error: 'Unauthorized cron tick' });
      }
    }
    const result = await runDueScheduledJobs(DEFAULT_CLIENT_ID);
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.use(resolveRequestContext);

async function listUnifiedCreatives(clientId, type = 'all', { includePrivatePreviewUrl = false } = {}) {
  const [drafts, storedPosters, privateAssets] = await Promise.all([
    agentStore.listDrafts(clientId, type),
    type === 'all' || type === 'social_poster' ? listStoredPosters(30).catch(() => []) : Promise.resolve([]),
    type === 'all' || type === 'social_poster' ? agentStore.listPrivateAssets(clientId, 30).catch(() => []) : Promise.resolve([]),
  ]);

  const byAssetId = new Map();
  const unified = [];

  for (const d of drafts || []) {
    const item = { ...d, source_kind: 'creative_draft' };
    unified.push(item);
    if (d.asset_id) byAssetId.set(d.asset_id, item);
  }

  for (const p of storedPosters || []) {
    if (!p?.posterId) continue;
    if (byAssetId.has(p.posterId)) {
      const existing = byAssetId.get(p.posterId);
      if (!existing.asset_url && p.publicUrl) existing.asset_url = p.publicUrl;
      if (!existing.metadata?.modelUsed && p.modelUsed) {
        existing.metadata = { ...(existing.metadata || {}), modelUsed: p.modelUsed };
      }
      continue;
    }
    const item = {
      id: p.posterId,
      client_id: clientId,
      draft_type: 'social_poster',
      title: p.headline || p.topic || `Poster ${p.posterId}`,
      body: p.caption || p.topic || '',
      hashtags: '',
      asset_id: p.posterId,
      asset_url: p.publicUrl || `/api/posters/${p.posterId}.${String(p.mimeType || '').includes('jpeg') ? 'jpg' : 'png'}`,
      status: 'active',
      created_by: p.modelUsed ? `MAYA Poster Studio (${p.modelUsed})` : 'MAYA Poster Studio',
      created_at: p.createdAt || new Date().toISOString(),
      source_kind: 'poster_studio',
      metadata: { modelUsed: p.modelUsed || null, mimeType: p.mimeType || 'image/png', topic: p.topic || '' },
    };
    unified.push(item);
    byAssetId.set(p.posterId, item);
  }

  for (const a of privateAssets || []) {
    if (!a?.assetId || byAssetId.has(a.assetId)) continue;
    const item = {
      id: a.assetId,
      client_id: clientId,
      draft_type: 'social_poster',
      title: a.filename || `Uploaded Asset ${a.assetId}`,
      body: `Private image asset (${a.sizeKb || 0} KB · ${a.mimeType || 'image/png'})`,
      hashtags: '',
      asset_id: a.assetId,
      asset_url: includePrivatePreviewUrl && a.accessToken ? `/api/jarvis/assets/${a.assetId}?token=${a.accessToken}` : null,
      status: 'active',
      created_by: 'AI Agent Upload',
      created_at: a.created_at || new Date().toISOString(),
      source_kind: 'private_asset',
      metadata: { sizeKb: a.sizeKb || 0, mimeType: a.mimeType || 'image/png', filename: a.filename || '' },
    };
    unified.push(item);
    byAssetId.set(a.assetId, item);
  }

  return unified.sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));
}

// 1. AI-Friendly Business Overview & Integration Metadata
router.get('/overview', async (req, res) => {
  try {
    const cid = req.clientId;
    const [client, credentials, memory, approvals, jobs, drafts, audit] = await Promise.all([
      agentStore.getClient(cid),
      agentStore.listCredentials(cid),
      agentStore.listMemory(cid, { limit: 100 }),
      agentStore.listApprovals(cid, 'all'),
      agentStore.listJobs(cid),
      listUnifiedCreatives(cid, 'all', { includePrivatePreviewUrl: !req.isExternalAgent }),
      agentStore.listAuditLogs(cid, 30),
    ]);
    const origin = getPublicOrigin(req);
    return res.json({
      ok: true,
      client,
      integration: {
        mcpEndpointUrl: `${origin}/api/mcp`,
        oauthDiscoveryUrl: `${origin}/.well-known/oauth-protected-resource`,
        oauthAuthorizationServerUrl: `${origin}/.well-known/oauth-authorization-server`,
        restApiBaseUrl: `${origin}/api/jarvis`,
        openAiRuntimeConfigured: Boolean((process.env.OPENAI_API_KEY || '').trim()),
        toolsCount: AGENT_TOOL_DEFINITIONS.length,
      },
      stats: {
        activeAgents: credentials.filter((c) => c.status === 'active').length,
        memoryItems: memory.filter((m) => m.memory_type !== 'decision_log').length,
        decisionsLogged: memory.filter((m) => m.memory_type === 'decision_log').length,
        pendingApprovals: approvals.filter((a) => a.status === 'pending').length,
        activeJobs: jobs.filter((j) => j.status === 'active').length,
        creativeDrafts: drafts.length,
        recentAuditEvents: audit.length,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 2. Secured Tool Invocation Endpoint (REST mirror of MCP tools)
router.get('/tools', (req, res) => {
  const scopes = req.agentPrincipal?.scopes || [];
  const tools = AGENT_TOOL_DEFINITIONS.filter((t) => scopes.includes('*') || scopes.includes(t.scope));
  return res.json({ ok: true, count: tools.length, tools });
});

router.post('/tools/:name', async (req, res) => {
  try {
    const data = await invokeAgentTool({
      toolName: req.params.name,
      args: req.body || {},
      principal: req.agentPrincipal,
      channel: 'rest',
    });
    return res.json(data);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// 3. AI Memory & Decisions
router.get('/memory', async (req, res) => {
  try {
    const items = await agentStore.listMemory(req.clientId, {
      memoryType: req.query.type || 'all',
      query: req.query.q || '',
      verifiedOnly: req.query.verified === 'true',
      limit: Number(req.query.limit || 60),
    });
    return res.json({ ok: true, count: items.length, items });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/memory', async (req, res) => {
  try {
    const saved = await agentStore.saveMemory(req.clientId, {
      ...req.body,
      // Only dashboard owners can create pre-verified facts; external agents always start unverified
      verified: req.isExternalAgent ? false : Boolean(req.body?.verified),
      source: req.isExternalAgent ? `rest:${req.agentPrincipal.name}` : 'owner_dashboard',
    });
    await agentStore.appendAuditLog({
      clientId: req.clientId,
      actor: req.agentPrincipal.name,
      actorRole: req.agentPrincipal.role,
      channel: req.isExternalAgent ? 'rest' : 'dashboard',
      toolName: 'save_business_memory',
      scopeRequired: 'write',
      status: 'executed',
      summary: `Saved ${saved.memory_type}: ${saved.title}`,
    });
    return res.status(201).json({ ok: true, item: saved });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.patch('/memory/:id', async (req, res) => {
  try {
    if (req.isExternalAgent) {
      return res.status(403).json({ ok: false, error: 'Only owners can verify or edit existing memory records.' });
    }
    const existing = (await agentStore.listMemory(req.clientId, { limit: 200 })).find((m) => m.id === req.params.id);
    if (!existing) return res.status(404).json({ ok: false, error: 'Memory item not found' });
    const updated = await agentStore.saveMemory(req.clientId, { ...existing, ...req.body, id: existing.id });
    return res.json({ ok: true, item: updated });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.delete('/memory/:id', async (req, res) => {
  try {
    if (req.isExternalAgent) {
      return res.status(403).json({ ok: false, error: 'Destructive delete requires owner approval.' });
    }
    const out = await agentStore.deleteMemory(req.clientId, req.params.id);
    return res.json({ ok: true, ...out });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 4. Scheduled Tasks
router.get('/jobs', async (req, res) => {
  try {
    const jobs = await agentStore.listJobs(req.clientId);
    return res.json({ ok: true, count: jobs.length, jobs });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/jobs', async (req, res) => {
  try {
    const result = await invokeAgentTool({
      toolName: 'schedule_job',
      args: req.body || {},
      principal: req.agentPrincipal,
      channel: req.isExternalAgent ? 'rest' : 'dashboard',
    });
    return res.status(201).json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

router.patch('/jobs/:id', async (req, res) => {
  try {
    const action = req.body?.action;
    if (action) {
      const result = await invokeAgentTool({
        toolName: 'manage_scheduled_job',
        args: { job_id: req.params.id, action },
        principal: req.agentPrincipal,
        channel: req.isExternalAgent ? 'rest' : 'dashboard',
      });
      return res.json(result);
    }
    const updated = await agentStore.updateJob(req.clientId, req.params.id, req.body || {});
    return res.json({ ok: true, job: updated });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

router.post('/jobs/:id/run', async (req, res) => {
  try {
    const jobs = await agentStore.listJobs(req.clientId);
    const target = jobs.find((j) => j.id === req.params.id || j.job_key === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'Scheduled job not found' });
    const result = await executeScheduledJob(req.clientId, target, { force: true });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 5. Creative Studio (Unified: Creative Drafts + MAYA Poster Studio + Private Agent Assets)
router.get('/creatives', async (req, res) => {
  try {
    const drafts = await listUnifiedCreatives(req.clientId, req.query.type || 'all', {
      includePrivatePreviewUrl: !req.isExternalAgent,
    });
    return res.json({ ok: true, count: drafts.length, drafts });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/creatives/generate', async (req, res) => {
  try {
    const result = await invokeAgentTool({
      toolName: 'generate_and_store_poster_asset',
      args: req.body || {},
      principal: req.agentPrincipal,
      channel: req.isExternalAgent ? 'rest' : 'dashboard',
    });
    return res.status(201).json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// 6. Approvals Queue (Owner-only resolve + optional publish execution)
router.get('/approvals', async (req, res) => {
  try {
    const approvals = await agentStore.listApprovals(req.clientId, req.query.status || 'all');
    return res.json({ ok: true, count: approvals.length, approvals });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/approvals/:id/resolve', async (req, res) => {
  try {
    if (req.isExternalAgent) {
      return res.status(403).json({ ok: false, error: 'External AI agents cannot self-approve sensitive actions.' });
    }
    const decision = String(req.body?.decision || 'approved').toLowerCase();
    const note = String(req.body?.note || '');
    const executePublish = Boolean(req.body?.executePublish);

    const existingApprovals = await agentStore.listApprovals(req.clientId, 'all');
    const current = existingApprovals.find((a) => a.id === req.params.id);
    if (current?.status === 'executed') {
      return res.status(409).json({ ok: false, error: 'Approval has already been executed.' });
    }

    const resolved = await agentStore.resolveApproval(req.clientId, req.params.id, {
      decision,
      reviewedBy: req.body?.reviewedBy || 'Owner (Dashboard)',
      note,
    });

    let publishResult = null;
    if (
      executePublish &&
      (decision === 'approved' || decision === 'approve') &&
      resolved.action_type === 'creative_publish' &&
      (resolved.payload?.posterId || resolved.payload?.imageUrl)
    ) {
      const fullCaption = [resolved.payload?.caption, resolved.payload?.hashtags].filter(Boolean).join('\n\n');
      try {
        publishResult = await publishInstagramPost({
          posterId: resolved.payload?.posterId || '',
          imageUrl: resolved.payload?.imageUrl || '',
          caption: fullCaption,
          approvedByClient: true,
        });
        await agentStore.resolveApproval(req.clientId, req.params.id, {
          decision: 'executed',
          reviewedBy: 'Owner (Dashboard)',
          note: `Published to Instagram (${publishResult.instagramMediaId})`,
        });
      } catch (pubErr) {
        await agentStore.resolveApproval(req.clientId, req.params.id, {
          decision: 'pending',
          reviewedBy: 'System',
          note: `Publish failed: ${pubErr.message}`,
        }).catch(() => {});
        return res.status(502).json({ ok: false, error: `Instagram publish failed: ${pubErr.message}`, approval: resolved });
      }
    }

    await agentStore.appendAuditLog({
      clientId: req.clientId,
      actor: 'owner_dashboard',
      actorRole: 'owner',
      channel: 'dashboard',
      toolName: 'resolve_approval',
      scopeRequired: 'admin',
      status: 'executed',
      summary: `Approval ${resolved.id} marked "${decision}"${publishResult ? ' and published to Instagram' : ''}`,
      requestMeta: { approvalId: resolved.id, decision, executePublish },
    });

    return res.json({ ok: true, approval: resolved, publishResult });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 7. Activity Logs (Audit Trail)
router.get('/audit', async (req, res) => {
  try {
    const logs = await agentStore.listAuditLogs(req.clientId, Number(req.query.limit || 80));
    return res.json({ ok: true, count: logs.length, logs });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 8. Integration Settings — Separate ai_agent Role Management (Create / Pause / Resume / Revoke)
router.get('/agents', async (req, res) => {
  try {
    const credentials = await agentStore.listCredentials(req.clientId);
    const origin = getPublicOrigin(req);
    return res.json({
      ok: true,
      mcpEndpointUrl: `${origin}/api/mcp`,
      oauthDiscoveryUrl: `${origin}/.well-known/oauth-protected-resource`,
      credentials,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/agents', async (req, res) => {
  try {
    if (req.isExternalAgent) {
      return res.status(403).json({ ok: false, error: 'Only owners can mint new AI Agent credentials.' });
    }
    const created = await createAgentCredential({
      clientId: req.clientId,
      name: req.body?.name || 'ChatGPT / OpenAI Agent',
      role: req.body?.role || 'ai_agent',
      scopes: req.body?.scopes || ['read', 'write', 'schedule'],
      expiresInDays: req.body?.expiresInDays || 90,
    });
    return res.status(201).json({ ok: true, credential: created });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.patch('/agents/:id', async (req, res) => {
  try {
    if (req.isExternalAgent) {
      return res.status(403).json({ ok: false, error: 'Only owners can pause, resume, or revoke AI Agent access.' });
    }
    const patch = {};
    if (req.body?.status && ['active', 'paused', 'revoked'].includes(req.body.status)) {
      patch.status = req.body.status;
    }
    if (Array.isArray(req.body?.scopes)) {
      patch.scopes = req.body.scopes.filter((s) => ['read', 'write', 'schedule'].includes(s));
    }
    const updated = await agentStore.updateCredential(req.params.id, req.clientId, patch);
    await agentStore.appendAuditLog({
      clientId: req.clientId,
      actor: 'owner_dashboard',
      actorRole: 'owner',
      channel: 'dashboard',
      toolName: 'update_agent_credential',
      scopeRequired: 'admin',
      status: 'executed',
      summary: `Updated agent ${updated.name}: ${JSON.stringify(patch)}`,
      requestMeta: { credentialId: updated.id, patch },
    });
    return res.json({ ok: true, credential: updated });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 9. Independent JARVIS Runtime (OpenAI Responses API)
router.post('/runtime/run', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) return res.status(400).json({ ok: false, error: 'Prompt is required.' });
    const result = await runJarvisOpenAiRuntime({
      prompt,
      clientId: req.clientId,
      principal: req.isExternalAgent ? req.agentPrincipal : null,
      model: req.body?.model,
    });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 10. WhatsApp Cloud API Template Manager
router.get('/whatsapp/templates', async (req, res) => {
  try {
    const out = await listWhatsAppTemplates({
      status: req.query.status || 'all',
      limit: Number(req.query.limit || 100),
    });
    return res.json(out);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

router.post('/whatsapp/templates', async (req, res) => {
  try {
    const out = await createWhatsAppTemplate(req.body || {});
    await agentStore.appendAuditLog({
      clientId: req.clientId,
      actor: req.agentPrincipal.name,
      actorRole: req.agentPrincipal.role,
      channel: req.isExternalAgent ? 'rest' : 'dashboard',
      toolName: 'create_whatsapp_template',
      scopeRequired: 'write',
      status: out.ok ? 'executed' : 'error',
      summary: out.ok
        ? `Submitted WhatsApp template "${out.name}" to Meta (${out.status})`
        : `WhatsApp template submit failed: ${out.error}`,
    });
    return res.status(out.ok ? 201 : 400).json(out);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

router.get('/whatsapp/templates/:id', async (req, res) => {
  try {
    const out = await getWhatsAppTemplateStatus(req.params.id);
    return res.json(out);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// 11. WhatsApp Expenses (Meta WABA pricing_analytics — separate from Meta Ads)
router.get('/whatsapp/expenses', async (req, res) => {
  try {
    const out = await getWhatsAppPricingAnalytics({
      startDate: req.query.start_date || '',
      endDate: req.query.end_date || '',
      granularity: req.query.granularity || 'DAILY',
    });
    return res.json(out);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// 12. Content Calendar (Facebook & Instagram Scheduled Posts)
router.get('/calendar/posts', async (req, res) => {
  try {
    const out = await listScheduledPosts({
      clientId: req.clientId,
      dateRange: {
        start_date: req.query.start_date || '',
        end_date: req.query.end_date || '',
      },
      status: req.query.status || 'all',
      platform: req.query.platform || 'all',
    });
    return res.json(out);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

router.post('/calendar/posts', async (req, res) => {
  try {
    const out = await createScheduledPost({
      clientId: req.clientId,
      title: req.body?.title || '',
      assetId: req.body?.asset_id || null,
      mediaUrl: req.body?.media_url || '',
      mediaType: req.body?.media_type || 'image',
      caption: req.body?.caption || '',
      hashtags: req.body?.hashtags || '',
      platforms: req.body?.platforms || ['instagram'],
      scheduledAt: req.body?.scheduled_at,
      timezone: req.body?.timezone || 'America/Edmonton',
      status: req.body?.status || 'pending_approval',
      actor: req.agentPrincipal.name,
      isExternalAgent: req.isExternalAgent,
    });
    return res.status(201).json(out);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

router.patch('/calendar/posts/:id', async (req, res) => {
  try {
    const out = await updateScheduledPost({
      clientId: req.clientId,
      postId: req.params.id,
      changes: req.body || {},
      actor: req.agentPrincipal.name,
      isExternalAgent: req.isExternalAgent,
    });
    return res.json(out);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

router.post('/calendar/posts/:id/approve', async (req, res) => {
  try {
    if (req.isExternalAgent) {
      return res.status(403).json({ ok: false, error: 'Explicit owner approval is required.' });
    }
    const nextStatus = req.body?.schedule === false ? 'approved' : 'scheduled';
    const out = await updateScheduledPost({
      clientId: req.clientId,
      postId: req.params.id,
      changes: { status: nextStatus },
      actor: 'Owner (Dashboard)',
      isExternalAgent: false,
    });
    return res.json(out);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

router.post('/calendar/posts/:id/reject', async (req, res) => {
  try {
    if (req.isExternalAgent) {
      return res.status(403).json({ ok: false, error: 'Only owners can reject calendar posts.' });
    }
    const out = await updateScheduledPost({
      clientId: req.clientId,
      postId: req.params.id,
      changes: { status: 'rejected' },
      actor: 'Owner (Dashboard)',
      isExternalAgent: false,
    });
    return res.json(out);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

router.post('/calendar/posts/:id/cancel', async (req, res) => {
  try {
    const out = await cancelScheduledPost({
      clientId: req.clientId,
      postId: req.params.id,
      actor: req.agentPrincipal.name,
      isExternalAgent: req.isExternalAgent,
    });
    return res.json(out);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

router.post('/calendar/posts/:id/publish', async (req, res) => {
  try {
    if (req.isExternalAgent) {
      return res.status(403).json({ ok: false, error: 'External AI agents cannot trigger immediate publishing.' });
    }
    const out = await publishScheduledPostNow({
      clientId: req.clientId,
      postId: req.params.id,
      actor: 'Owner (Dashboard)',
    });
    return res.json(out);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

export default router;
