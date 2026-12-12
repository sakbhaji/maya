import express from 'express';
import { config, isComposioConfigured } from '../config.js';

const router = express.Router();

const CATALOG = [
  {
    slug: 'gmail',
    name: 'Gmail',
    category: 'Email & Quotations',
    description: 'Send flight itineraries, visa checklists, and client quotations.',
  },
  {
    slug: 'googlecalendar',
    name: 'Google Calendar',
    category: 'Follow-ups & Schedules',
    description: 'Schedule visa reminders, flight departures, and client follow-up calls.',
  },
  {
    slug: 'googlesheets',
    name: 'Google Sheets',
    category: 'Accounting & Exports',
    description: 'Sync monthly CAD revenue, profit reports, and supplier payouts.',
  },
  {
    slug: 'slack',
    name: 'Slack',
    category: 'Team Alerts',
    description: 'Notify Guruji Travel agents instantly on new Hot leads.',
  },
  {
    slug: 'notion',
    name: 'Notion',
    category: 'Knowledge Base',
    description: 'Store Canada-India airline SOPs, visa checklists, and holiday packages.',
  },
  {
    slug: 'facebook',
    name: 'Facebook Ads Manager',
    category: 'Ads & Lead Campaigns',
    description: 'Track daily ad spend, impressions, leads, and Cost Per Lead (CPL) for Guruji Travel.',
  },
];

router.get('/', async (req, res) => {
  if (!isComposioConfigured) {
    return res.json({
      composioConnected: false,
      apps: CATALOG.map((a) => ({ ...a, connected: false, status: 'Add COMPOSIO_API_KEY in .env' })),
    });
  }

  try {
    const baseUrl = process.env.COMPOSIO_BASE_URL || 'https://backend.composio.dev/api/v1';
    const response = await fetch(`${baseUrl}/connectedAccounts`, {
      headers: {
        'x-api-key': config.composioApiKey,
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      return res.json({
        composioConnected: true,
        apps: CATALOG.map((a) => ({ ...a, connected: false, status: 'Ready to Connect' })),
      });
    }

    const data = await response.json();
    const items = Array.isArray(data?.items) ? data.items : [];
    const active = new Set(
      items
        .filter((i) => i.status === 'ACTIVE' || i.status === 'CONNECTED')
        .map((i) => String(i.appName || i.appUniqueId || '').toLowerCase())
    );

    res.json({
      composioConnected: true,
      totalConnected: active.size,
      apps: CATALOG.map((app) => ({
        ...app,
        connected: active.has(app.slug),
        status: active.has(app.slug) ? 'Connected' : 'Ready to Connect',
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/apps/connect — Initiates 1-click OAuth flow via Composio
router.post('/connect', async (req, res) => {
  if (!isComposioConfigured) {
    return res.status(400).json({ error: 'COMPOSIO_API_KEY is not configured in .env.' });
  }

  const appSlug = String(req.body?.app || '').toLowerCase().trim();
  if (!appSlug) {
    return res.status(400).json({ error: 'App name is required.' });
  }

  const baseUrl = process.env.COMPOSIO_BASE_URL || 'https://backend.composio.dev/api/v1';
  const redirectUri = req.body?.redirectUri || `http://localhost:${config.port}`;

  try {
    const listRes = await fetch(`${baseUrl}/integrations?appName=${encodeURIComponent(appSlug)}`, {
      headers: { 'x-api-key': config.composioApiKey, Accept: 'application/json' },
    });
    const listData = await listRes.json().catch(() => ({}));
    const existing = Array.isArray(listData?.items) ? listData.items[0] : null;
    let integrationId = existing?.id;

    if (!integrationId) {
      const createIntRes = await fetch(`${baseUrl}/integrations`, {
        method: 'POST',
        headers: {
          'x-api-key': config.composioApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: `guruji-travel-${appSlug}`,
          appName: appSlug,
          authScheme: 'OAUTH2',
          useComposioAuth: true,
        }),
      });
      const createdInt = await createIntRes.json().catch(() => ({}));
      integrationId = createdInt?.id;
    }

    if (!integrationId) {
      return res.status(400).json({
        error: `Could not initialize ${appSlug} OAuth automatically. Please enable ${appSlug} once in your Composio workspace and try again.`,
      });
    }

    const connRes = await fetch(`${baseUrl}/connectedAccounts`, {
      method: 'POST',
      headers: {
        'x-api-key': config.composioApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        integrationId,
        data: {},
        redirectUri,
      }),
    });

    const connData = await connRes.json().catch(() => ({}));
    if (connRes.ok && connData?.redirectUrl) {
      return res.json({ redirectUrl: connData.redirectUrl });
    }

    return res.status(connRes.status || 400).json({
      error: connData?.message || connData?.error || `Failed to start OAuth for ${appSlug}.`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
