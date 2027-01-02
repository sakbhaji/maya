import express from 'express';
import { config } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { listRecentWebhookEvents } from '../services/replyCoordinator.js';

const router = express.Router();

const GRAPH_ID_RE = /^[a-zA-Z0-9_]{3,80}$/;

function getGraphConfig() {
  return {
    version: config.metaGraphApiVersion || 'v27.0',
    pageId: config.metaFacebookPageId || '',
    igId: config.metaInstagramAccountId || '',
    adAccountId: config.metaAdAccountId
      ? String(config.metaAdAccountId).startsWith('act_')
        ? String(config.metaAdAccountId)
        : `act_${config.metaAdAccountId}`
      : '',
    pageToken: config.metaPageAccessToken || config.metaSystemUserToken || '',
    systemToken: config.metaSystemUserToken || config.metaPageAccessToken || '',
  };
}

function assertGraphId(id, label = 'ID') {
  const clean = String(id || '').trim();
  if (!GRAPH_ID_RE.test(clean)) {
    throw Object.assign(new Error(`Invalid ${label}`), { statusCode: 400 });
  }
  return clean;
}

async function graphFetch(url, options = {}) {
  const res = await fetch(url, options);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const errMsg = json?.error?.error_user_msg || json?.error?.message || `Meta Graph API HTTP ${res.status}`;
    throw Object.assign(new Error(errMsg), { statusCode: res.status >= 400 ? res.status : 502 });
  }
  return json;
}

// GET /api/meta-admin/overview — Live Page, IG, Ad Account identity, subscribed_apps & recent webhook logs
router.get('/overview', async (_req, res) => {
  const g = getGraphConfig();
  const [pageRes, igRes, adRes, subRes, logsRes] = await Promise.allSettled([
    g.pageId && g.pageToken
      ? graphFetch(`https://graph.facebook.com/${g.version}/${g.pageId}?fields=id,name,link,fan_count&access_token=${encodeURIComponent(g.pageToken)}`)
      : Promise.reject(new Error('META_FACEBOOK_PAGE_ID not configured')),
    g.igId && g.systemToken
      ? graphFetch(`https://graph.facebook.com/${g.version}/${g.igId}?fields=id,username,media_count,followers_count,profile_picture_url&access_token=${encodeURIComponent(g.systemToken)}`)
      : Promise.reject(new Error('META_INSTAGRAM_ACCOUNT_ID not configured')),
    g.adAccountId && g.systemToken
      ? graphFetch(`https://graph.facebook.com/${g.version}/${g.adAccountId}?fields=id,name,currency,account_status&access_token=${encodeURIComponent(g.systemToken)}`)
      : Promise.reject(new Error('META_AD_ACCOUNT_ID not configured')),
    g.pageId && g.pageToken
      ? graphFetch(`https://graph.facebook.com/${g.version}/${g.pageId}/subscribed_apps?access_token=${encodeURIComponent(g.pageToken)}`)
      : Promise.reject(new Error('Page token not configured')),
    supabase
      ? supabase
          .from('meta_reply_logs')
          .select('id, event_id, platform, channel, status, reply_id, error_message, created_at')
          .order('created_at', { ascending: false })
          .limit(25)
      : Promise.resolve({ data: [] }),
  ]);

  const webhookLogs = logsRes.status === 'fulfilled' ? logsRes.value?.data || [] : [];
  const memoryEvents = listRecentWebhookEvents({ limit: 20 }) || [];

  return res.json({
    ok: true,
    graphVersion: g.version,
    page: pageRes.status === 'fulfilled' ? pageRes.value : { error: pageRes.reason?.message },
    instagram: igRes.status === 'fulfilled' ? igRes.value : { error: igRes.reason?.message },
    adAccount: adRes.status === 'fulfilled' ? adRes.value : { error: adRes.reason?.message },
    subscribedApps: subRes.status === 'fulfilled' ? subRes.value?.data || [] : [],
    subscribedAppsError: subRes.status === 'rejected' ? subRes.reason?.message : null,
    webhookLogs,
    memoryEvents,
  });
});

// POST /api/meta-admin/page/subscribe — Subscribe/refresh Page webhook fields (pages_manage_metadata)
router.post('/page/subscribe', async (req, res) => {
  try {
    const g = getGraphConfig();
    if (!g.pageId || !g.pageToken) {
      return res.status(400).json({ ok: false, error: 'Page ID and token are required.' });
    }
    const allowedFields = new Set(['feed', 'messages', 'messaging_postbacks', 'leadgen', 'mention']);
    const requested = Array.isArray(req.body?.fields) && req.body.fields.length > 0
      ? req.body.fields.map((f) => String(f).trim()).filter((f) => allowedFields.has(f))
      : ['feed', 'messages', 'messaging_postbacks', 'leadgen'];
    const fieldsParam = requested.length > 0 ? requested.join(',') : 'feed,messages,messaging_postbacks';

    const result = await graphFetch(
      `https://graph.facebook.com/${g.version}/${g.pageId}/subscribed_apps`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          subscribed_fields: fieldsParam,
          access_token: g.pageToken,
        }),
      }
    );
    return res.json({ ok: true, result, subscribedFields: requested });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// GET /api/meta-admin/ig/media — Latest Instagram Business posts
