import crypto from 'crypto';
import express from 'express';
import { config } from '../config.js';
import { agentStore, DEFAULT_CLIENT_ID } from '../services/agentStore.js';
import {
  authenticateAgentRequest,
  createAgentCredential,
  exchangeOAuthCode,
  issueOAuthAuthCode,
} from '../services/agentAuth.js';
import { AGENT_TOOL_DEFINITIONS, invokeAgentTool } from '../services/agentTools.js';

const router = express.Router();

const MCP_PROTOCOL_VERSION = '2025-03-26';

export function getPublicOrigin(req) {
  if (config.publicBaseUrl && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(config.publicBaseUrl)) {
    return config.publicBaseUrl.replace(/\/+$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'www.gurujitravel.online';
  return `${proto}://${host}`.replace(/\/+$/, '');
}

export function buildOAuthProtectedResourceMetadata(req) {
  const origin = getPublicOrigin(req);
  return {
    resource: `${origin}/api/mcp`,
    authorization_servers: [origin],
    scopes_supported: ['read', 'write', 'schedule'],
    bearer_methods_supported: ['header'],
    resource_documentation: `${origin}/api/jarvis/overview`,
  };
}

export function buildOAuthServerMetadata(req) {
  const origin = getPublicOrigin(req);
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/mcp/oauth/authorize`,
    token_endpoint: `${origin}/api/mcp/oauth/token`,
    registration_endpoint: `${origin}/api/mcp/oauth/register`,
    revocation_endpoint: `${origin}/api/mcp/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'client_credentials', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: ['read', 'write', 'schedule'],
  };
}

// 1. Dynamic Client Registration (RFC 7591 — used by ChatGPT / OpenAI MCP connectors)
const registeredOAuthClients = new Map();

router.post('/oauth/register', async (req, res) => {
  const clientName = String(req.body?.client_name || 'ChatGPT Remote MCP Client').slice(0, 120);
  const redirectUris = Array.isArray(req.body?.redirect_uris)
    ? req.body.redirect_uris.map((u) => String(u || '').trim()).filter((u) => /^https?:\/\//i.test(u))
    : [];
  const oauthClientId = `gt_oauth_${crypto.randomBytes(8).toString('hex')}`;
  registeredOAuthClients.set(oauthClientId, { redirectUris, clientName, createdAt: Date.now() });
  if (registeredOAuthClients.size > 500) {
    const oldestKey = registeredOAuthClients.keys().next().value;
    if (oldestKey) registeredOAuthClients.delete(oldestKey);
  }
  return res.status(201).json({
    client_id: oauthClientId,
    client_name: clientName,
    redirect_uris: redirectUris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    scope: 'read write schedule',
  });
});

function hasValidOwnerSessionCookie(req) {
  const cookieHeader = String(req.headers.cookie || '');
  const parts = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    parts[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  const token = parts.gt_session;
  if (!token || !token.includes('.')) return false;
  const [encoded, sig] = token.split('.');
  const pwd = String(process.env.DASHBOARD_PASSWORD || process.env.JARVIS_ADMIN_PASSWORD || process.env.ADMIN_PASSWORD || '').trim();
  if (!pwd) return true;
  const seed = process.env.DASHBOARD_AUTH_SECRET || pwd;
  const secret = crypto.createHash('sha256').update(String(seed)).digest('hex');
  const expected = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const bufA = Buffer.from(sig || '', 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) return false;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    return Boolean(payload?.exp && payload.exp >= Date.now());
  } catch {
    return false;
  }
}

function isAllowedRedirectUri(oauthClientId, redirectUri) {
  if (!redirectUri) return true;
  if (!/^https?:\/\//i.test(redirectUri)) return false;
  const registered = registeredOAuthClients.get(oauthClientId);
  if (registered && registered.redirectUris.length > 0) {
    return registered.redirectUris.includes(redirectUri);
  }
  // Allow only trusted OpenAI/ChatGPT callbacks or same-origin when not dynamically registered
  try {
    const parsed = new URL(redirectUri);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'chat.openai.com' ||
      host === 'chatgpt.com' ||
      host === 'platform.openai.com' ||
      host.endsWith('.openai.com') ||
      host.endsWith('.chatgpt.com') ||
      host === 'www.gurujitravel.online' ||
      host === 'gurujitravel.online' ||
      host === 'localhost' ||
      host === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

// 2. OAuth Authorization Consent Screen (GET shows clean consent UI, POST issues PKCE code)
router.get('/oauth/authorize', (req, res) => {
  if (!hasValidOwnerSessionCookie(req)) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(401).send(
      '<!doctype html><html><body style="font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#f5f5f7;"><div style="background:#fff;padding:28px;border-radius:16px;max-width:420px;border:1px solid #e5e5ea;"><h2>Owner Sign-In Required</h2><p style="color:#6e6e73;">Please sign in to the <a href="/">Guruji Travel Dashboard</a> first, then retry authorizing this AI Agent.</p></div></body></html>'
    );
  }
  const clientId = String(req.query.client_id || 'mcp_client');
  const redirectUri = String(req.query.redirect_uri || '');
  if (!isAllowedRedirectUri(clientId, redirectUri)) {
    return res.status(400).json({ error: 'invalid_request', error_description: 'Disallowed redirect_uri.' });
  }
  const state = String(req.query.state || '');
  const scope = String(req.query.scope || 'read write schedule');
  const codeChallenge = String(req.query.code_challenge || '');
  const codeChallengeMethod = String(req.query.code_challenge_method || 'S256');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authorize AI Agent — Guruji Travel JARVIS</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f5f5f7; color: #1d1d1f; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: #fff; border-radius: 16px; max-width: 440px; width: 100%; padding: 28px; box-shadow: 0 12px 32px rgba(0,0,0,0.08); border: 1px solid #e5e5ea; }
    h1 { font-size: 20px; margin: 0 0 8px; }
    p { font-size: 14px; color: #6e6e73; line-height: 1.5; }
    .scopes { background: #f5f5f7; border-radius: 10px; padding: 12px 14px; margin: 16px 0; font-size: 13px; }
    .scopes label { display: flex; align-items: center; gap: 8px; margin: 6px 0; }
    button { width: 100%; background: #1d1d1f; color: #fff; border: none; border-radius: 10px; padding: 12px; font-size: 14px; font-weight: 600; cursor: pointer; }
    button:hover { background: #000; }
    .note { font-size: 12px; color: #86868b; margin-top: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Authorize AI Agent Access</h1>
    <p><strong>${clientId.replace(/[<>&"]/g, '')}</strong> is requesting scoped MCP access to <strong>Guruji Travel</strong> (JARVIS Workspace).</p>
    <form method="POST" action="/api/mcp/oauth/authorize">
      <input type="hidden" name="client_id" value="${clientId.replace(/"/g, '')}" />
      <input type="hidden" name="redirect_uri" value="${redirectUri.replace(/"/g, '')}" />
      <input type="hidden" name="state" value="${state.replace(/"/g, '')}" />
      <input type="hidden" name="code_challenge" value="${codeChallenge.replace(/"/g, '')}" />
      <input type="hidden" name="code_challenge_method" value="${codeChallengeMethod.replace(/"/g, '')}" />
      <div class="scopes">
        <label><input type="checkbox" name="scopes" value="read" checked /> <strong>Read</strong> — Profile, CRM, analytics, memory, schedules</label>
        <label><input type="checkbox" name="scopes" value="write" ${scope.includes('write') ? 'checked' : ''} /> <strong>Write</strong> — Drafts, CRM notes, unverified memory, approval requests</label>
        <label><input type="checkbox" name="scopes" value="schedule" ${scope.includes('schedule') ? 'checked' : ''} /> <strong>Schedule</strong> — Daily poster jobs & consent-checked follow-ups</label>
      </div>
      <button type="submit">Approve & Connect Agent</button>
    </form>
    <p class="note">Publishing, ad spending, and destructive actions always require explicit owner approval in JARVIS Dashboard.</p>
  </div>
</body>
</html>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(html);
});

router.post('/oauth/authorize', express.urlencoded({ extended: true }), (req, res) => {
  if (!hasValidOwnerSessionCookie(req)) {
    return res.status(401).json({ error: 'access_denied', error_description: 'Owner dashboard login required to authorize AI agents.' });
  }
  const oauthClientId = String(req.body?.client_id || 'mcp_client');
  const redirectUri = String(req.body?.redirect_uri || '');
  const state = String(req.body?.state || '');
  const codeChallenge = String(req.body?.code_challenge || '');
  const codeChallengeMethod = String(req.body?.code_challenge_method || 'S256');
  const rawScopes = req.body?.scopes;
  const scopes = Array.isArray(rawScopes) ? rawScopes : rawScopes ? [rawScopes] : ['read'];

  if (!isAllowedRedirectUri(oauthClientId, redirectUri)) {
    return res.status(400).json({ error: 'invalid_request', error_description: 'Disallowed redirect_uri.' });
  }
  if (!codeChallenge || codeChallengeMethod !== 'S256') {
    return res.status(400).json({ error: 'invalid_request', error_description: 'PKCE S256 code_challenge is required.' });
  }

  const code = issueOAuthAuthCode({
    clientId: DEFAULT_CLIENT_ID,
    oauthClientId,
    redirectUri,
    scopes,
    codeChallenge,
    codeChallengeMethod: 'S256',
  });

  if (redirectUri && /^https?:\/\//i.test(redirectUri)) {
    const url = new URL(redirectUri);
    url.searchParams.set('code', code);
    if (state) url.searchParams.set('state', state);
    return res.redirect(302, url.toString());
  }
  return res.json({ ok: true, code, state });
});

// 3. OAuth Token Endpoint (authorization_code with PKCE + client_credentials)
router.post('/oauth/token', express.urlencoded({ extended: true }), async (req, res) => {
  try {
    const grantType = String(req.body?.grant_type || 'authorization_code');
    if (grantType === 'authorization_code') {
      const tokenResponse = await exchangeOAuthCode({
        code: String(req.body?.code || ''),
        codeVerifier: String(req.body?.code_verifier || ''),
        redirectUri: String(req.body?.redirect_uri || ''),
      });
      return res.json(tokenResponse);
    }

    if (grantType === 'client_credentials') {
      return res.status(401).json({
        error: 'unauthorized_client',
        error_description: 'Use authorization_code with PKCE S256 or an owner-issued Bearer API key.',
      });
    }

    return res.status(400).json({ error: 'unsupported_grant_type' });
  } catch (err) {
    return res.status(400).json({ error: 'invalid_grant', error_description: err.message });
  }
});

// 4. OAuth Revocation Endpoint
router.post('/oauth/revoke', express.urlencoded({ extended: true }), async (req, res) => {
  const auth = await authenticateAgentRequest(req);
  if (auth.ok && auth.principal?.id) {
    await agentStore.updateCredential(auth.principal.id, auth.principal.client_id, { status: 'revoked' });
  }
  return res.status(200).json({ revoked: true });
});

// Helper: 401 challenge with RFC 9728 WWW-Authenticate header so ChatGPT auto-discovers OAuth
function sendMcpAuthChallenge(req, res, authResult) {
  const origin = getPublicOrigin(req);
  res.setHeader(
    'WWW-Authenticate',
    `Bearer realm="guruji-jarvis-mcp", resource_metadata="${origin}/.well-known/oauth-protected-resource"`
  );
  return res.status(authResult.status || 401).json({
    jsonrpc: '2.0',
    id: req.body?.id ?? null,
    error: { code: -32001, message: authResult.error || 'Unauthorized' },
  });
}

// 5. Streamable HTTP MCP Endpoint: GET /api/mcp (Discovery / SSE)
router.get('/', async (req, res) => {
  const auth = await authenticateAgentRequest(req);
  if (!auth.ok) return sendMcpAuthChallenge(req, res, auth);

  if (String(req.headers.accept || '').includes('text/event-stream')) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.write(`event: endpoint\ndata: ${JSON.stringify({ endpoint: `${getPublicOrigin(req)}/api/mcp`, protocolVersion: MCP_PROTOCOL_VERSION })}\n\n`);
    return res.end();
  }

  return res.json({
    name: 'guruji-travel-jarvis-mcp',
    version: '1.0.0',
    protocolVersion: MCP_PROTOCOL_VERSION,
    transport: 'streamable-http',
    client_id: auth.principal.client_id,
    role: auth.principal.role,
    scopes: auth.principal.scopes,
    tools_count: AGENT_TOOL_DEFINITIONS.length,
  });
});

// 6. Streamable HTTP MCP Endpoint: POST /api/mcp (JSON-RPC 2.0)
router.post('/', async (req, res) => {
  const auth = await authenticateAgentRequest(req);
  if (!auth.ok) return sendMcpAuthChallenge(req, res, auth);

  const rpc = req.body || {};
  const id = rpc.id ?? null;
  const method = String(rpc.method || '');
  const params = rpc.params || {};
  const principal = auth.principal;

  const sessionId = String(req.headers['mcp-session-id'] || `mcp_${crypto.randomBytes(8).toString('hex')}`);
  res.setHeader('Mcp-Session-Id', sessionId);

  try {
    if (method === 'initialize') {
      return res.json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: {
            name: 'guruji-travel-jarvis-mcp',
            version: '1.0.0',
          },
        },
      });
    }

    if (method === 'notifications/initialized' || method === 'ping') {
      return res.json({ jsonrpc: '2.0', id, result: {} });
    }

    if (method === 'tools/list') {
      // Only expose tools permitted for this agent's scopes (defense in depth)
      const allowedTools = AGENT_TOOL_DEFINITIONS.filter((t) => principal.scopes.includes(t.scope)).map((t) => ({
        name: t.name,
        description: `[scope:${t.scope}] ${t.description}`,
        inputSchema: t.inputSchema,
      }));
      return res.json({
        jsonrpc: '2.0',
        id,
        result: { tools: allowedTools },
      });
    }

    if (method === 'tools/call') {
      const toolName = String(params.name || '');
      const args = params.arguments || {};
      const data = await invokeAgentTool({
        toolName,
        args,
        principal,
        channel: 'mcp',
      });
      return res.json({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          structuredContent: data,
          isError: false,
        },
      });
    }

    if (method === 'resources/list') {
      return res.json({
        jsonrpc: '2.0',
        id,
        result: {
          resources: [
            {
              uri: `jarvis://${principal.client_id}/profile`,
              name: 'Business Profile & Brand Guidelines',
              mimeType: 'application/json',
            },
            {
              uri: `jarvis://${principal.client_id}/memory`,
              name: 'Verified Business Memory',
              mimeType: 'application/json',
            },
          ],
        },
      });
    }

    if (method === 'resources/read') {
      const uri = String(params.uri || '');
      const payload = uri.endsWith('/memory')
        ? await agentStore.listMemory(principal.client_id, { verifiedOnly: true, limit: 30 })
        : await agentStore.getClient(principal.client_id);
      return res.json({
        jsonrpc: '2.0',
        id,
        result: {
          contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(payload, null, 2) }],
        },
      });
    }

    return res.status(400).json({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Unsupported MCP method: ${method}` },
    });
  } catch (err) {
    const code = err.statusCode === 403 ? -32003 : err.statusCode === 404 ? -32601 : -32000;
    return res.status(err.statusCode || 200).json({
      jsonrpc: '2.0',
      id,
      error: { code, message: err.message },
    });
  }
});

// 7. Streamable HTTP Session Teardown
router.delete('/', (_req, res) => {
  return res.status(204).end();
});

export default router;
