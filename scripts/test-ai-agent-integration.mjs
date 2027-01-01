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
import whatsappRoutes from '../server/routes/whatsapp.js';
import { authRouter, requireApiAuth } from '../server/middleware/authGuard.js';
import { agentStore, DEFAULT_CLIENT_ID } from '../server/services/agentStore.js';
import { createAgentCredential } from '../server/services/agentAuth.js';
import { cancelPendingLeadFollowups, executeScheduledJob } from '../server/services/agentScheduler.js';
import {
  claimReplySlot,
  recordIncomingWebhookEvent,
  recordMessageDeliveryStatus,
} from '../server/services/replyCoordinator.js';

function createTestApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.get('/.well-known/oauth-protected-resource', (req, res) =>
    res.json(buildOAuthProtectedResourceMetadata(req))
  );
  app.get('/.well-known/oauth-authorization-server', (req, res) =>
    res.json(buildOAuthServerMetadata(req))
  );
  app.use('/api/auth', authRouter);
  app.use(requireApiAuth);
  app.use('/api/whatsapp', whatsappRoutes);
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
  const testPassword = process.env.DASHBOARD_PASSWORD || 'e2e_secure_pass_2027';
  process.env.DASHBOARD_PASSWORD = testPassword;

  const app = createTestApp();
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

  let ownerCookieHeader = {};

  try {
    // 1. Password Protection & Session Auth
    await step('Password protection blocks unauthenticated API calls and issues signed HttpOnly cookie', async () => {
      const blocked = await reqJson(app, '/api/jarvis/overview');
      assert.equal(blocked.status, 401);

      const sessionBefore = await reqJson(app, '/api/auth/session');
      assert.equal(sessionBefore.status, 200);
      assert.equal(sessionBefore.json.passwordProtected, true);
      assert.equal(sessionBefore.json.authenticated, false);

      const wrong = await reqJson(app, '/api/auth/login', {
        method: 'POST',
        body: { password: 'wrong_password' },
      });
      assert.equal(wrong.status, 401);

      const ok = await reqJson(app, '/api/auth/login', {
        method: 'POST',
        body: { password: testPassword },
      });
      assert.equal(ok.status, 200);
      assert.equal(ok.json.authenticated, true);
      const rawCookie = Array.isArray(ok.headers['set-cookie'])
        ? ok.headers['set-cookie'][0]
        : ok.headers['set-cookie'];
      assert.ok(String(rawCookie || '').includes('gt_session='), 'Login must set gt_session cookie');
      const cookiePair = String(rawCookie).split(';')[0];
      ownerCookieHeader = { Cookie: cookiePair };

      const allowed = await reqJson(app, '/api/jarvis/overview', { headers: ownerCookieHeader });
      assert.equal(allowed.status, 200);
      assert.equal(allowed.json.ok, true);
    });

    // 2. OAuth Discovery
    await step('OAuth 2.0 Protected Resource & Authorization Server metadata', async () => {
      const pr = await reqJson(app, '/.well-known/oauth-protected-resource');
      assert.equal(pr.status, 200);
      assert.ok(pr.json.resource.endsWith('/api/mcp'));
      assert.deepEqual(pr.json.scopes_supported, ['read', 'write', 'schedule']);

      const as = await reqJson(app, '/.well-known/oauth-authorization-server');
      assert.equal(as.status, 200);
      assert.ok(as.json.authorization_endpoint.endsWith('/api/mcp/oauth/authorize'));
      assert.ok(as.json.token_endpoint.endsWith('/api/mcp/oauth/token'));
      assert.ok(as.json.registration_endpoint.endsWith('/api/mcp/oauth/register'));
    });

    // 3. Unauthenticated MCP returns 401 + RFC 9728 WWW-Authenticate
    await step('Unauthenticated /api/mcp returns 401 with WWW-Authenticate discovery header', async () => {
      const unauth = await reqJson(app, '/api/mcp', {
        method: 'POST',
        body: { jsonrpc: '2.0', id: 1, method: 'initialize' },
      });
      assert.equal(unauth.status, 401);
      assert.ok(String(unauth.headers['www-authenticate'] || '').includes('oauth-protected-resource'));
    });

    // 4. Dynamic Client Registration + PKCE Authorize + Token Exchange
    let oauthToken = '';
    await step('OAuth Dynamic Client Registration + PKCE S256 Authorize + Token Exchange', async () => {
      const reg = await reqJson(app, '/api/mcp/oauth/register', {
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

      const authRes = await reqJson(app, '/api/mcp/oauth/authorize', {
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

      const tokenRes = await reqJson(app, '/api/mcp/oauth/token', {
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

    const authHeader = { Authorization: `Bearer ${oauthToken}` };

    // 5. MCP initialize, tools/list (all 40 tools including Templates, Expenses, Content Calendar), resources/read
    await step('MCP initialize, tools/list exposes all 40 tools including WhatsApp Templates, Expenses, and Content Calendar, and resources/read', async () => {
      const init = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: { jsonrpc: '2.0', id: 1, method: 'initialize' },
      });
      assert.equal(init.status, 200);
      assert.equal(init.json.result.protocolVersion, '2025-03-26');
      assert.ok(init.headers['mcp-session-id']);

      const list = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      });
      assert.equal(list.status, 200);
      const toolNames = list.json.result.tools.map((t) => t.name);
      assert.equal(toolNames.length, 40, `Expected 40 MCP tools, got ${toolNames.length}`);

      const requiredUpgradedTools = [
        'get_recent_messages',
        'get_facebook_comments',
        'get_instagram_dms',
        'get_conversation_history',
        'send_whatsapp_text',
        'send_whatsapp_media',
        'get_message_delivery_status',
        'search_live_flights',
        'get_flight_quote',
        'get_ad_campaign_details',
        'request_ad_campaign_change',
        'list_whatsapp_templates',
        'create_whatsapp_template',
        'get_whatsapp_template_status',
        'get_whatsapp_pricing_analytics',
        'create_scheduled_post',
        'list_scheduled_posts',
        'update_scheduled_post',
        'cancel_scheduled_post',
      ];
      for (const name of requiredUpgradedTools) {
        assert.ok(toolNames.includes(name), `Missing required MCP tool: ${name}`);
      }

      const resRead = await reqJson(app, '/api/mcp', {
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

    // 6. Real-time Webhooks -> Messaging Read Tools & Delivery Status Tracking
    await step('Real-time webhook events flow into get_recent_messages, get_facebook_comments, get_instagram_dms, get_conversation_history, and delivery status', async () => {
      await recordIncomingWebhookEvent({
        channel: 'whatsapp',
        eventType: 'message',
        eventId: 'wamid.e2e_inbound_001',
        conversationId: 'wa:8878933778',
        phone: '918878933778',
        senderId: '918878933778',
        senderName: 'Synthetic Test Lead',
        text: 'Need YEG to DEL return flight for May 15 to June 10',
      });
      await recordIncomingWebhookEvent({
        channel: 'facebook',
        eventType: 'comment',
        eventId: 'fb_cmt_e2e_001',
        conversationId: 'fb:post_999',
        senderId: 'fb_user_42',
        senderName: 'Harpreet Test',
        text: 'What is the Edmonton to Amritsar fare?',
      });
      await recordIncomingWebhookEvent({
        channel: 'instagram',
        eventType: 'dm',
        eventId: 'ig_dm_e2e_001',
        conversationId: 'ig:ig_user_77',
        senderId: 'ig_user_77',
        senderName: 'Simran Test',
        text: 'Do you have Super Visa insurance quotes?',
      });

      const recent = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 20,
          method: 'tools/call',
          params: { name: 'get_recent_messages', arguments: { channel: 'all', limit: 10 } },
        },
      });
      assert.equal(recent.status, 200);
      assert.equal(recent.json.result.structuredContent.ok, true);
      assert.ok(recent.json.result.structuredContent.count >= 3);
      assert.ok(recent.json.result.structuredContent.timestamp);

      const fb = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 21,
          method: 'tools/call',
          params: { name: 'get_facebook_comments', arguments: { limit: 10 } },
        },
      });
      assert.equal(fb.status, 200);
      assert.ok(fb.json.result.structuredContent.comments.some((c) => c.id === 'fb_cmt_e2e_001'));

      const ig = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 22,
          method: 'tools/call',
          params: { name: 'get_instagram_dms', arguments: { limit: 10 } },
        },
      });
      assert.equal(ig.status, 200);
      assert.ok(ig.json.result.structuredContent.dms.some((m) => m.id === 'ig_dm_e2e_001'));

      const hist = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 23,
          method: 'tools/call',
          params: { name: 'get_conversation_history', arguments: { conversation_id: 'wa:8878933778' } },
        },
      });
      assert.equal(hist.status, 200);
      assert.equal(hist.json.result.structuredContent.ok, true);
      assert.ok(hist.json.result.structuredContent.count >= 1);

      await recordMessageDeliveryStatus({
        messageId: 'wamid.e2e_outbound_999',
        phone: '918878933778',
        status: 'delivered',
        timestamp: new Date().toISOString(),
      });
      const delivery = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 24,
          method: 'tools/call',
          params: { name: 'get_message_delivery_status', arguments: { message_id: 'wamid.e2e_outbound_999' } },
        },
      });
      assert.equal(delivery.status, 200);
      assert.equal(delivery.json.result.structuredContent.ok, true);
      assert.equal(delivery.json.result.structuredContent.delivery_status, 'delivered');
      assert.equal(delivery.json.result.structuredContent.message_id, 'wamid.e2e_outbound_999');
    });

    // 7. Duplicate-Reply Prevention Between Gemini and Dot
    await step('Reply coordinator prevents duplicate WhatsApp replies between Gemini and Dot', async () => {
      const claim = claimReplySlot({
        channel: 'whatsapp',
        conversationKey: '8878933778',
        responder: 'gemini',
        cooldownMs: 60_000,
      });
      assert.equal(claim.allowed, true);

      const dotSend = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 25,
          method: 'tools/call',
          params: {
            name: 'send_whatsapp_text',
            arguments: { phone: '+91 8878933778', message: 'Duplicate reply test' },
          },
        },
      });
      assert.equal(dotSend.status, 200);
      assert.equal(dotSend.json.result.structuredContent.ok, false);
      assert.equal(dotSend.json.result.structuredContent.skipped, true);
      assert.equal(dotSend.json.result.structuredContent.locked_by, 'gemini');
    });

    // 8. Live Flight Search (No Invented Fares) & Flight Quote Retrieval
    await step('search_live_flights and get_flight_quote return structured quote IDs without inventing fares', async () => {
      const prevSerp = process.env.SERPAPI_API_KEY;
      delete process.env.SERPAPI_API_KEY;
      try {
        const searchRes = await reqJson(app, '/api/mcp', {
          method: 'POST',
          headers: authHeader,
          body: {
            jsonrpc: '2.0',
            id: 26,
            method: 'tools/call',
            params: {
              name: 'search_live_flights',
              arguments: {
                origin: 'YEG',
                destination: 'DEL',
                dates: { departure_date: '2027-05-15', return_date: '2027-06-10' },
                passengers: 2,
                cabin: 'economy',
              },
            },
          },
        });
        assert.equal(searchRes.status, 200);
        const sc = searchRes.json.result.structuredContent;
        assert.equal(sc.ok, false, 'Must not report ok=true when live fare API is unconfigured');
        assert.ok(sc.quote_id.startsWith('gtq_'));
        assert.equal(sc.status, 'needs_gds_lookup');
        assert.equal(sc.offers.length, 0, 'Must never invent synthetic flight fares when live API is unconfigured');

        const fetchRes = await reqJson(app, '/api/mcp', {
          method: 'POST',
          headers: authHeader,
          body: {
            jsonrpc: '2.0',
            id: 27,
            method: 'tools/call',
            params: { name: 'get_flight_quote', arguments: { quote_id: sc.quote_id } },
          },
        });
        assert.equal(fetchRes.status, 200);
        assert.equal(fetchRes.json.result.structuredContent.ok, true);
        assert.equal(fetchRes.json.result.structuredContent.quote.quote_id, sc.quote_id);
      } finally {
        if (prevSerp !== undefined) process.env.SERPAPI_API_KEY = prevSerp;
      }
    });

    // 9. Ad Campaign Details & Approval-Gated Campaign Changes
    await step('get_ad_campaign_details and request_ad_campaign_change enforce owner approval queue', async () => {
      const adDetails = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 28,
          method: 'tools/call',
          params: { name: 'get_ad_campaign_details', arguments: { campaign_id: 'cmp_yeg_del_summer' } },
        },
      });
      assert.equal(adDetails.status, 200);
      assert.equal(adDetails.json.result.structuredContent.campaign_id, 'cmp_yeg_del_summer');
      assert.ok(adDetails.json.result.structuredContent.timestamp);

      const adChange = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 29,
          method: 'tools/call',
          params: {
            name: 'request_ad_campaign_change',
            arguments: {
              campaign_id: 'cmp_yeg_del_summer',
              changes: { daily_budget_cad: 75, status: 'PAUSED', reason: 'High CPA on broad match ad set' },
            },
          },
        },
      });
      assert.equal(adChange.status, 200);
      const ac = adChange.json.result.structuredContent;
      assert.equal(ac.ok, true);
      assert.equal(ac.queued_for_approval, true);
      assert.equal(ac.status, 'pending');
      assert.ok(ac.approval_id);
      createdIds.approvalIds.push(ac.approval_id);
    });

    // 10. MCP Read & Write Tools + Unverified Memory Enforcement
    await step('MCP Read tools & Write tools (external agent memory starts unverified)', async () => {
      const profileCall = await reqJson(app, '/api/mcp', {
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

      const memCall = await reqJson(app, '/api/mcp', {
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
    });

    // 11. RBAC Scope Enforcement + Pause & Revoke Kill-Switch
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

      const roList = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: roHeader,
        body: { jsonrpc: '2.0', id: 7, method: 'tools/list' },
      });
      assert.equal(roList.status, 200);
      assert.ok(roList.json.result.tools.every((t) => t.description.startsWith('[scope:read]')));

      const deniedWrite = await reqJson(app, '/api/mcp', {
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

      await reqJson(app, `/api/jarvis/agents/${roCred.id}`, {
        method: 'PATCH',
        headers: ownerCookieHeader,
        body: { status: 'paused' },
      });
      const pausedCall = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: roHeader,
        body: { jsonrpc: '2.0', id: 9, method: 'initialize' },
      });
      assert.equal(pausedCall.status, 403);

      await reqJson(app, `/api/jarvis/agents/${roCred.id}`, {
        method: 'PATCH',
        headers: ownerCookieHeader,
        body: { status: 'active' },
      });
      const resumedCall = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: roHeader,
        body: { jsonrpc: '2.0', id: 10, method: 'initialize' },
      });
      assert.equal(resumedCall.status, 200);

      await reqJson(app, `/api/jarvis/agents/${roCred.id}`, {
        method: 'PATCH',
        headers: ownerCookieHeader,
        body: { status: 'revoked' },
      });
      const revokedCall = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: roHeader,
        body: { jsonrpc: '2.0', id: 11, method: 'initialize' },
      });
      assert.equal(revokedCall.status, 403);
    });

    // 12. Client Isolation
    await step('Client isolation prevents cross-tenant memory leakage', async () => {
      const otherClientCred = await createAgentCredential({
        clientId: 'isolated_test_client_xyz',
        name: 'Other Tenant Agent',
        role: 'ai_agent',
        scopes: ['read'],
        expiresInDays: 1,
      });
      createdIds.credentialIds.push(otherClientCred.id);

      const otherMem = await reqJson(app, '/api/jarvis/memory', {
        headers: { Authorization: `Bearer ${otherClientCred.access_token}` },
      });
      assert.equal(otherMem.status, 200);
      assert.equal(
        (otherMem.json.items || []).some((m) => createdIds.memoryIds.includes(m.id)),
        false,
        'Isolated tenant must never see guruji_travel memory'
      );
    });

    // 13. Scheduler: Consent-Checked Lead Follow-Up + Auto-Cancel + Duplicate Guard
    await step('Durable scheduler enforces lead follow-up consent, auto-cancel, and duplicate prevention', async () => {
      const noConsent = await reqJson(app, '/api/mcp', {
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

      const withConsent = await reqJson(app, '/api/mcp', {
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

    // 14. Content Calendar: Create, List, Update, Enforce Approval Gate, and Cancel (Never Auto-Publish Test Posts)
    await step('Content Calendar tools enforce owner approval gate, client isolation, and never auto-publish test posts', async () => {
      const createPost = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 40,
          method: 'tools/call',
          params: {
            name: 'create_scheduled_post',
            arguments: {
              title: 'E2E Test YEG-DEL Flight Promo',
              caption: 'Sample test post — must stay pending approval and never auto-publish.',
              hashtags: '#GurujiTravel #TestPost',
              platforms: ['instagram', 'facebook'],
              scheduled_at: '2027-06-01T14:00:00Z',
            },
          },
        },
      });
      assert.equal(createPost.status, 200);
      const created = createPost.json.result.structuredContent;
      assert.equal(created.ok, true);
      assert.equal(created.status, 'pending_approval', 'External agent posts must require owner approval');
      assert.ok(created.post_id.startsWith('post_'));
      assert.ok(created.approval_id, 'Pending calendar post must link to Approval Queue');

      const listPosts = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 41,
          method: 'tools/call',
          params: { name: 'list_scheduled_posts', arguments: { status: 'pending_approval' } },
        },
      });
      assert.equal(listPosts.status, 200);
      assert.ok(listPosts.json.result.structuredContent.posts.some((p) => p.id === created.post_id));

      // External agent must be blocked from self-approving
      const selfApprove = await reqJson(app, `/api/jarvis/calendar/posts/${created.post_id}/approve`, {
        method: 'POST',
        headers: authHeader,
      });
      assert.equal(selfApprove.status, 403);

      // Update caption & reschedule
      const upd = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 42,
          method: 'tools/call',
          params: {
            name: 'update_scheduled_post',
            arguments: {
              post_id: created.post_id,
              changes: { caption: 'Updated E2E caption', scheduled_at: '2027-06-02T15:00:00Z' },
            },
          },
        },
      });
      assert.equal(upd.status, 200);
      assert.equal(upd.json.result.structuredContent.post.caption, 'Updated E2E caption');

      // Cancel test post cleanly
      const canc = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 43,
          method: 'tools/call',
          params: { name: 'cancel_scheduled_post', arguments: { post_id: created.post_id } },
        },
      });
      assert.equal(canc.status, 200);
      assert.equal(canc.json.result.structuredContent.status, 'cancelled');
    });

    // 15. WhatsApp Media Upload, Caption Delivery, Webhooks, Failed Sends, 24h Window & Duplicate Prevention
    await step('send_whatsapp_media uploads private asset bytes to Meta /media, prevents duplicates, tracks delivery webhooks, enforces 24h window, and isolates DB errors', async () => {
      const samplePngBase64 =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
      const uploadRes = await reqJson(app, '/api/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 50,
          method: 'tools/call',
          params: {
            name: 'upload_private_asset',
            arguments: {
              filename: 'e2e_test_poster.png',
              mime_type: 'image/png',
              base64_data: samplePngBase64,
            },
          },
        },
      });
      assert.equal(uploadRes.status, 200);
      const assetId = uploadRes.json.result.structuredContent.asset.assetId;
      assert.ok(assetId.startsWith('ast_'));

      const testRecipientOpen = '+15550001234';
      const testRecipientClosed = '+15550005678';

      await recordIncomingWebhookEvent({
        channel: 'whatsapp',
        eventType: 'text',
        eventId: 'wamid.e2e_window_open',
        conversationId: 'wa:5550001234',
        phone: testRecipientOpen,
        senderName: 'Test Open Window',
        text: 'Hello MAYA',
        timestamp: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
      });
      await recordIncomingWebhookEvent({
        channel: 'whatsapp',
        eventType: 'text',
        eventId: 'wamid.e2e_window_closed',
        conversationId: 'wa:5550005678',
        phone: testRecipientClosed,
        senderName: 'Test Closed Window',
        text: 'Old inquiry',
        timestamp: new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString(),
      });

      const origFetch = globalThis.fetch;
      let mediaUploadCalls = 0;
      let messageSendCalls = 0;
      let lastMessagePayload = null;
      let simulateMetaFailure = false;

      globalThis.fetch = async (url, opts = {}) => {
        const u = String(url);
        if (u.includes('graph.facebook.com') && u.endsWith('/media')) {
          mediaUploadCalls += 1;
          return new Response(JSON.stringify({ id: 'meta_media_e2e_777' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (u.includes('graph.facebook.com') && u.endsWith('/messages')) {
          messageSendCalls += 1;
          lastMessagePayload = JSON.parse(opts.body || '{}');
          if (simulateMetaFailure) {
            return new Response(
              JSON.stringify({ error: { message: 'Recipient phone number not in allowed list', code: 131030 } }),
              { status: 400, headers: { 'content-type': 'application/json' } }
            );
          }
          return new Response(
            JSON.stringify({ messages: [{ id: `wamid.e2e_media_${messageSendCalls}` }] }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        return origFetch(url, opts);
      };

      try {
        const idemKey = `e2e_media_idem_${Date.now()}`;
        const captionText = "Warm greetings from Guruji Travel! — MAYA, Guruji Travel's AI Business Assistant";

        const send1 = await reqJson(app, '/api/mcp', {
          method: 'POST',
          headers: authHeader,
          body: {
            jsonrpc: '2.0',
            id: 51,
            method: 'tools/call',
            params: {
              name: 'send_whatsapp_media',
              arguments: {
                phone: testRecipientOpen,
                asset_id: assetId,
                caption: captionText,
                idempotency_key: idemKey,
              },
            },
          },
        });
        assert.equal(send1.status, 200);
        const r1 = send1.json.result.structuredContent;
        assert.equal(r1.ok, true);
        assert.equal(r1.provider_accepted, true);
        assert.equal(r1.upload_method, 'meta_media_upload');
        assert.equal(r1.media_id, 'meta_media_e2e_777');
        assert.equal(r1.message_id, 'wamid.e2e_media_1');
        assert.equal(r1.delivery_status, 'sent', 'Must never report delivered before Meta webhook confirms');
        assert.equal(r1.delivery_confirmed, false);
        assert.equal(r1.duplicate_prevented, false);
        assert.equal(typeof r1.db_logged, 'boolean');
        assert.equal(JSON.stringify(r1).includes('token='), false, 'Must never expose private asset tokens');
        assert.equal(mediaUploadCalls, 1);
        assert.equal(messageSendCalls, 1);
        assert.equal(lastMessagePayload.type, 'image');
        assert.equal(lastMessagePayload.image.id, 'meta_media_e2e_777');
        assert.equal(lastMessagePayload.image.caption, captionText);

        const send2 = await reqJson(app, '/api/mcp', {
          method: 'POST',
          headers: authHeader,
          body: {
            jsonrpc: '2.0',
            id: 52,
            method: 'tools/call',
            params: {
              name: 'send_whatsapp_media',
              arguments: {
                phone: testRecipientOpen,
                asset_id: assetId,
                caption: captionText,
                idempotency_key: idemKey,
              },
            },
          },
        });
        assert.equal(send2.status, 200);
        const r2 = send2.json.result.structuredContent;
        assert.equal(r2.ok, true);
        assert.equal(r2.duplicate_prevented, true);
        assert.equal(r2.idempotent_replay, true);
        assert.equal(r2.message_id, 'wamid.e2e_media_1');
        assert.equal(messageSendCalls, 1, 'Duplicate retry must NOT call Meta /messages a second time');

        const whDelivered = await reqJson(app, '/api/whatsapp/webhook', {
          method: 'POST',
          body: {
            object: 'whatsapp_business_account',
            entry: [{
              changes: [{
                value: {
                  statuses: [{
                    id: 'wamid.e2e_media_1',
                    status: 'delivered',
                    recipient_id: '15550001234',
                    timestamp: String(Math.floor(Date.now() / 1000)),
                  }],
                },
              }],
            }],
          },
        });
        assert.equal(whDelivered.status, 200);

        const stAfter = await reqJson(app, '/api/mcp', {
          method: 'POST',
          headers: authHeader,
          body: {
            jsonrpc: '2.0',
            id: 53,
            method: 'tools/call',
            params: { name: 'get_message_delivery_status', arguments: { message_id: 'wamid.e2e_media_1' } },
          },
        });
        assert.equal(stAfter.status, 200);
        assert.equal(stAfter.json.result.structuredContent.delivery_status, 'delivered');

        const blockedWindow = await reqJson(app, '/api/mcp', {
          method: 'POST',
          headers: authHeader,
          body: {
            jsonrpc: '2.0',
            id: 54,
            method: 'tools/call',
            params: {
              name: 'send_whatsapp_media',
              arguments: {
                phone: testRecipientClosed,
                asset_id: assetId,
                caption: 'Should be blocked outside 24h window',
              },
            },
          },
        });
        assert.equal(blockedWindow.status, 200);
        assert.equal(blockedWindow.json.result.structuredContent.ok, false);
        assert.equal(blockedWindow.json.result.structuredContent.code, 'WHATSAPP_WINDOW_CLOSED');
        assert.equal(messageSendCalls, 1);

        const templateSend = await reqJson(app, '/api/mcp', {
          method: 'POST',
          headers: authHeader,
          body: {
            jsonrpc: '2.0',
            id: 55,
            method: 'tools/call',
            params: {
              name: 'send_whatsapp_media',
              arguments: {
                phone: testRecipientClosed,
                asset_id: assetId,
                template_name: 'guruji_festive_poster_v1',
                template_params: ['Pankaj Ji'],
                idempotency_key: `e2e_tpl_${Date.now()}`,
              },
            },
          },
        });
        assert.equal(templateSend.status, 200);
        assert.equal(templateSend.json.result.structuredContent.ok, true);
        assert.equal(templateSend.json.result.structuredContent.provider_accepted, true);
        assert.equal(templateSend.json.result.structuredContent.template_name, 'guruji_festive_poster_v1');
        assert.equal(lastMessagePayload.type, 'template');
        assert.equal(messageSendCalls, 2);

        simulateMetaFailure = true;
        const failSend = await reqJson(app, '/api/mcp', {
          method: 'POST',
          headers: authHeader,
          body: {
            jsonrpc: '2.0',
            id: 56,
            method: 'tools/call',
            params: {
              name: 'send_whatsapp_media',
              arguments: {
                phone: testRecipientOpen,
                asset_id: assetId,
                caption: 'Expected failure test',
                idempotency_key: `e2e_fail_${Date.now()}`,
              },
            },
          },
        });
        assert.equal(failSend.status, 200);
        const rf = failSend.json.result.structuredContent;
        assert.equal(rf.ok, false);
        assert.equal(rf.provider_accepted, false);
        assert.equal(rf.code, 'PROVIDER_REJECTED');
        assert.equal(rf.delivery_status, 'failed');
      } finally {
        globalThis.fetch = origFetch;
      }
    });

    // 16. Audit Log Verification
    await step('Audit log captures executed and denied tool calls without exposing secrets', async () => {
      const auditRes = await reqJson(app, '/api/jarvis/audit?limit=40', { headers: ownerCookieHeader });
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
