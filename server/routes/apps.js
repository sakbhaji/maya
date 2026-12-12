import express from 'express';
import { config, isComposioConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';

const router = express.Router();

const COMPOSIO_USER_ID = process.env.COMPOSIO_USER_ID || 'guruji-travel-main';
const COMPOSIO_API_BASE = (process.env.COMPOSIO_BASE_URL || 'https://backend.composio.dev/api/v3.1').replace(/\/+$/, '');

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

function composioHeaders(json = false) {
  const headers = {
    'x-api-key': config.composioApiKey,
    Accept: 'application/json',
  };
  if (json) headers['Content-Type'] = 'application/json';
  return headers;
}

router.get('/', async (req, res) => {
  if (!isComposioConfigured) {
    return res.json({
      composioConnected: false,
      apps: CATALOG.map((a) => ({ ...a, connected: false, status: 'Add COMPOSIO_API_KEY in .env' })),
    });
  }

  try {
    const response = await fetch(
      `${COMPOSIO_API_BASE}/connected_accounts?user_ids=${encodeURIComponent(COMPOSIO_USER_ID)}`,
      { headers: composioHeaders() }
    );

    if (!response.ok) {
      return res.json({
        composioConnected: true,
        apps: CATALOG.map((a) => ({ ...a, connected: false, status: 'Ready to Connect' })),
      });
    }

    const data = await response.json();
    const items = Array.isArray(data?.items) ? data.items : [];
    const activeMap = new Map();

    for (const item of items) {
      const status = String(item?.status || '').toUpperCase();
      const slug = String(item?.toolkit?.slug || item?.appName || '').toLowerCase();
      if (slug && (status === 'ACTIVE' || status === 'CONNECTED')) {
        activeMap.set(slug, item.id || null);
      }
    }

    // Persist active connections in Supabase connected_apps table if available
    if (supabase && activeMap.size > 0) {
      const rows = CATALOG.filter((a) => activeMap.has(a.slug)).map((a) => ({
        app_slug: a.slug,
        app_name: a.name,
        provider: 'composio',
        connection_id: activeMap.get(a.slug),
        status: 'Connected',
        updated_at: new Date().toISOString(),
      }));
      await supabase.from('connected_apps').upsert(rows, { onConflict: 'app_slug' }).catch(() => {});
    }

    res.json({
      composioConnected: true,
      totalConnected: activeMap.size,
      apps: CATALOG.map((app) => ({
        ...app,
        connected: activeMap.has(app.slug),
        status: activeMap.has(app.slug) ? 'Connected' : 'Ready to Connect',
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/apps/connect — Initiates 1-click OAuth Connect Link via Composio v3.1
router.post('/connect', async (req, res) => {
  if (!isComposioConfigured) {
    return res.status(400).json({ error: 'COMPOSIO_API_KEY is not configured in .env.' });
  }

  const appSlug = String(req.body?.app || '').toLowerCase().trim();
  if (!appSlug) {
    return res.status(400).json({ error: 'App name is required.' });
  }

  const callbackUrl = req.body?.redirectUri || `${config.publicBaseUrl}`;

  try {
    // 1. Check if an auth_config already exists for this toolkit
    const listRes = await fetch(
      `${COMPOSIO_API_BASE}/auth_configs?toolkit_slug=${encodeURIComponent(appSlug)}`,
      { headers: composioHeaders() }
    );
    const listData = await listRes.json().catch(() => ({}));
    const existing = Array.isArray(listData?.items) ? listData.items[0] : null;
    let authConfigId = existing?.id;

    // 2. Otherwise create a Composio-managed OAuth auth_config automatically
    if (!authConfigId) {
      const createRes = await fetch(`${COMPOSIO_API_BASE}/auth_configs`, {
        method: 'POST',
        headers: composioHeaders(true),
        body: JSON.stringify({
          toolkit: { slug: appSlug },
          auth_config: {
            type: 'use_composio_managed_auth',
            name: `Guruji Travel ${appSlug}`,
          },
        }),
      });
      const created = await createRes.json().catch(() => ({}));
      authConfigId = created?.auth_config?.id || created?.id;

      if (!authConfigId) {
        return res.status(createRes.status || 400).json({
          error:
            created?.error?.message ||
            created?.message ||
            `Could not create ${appSlug} auth config automatically. Please enable ${appSlug} once in Composio Dashboard.`,
        });
      }
    }

    // 3. Create Composio Connect Link (OAuth redirect URL)
    const linkRes = await fetch(`${COMPOSIO_API_BASE}/connected_accounts/link`, {
      method: 'POST',
      headers: composioHeaders(true),
      body: JSON.stringify({
        auth_config_id: authConfigId,
        user_id: COMPOSIO_USER_ID,
        callback_url: callbackUrl,
      }),
    });

    const linkData = await linkRes.json().catch(() => ({}));
    const redirectUrl = linkData?.redirect_url || linkData?.redirectUrl;

    if (linkRes.ok && redirectUrl) {
      return res.json({ redirectUrl, authConfigId });
    }

    return res.status(linkRes.status || 400).json({
      error:
        linkData?.error?.message ||
        linkData?.message ||
        `Failed to create OAuth link for ${appSlug}.`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
