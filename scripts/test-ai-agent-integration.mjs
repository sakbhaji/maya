import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import express from 'express';
import mcpRoutes, {
  buildOAuthProtectedResourceMetadata,
  buildOAuthServerMetadata,
} from '../server/routes/mcp.js';
import jarvisRoutes from '../server/routes/jarvisIntegration.js';
import { agentStore, DEFAULT_CLIENT_ID } from '../server/services/agentStore.js';
import { createAgentCredential } from '../server/services/agentAuth.js';
import { cancelPendingLeadFollowups, executeScheduledJob } from '../server/services/agentScheduler.js';

function createTestApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.get('/.well-known/oauth-protected-resource', (req, res) =>
    res.json(buildOAuthProtectedResourceMetadata(req))
  );
  app.get('/.well-known/oauth-authorization-server', (req, res) =>
    res.json(buildOAuthServerMetadata(req))
  );
  app.use('/api/mcp', mcpRoutes);
  app.use('/api/jarvis', jarvisRoutes);
  return app;
}

function reqJson(app, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const req = new PassThrough();
    req.method = method.toUpperCase();
    req.url = path;
    req.httpVersion = '1.1';
    req.headers = {
      host: 'www.gurujitravel.online',
      'x-forwarded-proto': 'https',
      ...(payload !== null
        ? {
            'content-type': 'application/json',
            'content-length': String(payload.length),
          }
        : {}),
      ...Object.fromEntries(
        Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
      ),
    };
    req.socket = { remoteAddress: '127.0.0.1' };
    req.connection = req.socket;

    const resHeaders = {};
    const chunks = [];
    const res = new EventEmitter();
    res.statusCode = 200;
    res.headersSent = false;
    res.setHeader = (k, v) => {
      resHeaders[String(k).toLowerCase()] = v;
    };
    res.getHeader = (k) => resHeaders[String(k).toLowerCase()];
    res.removeHeader = (k) => {
      delete resHeaders[String(k).toLowerCase()];
    };
    res.getHeaders = () => ({ ...resHeaders });
    res.writeHead = (code, hdrs = {}) => {
      res.statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) res.setHeader(k, v);
      return res;
    };
    res.write = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      res.headersSent = true;
      res.emit('finish');
      const text = Buffer.concat(chunks).toString('utf8');
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw: text };
      }
      resolve({ status: res.statusCode, headers: resHeaders, json });
    };

    try {
      if (payload !== null) req.push(payload);
      req.push(null);
      app(req, res, (err) => {
        if (err) reject(err);
      });
    } catch (err) {
      reject(err);
    }
  });
}

