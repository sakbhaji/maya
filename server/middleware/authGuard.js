import crypto from 'crypto';
import express from 'express';
import { authenticateAgentRequest } from '../services/agentAuth.js';
import { agentStore, DEFAULT_CLIENT_ID } from '../services/agentStore.js';

const SESSION_COOKIE_NAME = 'gt_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function getDashboardPassword() {
  return String(
    process.env.DASHBOARD_PASSWORD ||
      process.env.JARVIS_ADMIN_PASSWORD ||
      process.env.ADMIN_PASSWORD ||
      ''
  ).trim();
}

function getSigningSecret() {
  const seed =
    process.env.DASHBOARD_AUTH_SECRET ||
    getDashboardPassword() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'guruji-travel-jarvis-session-key';
  return crypto.createHash('sha256').update(String(seed)).digest('hex');
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isPasswordProtectionEnabled() {
  return Boolean(getDashboardPassword());
}

export function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function signOwnerSessionToken({ role = 'owner', clientId = DEFAULT_CLIENT_ID } = {}) {
  const payload = {
    role,
    client_id: clientId,
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOwnerSessionToken(token) {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload?.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function isPublicApiPath(req) {
  const p = String(req.path || req.originalUrl || '').split('?')[0];
  // 1. Auth endpoints
  if (p === '/api/auth/login' || p === '/api/auth/logout' || p === '/api/auth/session') return true;
  // 2. Remote MCP + OAuth endpoints (enforce their own OAuth 2.0 Bearer + RBAC / owner session on /authorize)
  if (p === '/api/mcp' || p.startsWith('/api/mcp/')) return true;
  // 3. Verified external webhooks (exact paths — never exempt /api/webhooks/manychat/send)
  if (p === '/api/whatsapp/webhook' || p === '/api/webhooks/meta' || p === '/api/webhooks/manychat') return true;
  // 4. Public website lead intake form
  if (req.method === 'POST' && p === '/api/leads/website') return true;
  // 5. Plivo voice call webhooks & audio stream (required by Plivo cloud callbacks)
  if (
    p === '/api/calls/answer' ||
    p === '/api/calls/respond' ||
    p === '/api/sainik-calls/answer' ||
    p === '/api/sainik-calls/respond' ||
    (req.method === 'GET' && (p === '/api/sainik-calls/audio' || p === '/api/sainik-calls/audio.mp3'))
  ) {
    return true;
  }
  // 6. Public poster image fetch & invoice PDF fetch (required by Meta WhatsApp / Instagram Graph API servers)
  if (req.method === 'GET' && p.startsWith('/api/posters/')) return true;
  if (req.method === 'GET' && /^\/api\/invoices\/[^/]+\/pdf$/i.test(p)) return true;
  // 7. Token-signed private asset fetch (enforces ?token= inside route)
  if (req.method === 'GET' && p.startsWith('/api/jarvis/assets/')) return true;
  // 8. Durable scheduler cron tick (enforces CRON_SECRET inside route)
  if (p === '/api/jarvis/scheduler/tick') return true;
  // 9. Google OAuth callback
  if (p === '/api/google/callback' || p === '/api/google/oauth/callback') return true;
  return false;
}

/**
 * Global API Security Middleware.
 * Secures every non-public /api/* route with EITHER:
 *  - Valid HttpOnly Owner Session Cookie (issued by password login), OR
 *  - Valid Scoped AI Agent Bearer Token (enforcing active/paused/revoked + scopes + client isolation).
 */
export async function requireApiAuth(req, res, next) {
  if (!String(req.path || '').startsWith('/api')) return next();
  if (isPublicApiPath(req)) return next();

  // 1. Check Bearer / Agent Key first (for external AI agents or automated REST clients)
  // Default-deny external agent tokens outside /api/jarvis and /api/mcp so read-only keys
  // can never mutate owner-only routes (bookings, leads, gmail, ads, whatsapp, self-heal, etc.).
  const hasAgentHeader = Boolean(req.headers.authorization || req.headers['x-jarvis-agent-key']);
  if (hasAgentHeader) {
    const auth = await authenticateAgentRequest(req);
    if (!auth.ok) {
      return res.status(auth.status || 401).json({
        ok: false,
        error: auth.error || 'Unauthorized AI Agent credentials.',
      });
    }
    const reqPath = String(req.path || req.originalUrl || '').split('?')[0];
    const isAgentAllowedRoute =
      reqPath === '/api/jarvis' ||
      reqPath.startsWith('/api/jarvis/') ||
      reqPath === '/api/mcp' ||
      reqPath.startsWith('/api/mcp/');
    if (!isAgentAllowedRoute) {
      return res.status(403).json({
        ok: false,
        error: 'External AI agent tokens are restricted to /api/mcp and /api/jarvis routes.',
      });
    }
    req.authPrincipal = auth.principal;
    req.isOwnerSession = false;
    return next();
  }

  // 2. Check signed Owner Dashboard Session Cookie
  const cookies = parseCookies(req.headers.cookie || '');
  const session = verifyOwnerSessionToken(cookies[SESSION_COOKIE_NAME]);
  if (session) {
    req.authPrincipal = {
      id: 'owner_dashboard',
      client_id: session.client_id || DEFAULT_CLIENT_ID,
      name: 'Owner Dashboard',
      role: 'owner',
      scopes: ['read', 'write', 'schedule', '*'],
      status: 'active',
    };
    req.isOwnerSession = true;
    return next();
  }

  // 3. Reject unauthenticated requests when password protection is enabled (or always on /api/jarvis if configured)
  if (isPasswordProtectionEnabled()) {
    return res.status(401).json({
      ok: false,
      authRequired: true,
      error: 'Authentication required. Please log in with the dashboard password or supply a valid Bearer token.',
    });
  }

  // If DASHBOARD_PASSWORD has not yet been set in Vercel env vars, allow dashboard UI with warning flag
  // so existing operations do not break until the owner sets DASHBOARD_PASSWORD.
  req.authPrincipal = {
    id: 'owner_dashboard_unprotected',
    client_id: DEFAULT_CLIENT_ID,
    name: 'Owner Dashboard (Set DASHBOARD_PASSWORD)',
    role: 'owner',
    scopes: ['read', 'write', 'schedule', '*'],
    status: 'active',
  };
  req.isOwnerSession = true;
  return next();
}

export const authRouter = express.Router();

authRouter.get('/session', (req, res) => {
  const passwordEnabled = isPasswordProtectionEnabled();
  const cookies = parseCookies(req.headers.cookie || '');
  const session = verifyOwnerSessionToken(cookies[SESSION_COOKIE_NAME]);
  return res.json({
    ok: true,
    passwordProtected: passwordEnabled,
    authenticated: passwordEnabled ? Boolean(session) : true,
    role: session ? session.role : passwordEnabled ? null : 'owner',
    clientId: session?.client_id || DEFAULT_CLIENT_ID,
  });
});

authRouter.post('/login', async (req, res) => {
  const expected = getDashboardPassword();
  const supplied = String(req.body?.password || '');

  if (!expected) {
    return res.status(400).json({
      ok: false,
      error: 'DASHBOARD_PASSWORD is not configured on the server yet. Set DASHBOARD_PASSWORD in Vercel Environment Variables.',
    });
  }

  if (!supplied || !safeEqual(supplied, expected)) {
    await agentStore
      .appendAuditLog({
        clientId: DEFAULT_CLIENT_ID,
        actor: 'anonymous',
        actorRole: 'unknown',
        channel: 'dashboard',
        toolName: 'auth:login',
        scopeRequired: 'admin',
        status: 'denied',
        summary: 'Failed dashboard password login attempt',
      })
      .catch(() => {});
    return res.status(401).json({ ok: false, error: 'Invalid password.' });
  }

  const token = signOwnerSessionToken({ role: 'owner', clientId: DEFAULT_CLIENT_ID });
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}; SameSite=Lax${isHttps ? '; Secure' : ''}`
  );

  await agentStore
    .appendAuditLog({
      clientId: DEFAULT_CLIENT_ID,
      actor: 'owner_dashboard',
      actorRole: 'owner',
      channel: 'dashboard',
      toolName: 'auth:login',
      scopeRequired: 'admin',
      status: 'executed',
      summary: 'Owner authenticated via dashboard password',
    })
    .catch(() => {});

  return res.json({
    ok: true,
    authenticated: true,
    role: 'owner',
    clientId: DEFAULT_CLIENT_ID,
    timestamp: new Date().toISOString(),
  });
});

authRouter.post('/logout', (_req, res) => {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`
  );
  return res.json({ ok: true, authenticated: false });
});
