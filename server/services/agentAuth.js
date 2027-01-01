import crypto from 'crypto';
import { agentStore, DEFAULT_CLIENT_ID } from './agentStore.js';

// In-memory short-lived OAuth authorization codes (5 min TTL) + PKCE verification
const oauthAuthCodes = new Map();

export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

export function generateOpaqueToken(prefix = 'gt_mcp_') {
  return `${prefix}${crypto.randomBytes(24).toString('base64url')}`;
}

export async function createAgentCredential({
  clientId = DEFAULT_CLIENT_ID,
  name = 'ChatGPT / OpenAI Agent',
  role = 'ai_agent',
  scopes = ['read', 'write', 'schedule'],
  expiresInDays = 90,
}) {
  const allowedScopes = new Set(['read', 'write', 'schedule']);
  const cleanScopes = Array.from(new Set((scopes || ['read']).filter((s) => allowedScopes.has(s))));
  if (cleanScopes.length === 0) cleanScopes.push('read');

  const rawAccessToken = generateOpaqueToken('gt_mcp_');
  const rawRefreshToken = generateOpaqueToken('gt_ref_');
  const oauthClientId = `gt_client_${crypto.randomBytes(6).toString('hex')}`;
  const expiresAt = new Date(Date.now() + Number(expiresInDays || 90) * 86400000).toISOString();

  const saved = await agentStore.saveCredential({
    client_id: clientId,
    name,
    role,
    oauth_client_id: oauthClientId,
    token_hash: hashToken(rawAccessToken),
    refresh_token_hash: hashToken(rawRefreshToken),
    scopes: cleanScopes,
    status: 'active',
    expires_at: expiresAt,
  });

  await agentStore.appendAuditLog({
    clientId,
    actor: 'owner_dashboard',
    actorRole: 'owner',
    channel: 'dashboard',
    toolName: 'create_agent_credential',
    scopeRequired: 'admin',
    status: 'executed',
    summary: `Created ${role} credential "${name}" with scopes [${cleanScopes.join(', ')}]`,
    requestMeta: { credentialId: saved.id, oauthClientId, scopes: cleanScopes },
  });

  return {
    id: saved.id,
    client_id: saved.client_id,
    name: saved.name,
    role: saved.role,
    oauth_client_id: saved.oauth_client_id,
    scopes: saved.scopes,
    status: saved.status,
    expires_at: saved.expires_at,
    // Shown ONCE at creation time — never stored in plaintext
    access_token: rawAccessToken,
    refresh_token: rawRefreshToken,
  };
}

export function issueOAuthAuthCode({
  clientId = DEFAULT_CLIENT_ID,
  oauthClientId,
  redirectUri,
  scopes = ['read', 'write', 'schedule'],
  codeChallenge = '',
  codeChallengeMethod = 'S256',
}) {
  const code = generateOpaqueToken('gt_code_');
  oauthAuthCodes.set(code, {
    clientId,
    oauthClientId,
    redirectUri,
    scopes,
    codeChallenge,
    codeChallengeMethod,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });
  return code;
}

export async function exchangeOAuthCode({ code, codeVerifier = '', redirectUri = '' }) {
  const entry = oauthAuthCodes.get(code);
  if (!entry || entry.expiresAt < Date.now()) {
    oauthAuthCodes.delete(code);
    throw new Error('Authorization code is invalid or expired.');
  }
  oauthAuthCodes.delete(code);

  if (entry.redirectUri !== redirectUri) {
    throw new Error('redirect_uri mismatch.');
  }

  if (!entry.codeChallenge || entry.codeChallengeMethod !== 'S256') {
    throw new Error('PKCE S256 code_challenge is required.');
  }
  const computed = crypto.createHash('sha256').update(String(codeVerifier || '')).digest('base64url');
  const bufA = Buffer.from(computed, 'utf8');
  const bufB = Buffer.from(entry.codeChallenge, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    throw new Error('PKCE code_verifier verification failed.');
  }

  const cred = await createAgentCredential({
    clientId: entry.clientId,
    name: `OAuth MCP Client (${entry.oauthClientId.slice(0, 14)})`,
    role: 'mcp_connector',
    scopes: entry.scopes,
    expiresInDays: 30,
  });

  return {
    access_token: cred.access_token,
    refresh_token: cred.refresh_token,
    token_type: 'Bearer',
    expires_in: 30 * 86400,
    scope: cred.scopes.join(' '),
  };
}

export async function authenticateAgentRequest(req) {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const apiKeyHeader = String(req.headers['x-jarvis-agent-key'] || '').trim();
  const rawToken = bearer || apiKeyHeader;

  if (!rawToken) {
    return { ok: false, status: 401, error: 'Missing Bearer OAuth access token.' };
  }

  // Optional static env bootstrap token for server-to-server cron/runtime (timing-safe)
  const envCronSecret = (process.env.CRON_SECRET || '').trim();
  if (envCronSecret) {
    const bufA = Buffer.from(rawToken, 'utf8');
    const bufB = Buffer.from(envCronSecret, 'utf8');
    if (bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB)) {
      return {
        ok: true,
        principal: {
          id: 'vercel_cron_scheduler',
          client_id: DEFAULT_CLIENT_ID,
          name: 'Vercel Durable Scheduler',
          role: 'jarvis_runtime',
          scopes: ['read', 'write', 'schedule'],
          status: 'active',
        },
      };
    }
  }

  const cred = await agentStore.findCredentialByTokenHash(hashToken(rawToken));
  if (!cred) {
    return { ok: false, status: 401, error: 'Invalid or unknown AI Agent access token.' };
  }
  if (cred.status === 'revoked') {
    return { ok: false, status: 403, error: 'AI Agent access has been revoked by the owner.' };
  }
  if (cred.status === 'paused') {
    return { ok: false, status: 403, error: 'AI Agent access is currently paused by the owner.' };
  }
  if (cred.expires_at && new Date(cred.expires_at).getTime() < Date.now()) {
    return { ok: false, status: 401, error: 'AI Agent access token has expired.' };
  }

  // Update last_used_at asynchronously (non-blocking)
  void agentStore.updateCredential(cred.id, cred.client_id, { last_used_at: new Date().toISOString() }).catch(() => {});

  return { ok: true, principal: cred };
}

export function hasScope(principal, requiredScope) {
  if (!principal) return false;
  const scopes = Array.isArray(principal.scopes) ? principal.scopes : [];
  if (scopes.includes('*')) return true;
  return scopes.includes(requiredScope);
}