async function run() {
  const app = createTestApp();
  const port = app;
  console.log('\nRunning AI Agent Integration E2E Suite (in-process Express dispatch)\n');

  const createdIds = {
    memoryIds: [],
    jobIds: [],
    credentialIds: [],
    approvalIds: [],
  };

  let passed = 0;
  const step = async (label, fn) => {
    await fn();
    passed += 1;
    console.log(`  PASS: ${label}`);
  };

  try {
    // 1. OAuth Discovery
    await step('OAuth 2.0 Protected Resource & Authorization Server metadata', async () => {
      const pr = await reqJson(port, '/.well-known/oauth-protected-resource');
      assert.equal(pr.status, 200);
      assert.ok(pr.json.resource.endsWith('/api/mcp'));
      assert.deepEqual(pr.json.scopes_supported, ['read', 'write', 'schedule']);

      const as = await reqJson(port, '/.well-known/oauth-authorization-server');
      assert.equal(as.status, 200);
      assert.ok(as.json.authorization_endpoint.endsWith('/api/mcp/oauth/authorize'));
      assert.ok(as.json.token_endpoint.endsWith('/api/mcp/oauth/token'));
      assert.ok(as.json.registration_endpoint.endsWith('/api/mcp/oauth/register'));
    });

    // 2. Unauthenticated MCP returns 401 + RFC 9728 WWW-Authenticate
    await step('Unauthenticated /api/mcp returns 401 with WWW-Authenticate discovery header', async () => {
      const unauth = await reqJson(port, '/api/mcp', {
        method: 'POST',
        body: { jsonrpc: '2.0', id: 1, method: 'initialize' },
      });
      assert.equal(unauth.status, 401);
      assert.ok(String(unauth.headers['www-authenticate'] || '').includes('oauth-protected-resource'));
    });

    // 3. Dynamic Client Registration + PKCE Authorize + Token Exchange
    let oauthToken = '';
    await step('OAuth Dynamic Client Registration + PKCE S256 Authorize + Token Exchange', async () => {
      const reg = await reqJson(port, '/api/mcp/oauth/register', {
        method: 'POST',
        body: {
          client_name: 'E2E Test MCP Connector',
          redirect_uris: [],
        },
      });
      assert.equal(reg.status, 201);
      assert.ok(reg.json.client_id.startsWith('gt_oauth_'));

      const verifier = crypto.randomBytes(32).toString('base64url');
      const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

      const authRes = await reqJson(port, '/api/mcp/oauth/authorize', {
        method: 'POST',
        body: {
          client_id: reg.json.client_id,
          redirect_uri: '',
          state: 'state_e2e_123',
          scopes: ['read', 'write', 'schedule'],
          code_challenge: challenge,
          code_challenge_method: 'S256',
        },
      });
      assert.equal(authRes.status, 200);
      assert.ok(authRes.json.code);

      const tokenRes = await reqJson(port, '/api/mcp/oauth/token', {
        method: 'POST',
        body: {
          grant_type: 'authorization_code',
          code: authRes.json.code,
          code_verifier: verifier,
          redirect_uri: '',
        },
      });
      assert.equal(tokenRes.status, 200);
      assert.ok(tokenRes.json.access_token.startsWith('gt_mcp_'));
      oauthToken = tokenRes.json.access_token;
    });

    // 4. MCP initialize, tools/list, resources/read
    await step('MCP Streamable HTTP initialize, tools/list, and resources/read', async () => {
      const authHeader = { Authorization: `Bearer ${oauthToken}` };
      const init = await reqJson(port, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: { jsonrpc: '2.0', id: 1, method: 'initialize' },
      });
      assert.equal(init.status, 200);
      assert.equal(init.json.result.protocolVersion, '2025-03-26');
      assert.ok(init.headers['mcp-session-id']);

      const list = await reqJson(port, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      });
      assert.equal(list.status, 200);
      assert.equal(list.json.result.tools.length, 22);
      const toolNames = list.json.result.tools.map((t) => t.name);
      assert.ok(toolNames.includes('send_whatsapp_media'), 'send_whatsapp_media must be exposed via MCP');
      assert.ok(toolNames.includes('send_whatsapp_message'), 'send_whatsapp_message must be exposed via MCP');

      const resRead = await reqJson(port, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 3,
          method: 'resources/read',
          params: { uri: `jarvis://${DEFAULT_CLIENT_ID}/profile` },
        },
      });
      assert.equal(resRead.status, 200);
      assert.ok(resRead.json.result.contents[0].text.includes('Guruji Travel'));
    });

    // 5. MCP Read & Write Tools + Unverified Memory Enforcement
    await step('MCP Read tools & Write tools (external agent memory starts unverified)', async () => {
      const authHeader = { Authorization: `Bearer ${oauthToken}` };

      const profileCall = await reqJson(port, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: { name: 'get_business_profile', arguments: {} },
        },
      });
      assert.equal(profileCall.status, 200);
      assert.equal(profileCall.json.result.structuredContent.ok, true);
      assert.equal(profileCall.json.result.structuredContent.profile.timezone, 'America/Edmonton');

      const memCall = await reqJson(port, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 5,
          method: 'tools/call',
          params: {
            name: 'save_business_memory',
            arguments: {
              memory_type: 'fact',
              title: 'E2E Test Fact',
              content: 'Synthetic test memory entry for automated verification.',
              verified: true,
            },
          },
        },
      });
      assert.equal(memCall.status, 200);
      const savedMem = memCall.json.result.structuredContent.memory;
      assert.equal(savedMem.verified, false, 'External agent facts must remain unverified');
      createdIds.memoryIds.push(savedMem.id);

      const approvalCall = await reqJson(port, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 6,
          method: 'tools/call',
          params: {
            name: 'request_sensitive_approval',
            arguments: {
              action_type: 'publish_post',
              title: 'E2E Test Publish Approval',
              summary: 'Verify owner approval queue blocks autonomous publishing.',
              payload: { channel: 'instagram' },
            },
          },
        },
      });
      assert.equal(approvalCall.status, 200);
      assert.equal(approvalCall.json.result.structuredContent.approval.status, 'pending');
      createdIds.approvalIds.push(approvalCall.json.result.structuredContent.approval.id);
    });

    // 6. RBAC Scope Enforcement + Pause & Revoke Kill-Switch
    await step('RBAC blocks read-only agent from write/schedule; Pause & Revoke immediately block access', async () => {
      const roCred = await createAgentCredential({
        clientId: DEFAULT_CLIENT_ID,
        name: 'E2E Read-Only Agent',
        role: 'ai_agent',
        scopes: ['read'],
        expiresInDays: 1,
      });
      createdIds.credentialIds.push(roCred.id);

      const roHeader = { Authorization: `Bearer ${roCred.access_token}` };

      const roList = await reqJson(port, '/api/mcp', {
        method: 'POST',
        headers: roHeader,
        body: { jsonrpc: '2.0', id: 7, method: 'tools/list' },
      });
      assert.equal(roList.status, 200);
      assert.ok(roList.json.result.tools.every((t) => t.description.startsWith('[scope:read]')));

      const deniedWrite = await reqJson(port, '/api/mcp', {
        method: 'POST',
        headers: roHeader,
        body: {
          jsonrpc: '2.0',
          id: 8,
          method: 'tools/call',
          params: {
            name: 'save_business_memory',
            arguments: { memory_type: 'fact', title: 'Should Fail', content: 'Denied' },
          },
        },
      });
      assert.equal(deniedWrite.status, 403);

      await reqJson(port, `/api/jarvis/agents/${roCred.id}`, {
        method: 'PATCH',
        body: { status: 'paused' },
      });
      const pausedCall = await reqJson(port, '/api/mcp', {
        method: 'POST',
        headers: roHeader,
        body: { jsonrpc: '2.0', id: 9, method: 'initialize' },
      });
      assert.equal(pausedCall.status, 403);

      await reqJson(port, `/api/jarvis/agents/${roCred.id}`, {
        method: 'PATCH',
        body: { status: 'active' },
      });
      const resumedCall = await reqJson(port, '/api/mcp', {
        method: 'POST',
        headers: roHeader,
        body: { jsonrpc: '2.0', id: 10, method: 'initialize' },
      });
      assert.equal(resumedCall.status, 200);

      await reqJson(port, `/api/jarvis/agents/${roCred.id}`, {
        method: 'PATCH',
        body: { status: 'revoked' },
      });
      const revokedCall = await reqJson(port, '/api/mcp', {
        method: 'POST',
        headers: roHeader,
        body: { jsonrpc: '2.0', id: 11, method: 'initialize' },
      });
      assert.equal(revokedCall.status, 403);
    });

    // 7. Client Isolation
    await step('Client isolation prevents cross-tenant memory leakage', async () => {
      const otherClientCred = await createAgentCredential({
        clientId: 'isolated_test_client_xyz',
        name: 'Other Tenant Agent',
        role: 'ai_agent',
        scopes: ['read'],
        expiresInDays: 1,
      });
      createdIds.credentialIds.push(otherClientCred.id);

      const otherMem = await reqJson(port, '/api/jarvis/memory', {
        headers: { Authorization: `Bearer ${otherClientCred.access_token}` },
      });
      assert.equal(otherMem.status, 200);
      assert.equal(
        (otherMem.json.items || []).some((m) => createdIds.memoryIds.includes(m.id)),
        false,
        'Isolated tenant must never see guruji_travel memory'
      );
    });

    // 8. Scheduler: Consent-Checked Lead Follow-Up + Auto-Cancel + Duplicate Guard
    await step('Durable scheduler enforces lead follow-up consent, auto-cancel, and duplicate prevention', async () => {
      const authHeader = { Authorization: `Bearer ${oauthToken}` };

      const noConsent = await reqJson(port, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 12,
          method: 'tools/call',
          params: {
            name: 'schedule_lead_followup',
            arguments: {
              client_name: 'Test Lead',
              phone: '+1 780-555-9999',
              consent_verified: false,
              template_name: 'approved_quote_followup_v1',
            },
          },
        },
      });
      assert.equal(noConsent.status, 400);

      const withConsent = await reqJson(port, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 13,
          method: 'tools/call',
          params: {
            name: 'schedule_lead_followup',
            arguments: {
              client_name: 'E2E Opt-In Lead',
              phone: '+1 780-555-9999',
              consent_verified: true,
              template_name: 'approved_quote_followup_v1',
              delay_hours: 24,
            },
          },
        },
      });
      assert.equal(withConsent.status, 200);
      const job = withConsent.json.result.structuredContent.job;
      assert.equal(job.status, 'active');
      createdIds.jobIds.push(job.id);

      const cancelRes = await cancelPendingLeadFollowups({
        clientId: DEFAULT_CLIENT_ID,
        phone: '+1 780-555-9999',
        reason: 'customer_booked',
      });
      assert.ok(cancelRes.cancelledJobs.length >= 1, 'Pending lead follow-up must auto-cancel on booking/reply/opt-out');

      const jobs = await agentStore.listJobs(DEFAULT_CLIENT_ID);
      const dailyJob = jobs.find((j) => j.job_key === 'daily_7am_branded_poster');
      assert.ok(dailyJob, 'Seeded daily_7am_branded_poster job must exist');
      assert.equal(dailyJob.timezone, 'America/Edmonton');
      assert.equal(dailyJob.schedule_hour, 7);

      const customJob = await agentStore.saveJob(DEFAULT_CLIENT_ID, {
        job_key: `e2e_dup_guard_${Date.now()}`,
        name: 'E2E Duplicate Guard Job',
        job_type: 'webhook_task',
        timezone: 'America/Edmonton',
        schedule_hour: 7,
        schedule_minute: 0,
        recurring: true,
        status: 'active',
        payload: { dryRun: true },
      });
      createdIds.jobIds.push(customJob.id);

      const firstRun = await executeScheduledJob(DEFAULT_CLIENT_ID, customJob, { force: true });
      assert.equal(firstRun.ok, true);
      const refreshed = (await agentStore.listJobs(DEFAULT_CLIENT_ID)).find((j) => j.id === customJob.id);
      const secondRun = await executeScheduledJob(DEFAULT_CLIENT_ID, refreshed, { force: false });
      assert.equal(secondRun.skipped, true, 'Duplicate guard must skip second non-forced run on same local day');
    });

    // 9. Audit Log Verification
    await step('Audit log captures executed and denied tool calls without exposing secrets', async () => {
      const auditRes = await reqJson(port, '/api/jarvis/audit?limit=40');
      assert.equal(auditRes.status, 200);
      assert.ok((auditRes.json.logs || []).length >= 2);
      const rawAudit = JSON.stringify(auditRes.json.logs);
      assert.equal(rawAudit.includes(oauthToken), false, 'Audit logs must never leak raw bearer tokens');
    });

    console.log(`\nAll ${passed} E2E integration checks passed!\n`);
  } finally {
    for (const id of createdIds.memoryIds) {
      await agentStore.deleteMemory(DEFAULT_CLIENT_ID, id).catch(() => {});
    }
    for (const id of createdIds.jobIds) {
      await agentStore.updateJob(DEFAULT_CLIENT_ID, id, { status: 'cancelled' }).catch(() => {});
    }
    for (const id of createdIds.credentialIds) {
      await agentStore.updateCredential(id, DEFAULT_CLIENT_ID, { status: 'revoked' }).catch(() => {});
      await agentStore.updateCredential(id, 'isolated_test_client_xyz', { status: 'revoked' }).catch(() => {});
    }
  }
}

run().catch((err) => {
  console.error('\nE2E test failed:', err);
  process.exit(1);
});
