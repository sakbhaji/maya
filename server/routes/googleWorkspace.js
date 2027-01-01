import express from 'express';
import {
  createGoogleOAuthState,
  disconnectGoogleAccount,
  executeCalendarAction,
  executeContactsAction,
  executeGmailAction,
  executeTasksAction,
  getGoogleAuthUrl,
  getGoogleWorkspaceOverview,
  handleGoogleOAuthCallback,
  listConnectedGoogleAccounts,
  verifyGoogleOAuthState,
} from '../services/googleWorkspace.js';

const router = express.Router();
const OAUTH_STATE_COOKIE = 'maya_google_oauth_state';

function parseCookieValue(cookieHeader, name) {
  const parts = String(cookieHeader || '').split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return '';
}

function getRequestOrigin(req) {
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  const host = req.get('x-forwarded-host') || req.get('host');
  return host ? `${proto}://${host}` : '';
}

router.get('/auth-url', (req, res) => {
  try {
    const state = createGoogleOAuthState();
    const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
    res.cookie(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      maxAge: 10 * 60 * 1000,
      path: '/api/google',
    });
    const url = getGoogleAuthUrl(getRequestOrigin(req), state);
    res.json({ url });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/callback', async (req, res) => {
  try {
    const { code, error, state } = req.query;
    if (error) {
      return res.redirect(`/?google_error=${encodeURIComponent(String(error))}`);
    }
    if (!code) {
      return res.status(400).send('Missing OAuth code');
    }
    const cookieState = parseCookieValue(req.headers.cookie, OAUTH_STATE_COOKIE);
    res.clearCookie(OAUTH_STATE_COOKIE, { path: '/api/google' });
    if (!cookieState || !verifyGoogleOAuthState(String(state || ''), cookieState)) {
      return res.redirect(`/?google_error=${encodeURIComponent('Invalid or expired OAuth state. Please try connecting again.')}`);
    }
    const result = await handleGoogleOAuthCallback(String(code), getRequestOrigin(req));
    return res.redirect(`/?google_connected=${encodeURIComponent(result.email)}`);
  } catch (err) {
    return res.redirect(`/?google_error=${encodeURIComponent(err.message)}`);
  }
});

router.get('/accounts', async (_req, res) => {
  try {
    const data = await listConnectedGoogleAccounts();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/accounts/:email', async (req, res) => {
  try {
    const result = await disconnectGoogleAccount(req.params.email);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/overview', async (req, res) => {
  try {
    const accountEmail = String(req.query.account || '');
    const data = await getGoogleWorkspaceOverview(accountEmail);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/gmail/action', async (req, res) => {
  try {
    const result = await executeGmailAction(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/calendar/action', async (req, res) => {
  try {
    const result = await executeCalendarAction(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/contacts/action', async (req, res) => {
  try {
    const result = await executeContactsAction(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/tasks/action', async (req, res) => {
  try {
    const result = await executeTasksAction(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