router.get('/ig/media', async (_req, res) => {
  try {
    const g = getGraphConfig();
    if (!g.igId || !g.systemToken) {
      return res.status(400).json({ ok: false, error: 'Instagram Business ID/token missing.' });
    }
    const data = await graphFetch(
      `https://graph.facebook.com/${g.version}/${g.igId}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,comments_count&limit=8&access_token=${encodeURIComponent(g.systemToken)}`
    );
    return res.json({ ok: true, media: data.data || [] });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// GET /api/meta-admin/ig/media/:mediaId/comments — Live comments on an Instagram post
router.get('/ig/media/:mediaId/comments', async (req, res) => {
  try {
    const g = getGraphConfig();
    const mediaId = assertGraphId(req.params.mediaId, 'Instagram media ID');
    const data = await graphFetch(
      `https://graph.facebook.com/${g.version}/${mediaId}/comments?fields=id,text,username,timestamp,hidden,replies{id,text,username,timestamp,hidden}&limit=30&access_token=${encodeURIComponent(g.systemToken)}`
    );
    return res.json({ ok: true, comments: data.data || [] });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// POST /api/meta-admin/ig/comments/:commentId/reply
router.post('/ig/comments/:commentId/reply', async (req, res) => {
  try {
    const g = getGraphConfig();
    const commentId = assertGraphId(req.params.commentId, 'Instagram comment ID');
    const message = String(req.body?.message || '').trim().slice(0, 2200);
    if (!message) return res.status(400).json({ ok: false, error: 'Reply message is required.' });
    const data = await graphFetch(
      `https://graph.facebook.com/${g.version}/${commentId}/replies`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ message, access_token: g.systemToken }),
      }
    );
    return res.status(201).json({ ok: true, id: data.id });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// POST /api/meta-admin/ig/comments/:commentId/hide
router.post('/ig/comments/:commentId/hide', async (req, res) => {
  try {
    const g = getGraphConfig();
    const commentId = assertGraphId(req.params.commentId, 'Instagram comment ID');
    const hide = Boolean(req.body?.hide);
    const data = await graphFetch(
      `https://graph.facebook.com/${g.version}/${commentId}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ hide: String(hide), access_token: g.systemToken }),
      }
    );
    return res.json({ ok: true, hide, result: data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// DELETE /api/meta-admin/ig/comments/:commentId
router.delete('/ig/comments/:commentId', async (req, res) => {
  try {
    const g = getGraphConfig();
    const commentId = assertGraphId(req.params.commentId, 'Instagram comment ID');
    const data = await graphFetch(
      `https://graph.facebook.com/${g.version}/${commentId}?access_token=${encodeURIComponent(g.systemToken)}`,
      { method: 'DELETE' }
    );
    return res.json({ ok: true, deleted: commentId, result: data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// GET /api/meta-admin/fb/posts — Latest Facebook Page published posts + comments
router.get('/fb/posts', async (_req, res) => {
  try {
    const g = getGraphConfig();
    if (!g.pageId || !g.pageToken) {
      return res.status(400).json({ ok: false, error: 'Facebook Page ID/token missing.' });
    }
    const data = await graphFetch(
      `https://graph.facebook.com/${g.version}/${g.pageId}/published_posts?fields=id,message,created_time,permalink_url,comments.limit(15){id,message,from,created_time,is_hidden}&limit=6&access_token=${encodeURIComponent(g.pageToken)}`
    );
    return res.json({ ok: true, posts: data.data || [] });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// POST /api/meta-admin/fb/comments/:commentId/reply
router.post('/fb/comments/:commentId/reply', async (req, res) => {
  try {
    const g = getGraphConfig();
    const commentId = assertGraphId(req.params.commentId, 'Facebook comment ID');
    const message = String(req.body?.message || '').trim().slice(0, 4000);
    if (!message) return res.status(400).json({ ok: false, error: 'Reply message is required.' });
    const data = await graphFetch(
      `https://graph.facebook.com/${g.version}/${commentId}/comments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ message, access_token: g.pageToken }),
      }
    );
    return res.status(201).json({ ok: true, id: data.id });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// POST /api/meta-admin/fb/comments/:commentId/hide
router.post('/fb/comments/:commentId/hide', async (req, res) => {
  try {
    const g = getGraphConfig();
    const commentId = assertGraphId(req.params.commentId, 'Facebook comment ID');
    const isHidden = Boolean(req.body?.hide);
    const data = await graphFetch(
      `https://graph.facebook.com/${g.version}/${commentId}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ is_hidden: String(isHidden), access_token: g.pageToken }),
      }
    );
    return res.json({ ok: true, is_hidden: isHidden, result: data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// DELETE /api/meta-admin/fb/comments/:commentId
router.delete('/fb/comments/:commentId', async (req, res) => {
  try {
    const g = getGraphConfig();
    const commentId = assertGraphId(req.params.commentId, 'Facebook comment ID');
    const data = await graphFetch(
      `https://graph.facebook.com/${g.version}/${commentId}?access_token=${encodeURIComponent(g.pageToken)}`,
      { method: 'DELETE' }
    );
    return res.json({ ok: true, deleted: commentId, result: data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

export default router;
