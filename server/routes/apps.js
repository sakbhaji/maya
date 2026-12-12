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
    defaultAuthConfigId: 'ac_eQT169zkzMcb',
  },
  {
    slug: 'googlecalendar',
    name: 'Google Calendar',
    category: 'Follow-ups & Schedules',
    description: 'Schedule visa reminders, flight departures, and client follow-up calls.',
    defaultAuthConfigId: 'ac_hcigcSzS8w3l',
  },
  {
    slug: 'googlesheets',
    name: 'Google Sheets',
    category: 'Accounting & Exports',
    description: 'Sync monthly CAD revenue, profit reports, and supplier payouts.',
    defaultAuthConfigId: 'ac_L7oIXYqcxiyR',
  },
  {
    slug: 'metaads',
    name: 'Meta Ads Manager',
    category: 'Ads & Lead Campaigns',
    description: 'Track daily Facebook/Instagram ad spend, impressions, leads, and Cost Per Lead (CPL).',
    defaultAuthConfigId: 'ac_GuG9DKN5NKrf',
  },
  {
    slug: 'whatsapp',
    name: 'WhatsApp',
    category: 'Client Messaging & Follow-ups',
    description: 'Reply to incoming travel inquiries and send automated lead follow-ups.',
    defaultAuthConfigId: 'ac_W1tBqEBDth0R',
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
    // Fetch all connected accounts in the Maya_AI Composio project
    const response = await fetch(`${COMPOSIO_API_BASE}/connected_accounts?limit=100`, {
      headers: composioHeaders(),
    });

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

    // Persist active connections in Supabase connected_apps table
    if (supabase && activeMap.size > 0) {
      try {
        const rows = CATALOG.filter((a) => activeMap.has(a.slug)).map((a) => ({
          app_slug: a.slug,
          app_name: a.name,
          provider: 'composio',
          connection_id: activeMap.get(a.slug),
          status: 'Connected',
          updated_at: new Date().toISOString(),
        }));
        if (rows.length > 0) {
          await supabase.from('connected_apps').upsert(rows, { onConflict: 'app_slug' });
        }
      } catch {
        // Ignore persistence error if table isn't ready yet
      }
    }

    res.json({
      composioConnected: true,
      totalConnected: activeMap.size,
      apps: CATALOG.map((app) => ({
        slug: app.slug,
        name: app.name,
        category: app.category,
        description: app.description,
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

  const catalogItem = CATALOG.find((c) => c.slug === appSlug);
  const callbackUrl = req.body?.redirectUri || `${config.publicBaseUrl}`;

  try {
    // 1. Use existing Maya_AI auth_config or look it up dynamically
    let authConfigId = catalogItem?.defaultAuthConfigId || null;

    if (!authConfigId) {
      const listRes = await fetch(
        `${COMPOSIO_API_BASE}/auth_configs?toolkit_slug=${encodeURIComponent(appSlug)}`,
        { headers: composioHeaders() }
      );
      const listData = await listRes.json().catch(() => ({}));
      const existing = Array.isArray(listData?.items) ? listData.items[0] : null;
      authConfigId = existing?.id || null;
    }

    // 2. Create a Composio-managed OAuth auth_config if none exists yet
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
            `Could not create ${appSlug} auth config automatically.`,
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
