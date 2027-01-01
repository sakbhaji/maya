import crypto from 'crypto';
import { config } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { agentStore, DEFAULT_CLIENT_ID } from './agentStore.js';
import { getStoredPosterById, publishInstagramPost } from './posterStudio.js';

export function redactTokenInUrl(value) {
  return String(value || '').replace(/([?&]token=)[^&\s"']+/gi, '$1[REDACTED]');
}

function redactDeep(input) {
  if (typeof input === 'string') return redactTokenInUrl(input);
  if (Array.isArray(input)) return input.map(redactDeep);
  if (input && typeof input === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(input)) out[k] = redactDeep(v);
    return out;
  }
  return input;
}

const VALID_STATUSES = new Set([
  'draft',
  'pending_approval',
  'approved',
  'scheduled',
  'published',
  'failed',
  'rejected',
  'cancelled',
]);

const VALID_PLATFORMS = new Set(['facebook', 'instagram']);

// Client-isolated in-memory store (backed by Supabase agent_scheduled_posts when table exists, plus agentStore creative drafts mirror)
const postsFallbackByClient = new Map();
const activePublishLocks = new Set();

function getClientBucket(clientId) {
  if (!postsFallbackByClient.has(clientId)) postsFallbackByClient.set(clientId, new Map());
  return postsFallbackByClient.get(clientId);
}

function normalizePlatforms(platforms) {
  const arr = Array.isArray(platforms)
    ? platforms
    : typeof platforms === 'string'
      ? platforms.split(',')
      : ['instagram'];
  const cleaned = Array.from(
    new Set(arr.map((p) => String(p || '').trim().toLowerCase()).filter((p) => VALID_PLATFORMS.has(p)))
  );
  return cleaned.length > 0 ? cleaned : ['instagram'];
}

async function resolveAssetUrl(clientId, assetId, directUrl = '') {
  if (directUrl && /^https?:\/\//i.test(directUrl)) return directUrl;
  const aid = String(assetId || '').trim();
  if (!aid) return null;

  const rawBase = String(config.publicBaseUrl || 'https://www.gurujitravel.online').replace(/\/+$/, '');
  const base = /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(rawBase)
    ? 'https://www.gurujitravel.online'
    : rawBase;

  const priv = await agentStore.getPrivateAsset(aid);
  if (priv && priv.client_id === clientId) {
    return `${base}/api/jarvis/assets/${priv.assetId}?token=${priv.accessToken}`;
  }

  const poster = await getStoredPosterById(aid);
  if (poster) {
    return `${base}/api/posters/${poster.posterId}.${poster.ext || 'png'}`;
  }

  const drafts = await agentStore.listDrafts(clientId, 'all');
  const draftMatch = drafts.find((d) => d.id === aid || d.asset_id === aid);
  if (draftMatch?.asset_url) {
    return draftMatch.asset_url.startsWith('http')
      ? draftMatch.asset_url
      : `${base}${draftMatch.asset_url.startsWith('/') ? '' : '/'}${draftMatch.asset_url}`;
  }
  return null;
}

async function savePostRecord(post) {
  getClientBucket(post.client_id).set(post.id, post);
  if (supabase) {
    try {
      await supabase.from('agent_scheduled_posts').upsert(
        {
          id: post.id,
          client_id: post.client_id,
          title: post.title,
          asset_id: post.asset_id,
          media_url: post.media_url,
          media_type: post.media_type,
          caption: post.caption,
          hashtags: post.hashtags,
          platforms: post.platforms,
          scheduled_at: post.scheduled_at,
          timezone: post.timezone,
          status: post.status,
          approval_id: post.approval_id,
          approved_by: post.approved_by,
          approved_at: post.approved_at,
          published_at: post.published_at,
          platform_responses: post.platform_responses,
          last_error: post.last_error,
          created_by: post.created_by,
          updated_at: post.updated_at,
        },
        { onConflict: 'id' }
      );
    } catch {
      // Fallback store remains authoritative if migration has not been run yet
    }
  }
  return post;
}

async function fetchAllClientPosts(clientId = DEFAULT_CLIENT_ID) {
  const merged = new Map();
  if (supabase) {
    try {
      const { data } = await supabase
        .from('agent_scheduled_posts')
        .select('*')
        .eq('client_id', clientId)
        .order('scheduled_at', { ascending: true })
        .limit(200);
      for (const row of data || []) merged.set(row.id, row);
    } catch {
      // table may not exist yet; rely on fallback
    }
  }
  for (const [id, row] of getClientBucket(clientId).entries()) {
    merged.set(id, row);
  }
  return Array.from(merged.values()).sort(
    (a, b) => Date.parse(a.scheduled_at || a.created_at || 0) - Date.parse(b.scheduled_at || b.created_at || 0)
  );
}

/**
 * Publish to Facebook Page using existing Meta Page Access Token / System User Token.
 */
async function publishFacebookPagePost({ imageUrl, caption }) {
  const pageId = config.metaFacebookPageId;
  const token = config.metaPageAccessToken || config.metaSystemUserToken;
  const ver = config.metaGraphApiVersion || 'v27.0';
  if (!pageId || !token) {
    throw new Error('META_FACEBOOK_PAGE_ID or META_PAGE_ACCESS_TOKEN is not configured.');
  }

  const endpoint = imageUrl
    ? `https://graph.facebook.com/${ver}/${encodeURIComponent(pageId)}/photos`
    : `https://graph.facebook.com/${ver}/${encodeURIComponent(pageId)}/feed`;

  const body = imageUrl
    ? { url: imageUrl, caption: String(caption || '').slice(0, 5000), published: true, access_token: token }
    : { message: String(caption || '').slice(0, 5000), access_token: token };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (!data.id && !data.post_id)) {
    throw new Error(`Facebook Page publish failed: ${data?.error?.message || `HTTP ${res.status}`}`);
  }
  return {
    ok: true,
    platform: 'facebook',
    facebook_post_id: data.post_id || data.id,
    photo_id: data.id || null,
    timestamp: new Date().toISOString(),
  };
}

export async function createScheduledPost({
  clientId = DEFAULT_CLIENT_ID,
  title = '',
  assetId = null,
  mediaUrl = '',
  mediaType = 'image',
  caption = '',
  hashtags = '',
  platforms = ['instagram'],
  scheduledAt = null,
  timezone = 'America/Edmonton',
  status = 'pending_approval',
  actor = 'owner_dashboard',
  isExternalAgent = false,
} = {}) {
  const cleanCaption = String(caption || '').trim();
  if (!cleanCaption && !assetId && !mediaUrl) {
    throw Object.assign(new Error('Provide a caption or an asset_id/media_url to create a scheduled post.'), {
      statusCode: 400,
    });
  }

  const normalizedPlatforms = normalizePlatforms(platforms);
  const resolvedMediaUrl = await resolveAssetUrl(clientId, assetId, mediaUrl);
  const nowIso = new Date().toISOString();
  const postId = `post_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

  // Security rule: External AI agents can NEVER create pre-approved or auto-scheduled posts
  let initialStatus = VALID_STATUSES.has(String(status).toLowerCase()) ? String(status).toLowerCase() : 'pending_approval';
  if (isExternalAgent && !['draft', 'pending_approval'].includes(initialStatus)) {
    initialStatus = 'pending_approval';
  }

  const postTitle = String(title || cleanCaption.split('\n')[0] || 'Scheduled Social Post').slice(0, 120);
  const schedIso = scheduledAt ? new Date(scheduledAt).toISOString() : new Date(Date.now() + 24 * 3600000).toISOString();

  let approval = null;
  if (initialStatus === 'pending_approval') {
    approval = await agentStore.createApproval(clientId, {
      action_type: 'creative_publish',
      title: `Content Calendar Approval: ${postTitle}`,
      summary: `Target: ${normalizedPlatforms.join(', ')} | Scheduled: ${schedIso} (${timezone})`,
      payload: {
        postId,
        posterId: assetId || null,
        imageUrl: resolvedMediaUrl || null,
        caption: cleanCaption,
        hashtags: String(hashtags || '').trim(),
        platforms: normalizedPlatforms,
        scheduledAt: schedIso,
      },
      requested_by: actor,
    });
  }

  const post = {
    id: postId,
    client_id: clientId,
    title: postTitle,
    asset_id: assetId || null,
    media_url: resolvedMediaUrl || null,
    media_type: String(mediaType || 'image').toLowerCase(),
    caption: cleanCaption,
    hashtags: String(hashtags || '').trim(),
    platforms: normalizedPlatforms,
    scheduled_at: schedIso,
    timezone: timezone || 'America/Edmonton',
    status: initialStatus,
    approval_id: approval?.id || null,
    approved_by: initialStatus === 'approved' || initialStatus === 'scheduled' ? actor : null,
    approved_at: initialStatus === 'approved' || initialStatus === 'scheduled' ? nowIso : null,
    published_at: null,
    platform_responses: {},
    last_error: null,
    created_by: actor,
    created_at: nowIso,
    updated_at: nowIso,
  };

  await savePostRecord(post);

  await agentStore.appendAuditLog({
    clientId,
    actor,
    actorRole: isExternalAgent ? 'ai_agent' : 'owner',
    channel: isExternalAgent ? 'mcp' : 'dashboard',
    toolName: 'create_scheduled_post',
    scopeRequired: 'write',
    status: 'executed',
    summary: `Created Content Calendar post "${postTitle}" (${normalizedPlatforms.join('+')}, status=${initialStatus})`,
    requestMeta: { postId, platforms: normalizedPlatforms, scheduledAt: schedIso },
  });

  return {
    ok: true,
    record_id: post.id,
    post_id: post.id,
    approval_id: approval?.id || null,
    status: post.status,
    post,
    timestamp: nowIso,
  };
}

export async function listScheduledPosts({
  clientId = DEFAULT_CLIENT_ID,
  dateRange = {},
  status = 'all',
  platform = 'all',
} = {}) {
  const all = await fetchAllClientPosts(clientId);
  const startMs = dateRange?.start_date ? Date.parse(dateRange.start_date) : NaN;
  const endMs = dateRange?.end_date ? Date.parse(`${String(dateRange.end_date).slice(0, 10)}T23:59:59Z`) : NaN;
  const statusFilter = String(status || 'all').toLowerCase();
  const platformFilter = String(platform || 'all').toLowerCase();

  const filtered = all.filter((p) => {
    if (statusFilter !== 'all' && String(p.status).toLowerCase() !== statusFilter) return false;
    if (platformFilter !== 'all' && !(p.platforms || []).includes(platformFilter)) return false;
    const schedMs = Date.parse(p.scheduled_at || p.created_at || 0);
    if (!Number.isNaN(startMs) && schedMs < startMs) return false;
    if (!Number.isNaN(endMs) && schedMs > endMs) return false;
    return true;
  });

  return {
    ok: true,
    count: filtered.length,
    posts: filtered,
    timestamp: new Date().toISOString(),
  };
}

export async function updateScheduledPost({
  clientId = DEFAULT_CLIENT_ID,
  postId,
  changes = {},
  actor = 'owner_dashboard',
  isExternalAgent = false,
} = {}) {
  const all = await fetchAllClientPosts(clientId);
  const existing = all.find((p) => p.id === postId);
  if (!existing) {
    throw Object.assign(new Error(`Scheduled post "${postId}" not found for this client.`), { statusCode: 404 });
  }
  if (existing.status === 'published') {
    throw Object.assign(new Error('Published posts cannot be modified.'), { statusCode: 409 });
  }

  const nowIso = new Date().toISOString();
  const next = { ...existing, updated_at: nowIso };

  if (changes.title !== undefined) next.title = String(changes.title).slice(0, 120);
  if (changes.caption !== undefined) next.caption = String(changes.caption);
  if (changes.hashtags !== undefined) next.hashtags = String(changes.hashtags);
  if (changes.platforms !== undefined) next.platforms = normalizePlatforms(changes.platforms);
  if (changes.scheduled_at !== undefined) next.scheduled_at = new Date(changes.scheduled_at).toISOString();
  if (changes.timezone !== undefined) next.timezone = String(changes.timezone);
  if (changes.asset_id !== undefined || changes.media_url !== undefined) {
    next.asset_id = changes.asset_id ?? existing.asset_id;
    next.media_url = await resolveAssetUrl(clientId, next.asset_id, changes.media_url || '');
  }

  if (changes.status !== undefined) {
    const reqStatus = String(changes.status).toLowerCase();
    if (!VALID_STATUSES.has(reqStatus)) {
      throw Object.assign(new Error(`Invalid post status "${reqStatus}".`), { statusCode: 400 });
    }
    if (isExternalAgent && ['approved', 'scheduled', 'published'].includes(reqStatus)) {
      throw Object.assign(
        new Error('Forbidden: External AI agents cannot self-approve or publish posts. Explicit owner approval is required.'),
        { statusCode: 403 }
      );
    }
    next.status = reqStatus;
    if (reqStatus === 'approved' || reqStatus === 'scheduled') {
      next.approved_by = actor;
      next.approved_at = nowIso;
      if (existing.approval_id) {
        await agentStore
          .resolveApproval(clientId, existing.approval_id, { decision: 'approved', reviewedBy: actor })
          .catch(() => {});
      }
    } else if (reqStatus === 'rejected') {
      if (existing.approval_id) {
        await agentStore
          .resolveApproval(clientId, existing.approval_id, { decision: 'rejected', reviewedBy: actor })
          .catch(() => {});
      }
    }
  }

  await savePostRecord(next);

  await agentStore.appendAuditLog({
    clientId,
    actor,
    actorRole: isExternalAgent ? 'ai_agent' : 'owner',
    channel: isExternalAgent ? 'mcp' : 'dashboard',
    toolName: 'update_scheduled_post',
    scopeRequired: 'write',
    status: 'executed',
    summary: `Updated Content Calendar post "${next.title}" (status=${next.status})`,
    requestMeta: { postId: next.id, status: next.status },
  });

  return {
    ok: true,
    record_id: next.id,
    post_id: next.id,
    status: next.status,
    post: next,
    timestamp: nowIso,
  };
}

export async function cancelScheduledPost({
  clientId = DEFAULT_CLIENT_ID,
  postId,
  actor = 'owner_dashboard',
  isExternalAgent = false,
} = {}) {
  return updateScheduledPost({
    clientId,
    postId,
    changes: { status: 'cancelled' },
    actor,
    isExternalAgent,
  });
}

/**
 * Publish an explicitly APPROVED/SCHEDULED post to its target Facebook & Instagram platforms.
 * Enforces duplicate prevention and logs real Meta platform response IDs and failures.
 */
export async function publishScheduledPostNow({
  clientId = DEFAULT_CLIENT_ID,
  postId,
  actor = 'content_scheduler',
} = {}) {
  const all = await fetchAllClientPosts(clientId);
  let post = all.find((p) => p.id === postId);
  if (!post) {
    throw Object.assign(new Error(`Scheduled post "${postId}" not found.`), { statusCode: 404 });
  }
  if (post.status === 'published') {
    return {
      ok: true,
      skipped: true,
      reason: 'duplicate_prevented_already_published',
      post_id: post.id,
      platform_responses: post.platform_responses,
      timestamp: new Date().toISOString(),
    };
  }
  if (!['approved', 'scheduled'].includes(post.status) || !post.approved_by) {
    throw Object.assign(
      new Error(`Refused to publish post "${post.id}": explicit owner approval is required (current status: ${post.status}).`),
      { statusCode: 403 }
    );
  }
  if (activePublishLocks.has(post.id)) {
    return {
      ok: false,
      skipped: true,
      reason: 'publish_already_in_progress',
      post_id: post.id,
      timestamp: new Date().toISOString(),
    };
  }

  // Re-check latest persisted state in Supabase to reduce cross-instance double-publish races
  if (supabase) {
    try {
      const { data: latest } = await supabase
        .from('agent_scheduled_posts')
        .select('status, platform_responses, published_at')
        .eq('id', post.id)
        .maybeSingle();
      if (latest?.status === 'published') {
        return {
          ok: true,
          already_published: true,
          post_id: post.id,
          status: 'published',
          published_at: latest.published_at || post.published_at,
          platform_responses: latest.platform_responses || post.platform_responses || {},
        };
      }
      if (latest?.platform_responses && typeof latest.platform_responses === 'object') {
        post = { ...post, platform_responses: { ...(post.platform_responses || {}), ...latest.platform_responses } };
      }
    } catch {
      // continue with loaded post if column/table missing
    }
  }

  activePublishLocks.add(post.id);
  const nowIso = new Date().toISOString();
  const fullCaption = [post.caption, post.hashtags].filter(Boolean).join('\n\n');
  const responses = { ...(post.platform_responses || {}) };
  const errors = [];

  try {
    for (const plat of post.platforms || ['instagram']) {
      if (responses[plat]?.ok) continue; // duplicate guard per platform
      try {
        if (plat === 'instagram') {
          const igRes = await publishInstagramPost({
            posterId: post.asset_id || '',
            imageUrl: post.media_url || '',
            caption: fullCaption,
            approvedByClient: true,
          });
          responses.instagram = igRes;
        } else if (plat === 'facebook') {
          const fbRes = await publishFacebookPagePost({
            imageUrl: post.media_url || '',
            caption: fullCaption,
          });
          responses.facebook = fbRes;
        }
      } catch (err) {
        responses[plat] = { ok: false, error: err.message, timestamp: new Date().toISOString() };
        errors.push(`${plat}: ${err.message}`);
      }
    }

    const allSucceeded = (post.platforms || []).every((p) => responses[p]?.ok);
    const updated = {
      ...post,
      status: allSucceeded ? 'published' : 'failed',
      published_at: allSucceeded ? nowIso : post.published_at,
      platform_responses: responses,
      last_error: errors.length > 0 ? errors.join(' | ') : null,
      updated_at: nowIso,
    };
    await savePostRecord(updated);

    await agentStore.appendAuditLog({
      clientId,
      actor,
      actorRole: 'jarvis_runtime',
      channel: 'content_calendar',
      toolName: 'publish_scheduled_post',
      scopeRequired: 'schedule',
      status: allSucceeded ? 'executed' : 'error',
      summary: allSucceeded
        ? `Published "${post.title}" to ${(post.platforms || []).join(', ')}`
        : `Publishing "${post.title}" failed: ${redactTokenInUrl(errors.join(' | '))}`,
      requestMeta: { postId: post.id, platformResponses: redactDeep(responses) },
    });

    return {
      ok: allSucceeded,
      record_id: updated.id,
      post_id: updated.id,
      status: updated.status,
      platform_responses: responses,
      error: updated.last_error,
      timestamp: nowIso,
    };
  } finally {
    activePublishLocks.delete(post.id);
  }
}

/**
 * Called by the hourly/daily durable scheduler tick to publish due APPROVED/SCHEDULED posts.
 * Strictly ignores Draft, Pending Approval, Rejected, Cancelled, and Published posts.
 */
export async function runDueScheduledPosts(clientId = DEFAULT_CLIENT_ID) {
  const all = await fetchAllClientPosts(clientId);
  const nowMs = Date.now();
  const due = all.filter(
    (p) =>
      ['approved', 'scheduled'].includes(p.status) &&
      Boolean(p.approved_by) &&
      p.scheduled_at &&
      Date.parse(p.scheduled_at) <= nowMs
  );

  const results = [];
  for (const post of due) {
    try {
      results.push(await publishScheduledPostNow({ clientId, postId: post.id, actor: 'durable_scheduler' }));
    } catch (err) {
      results.push({ ok: false, post_id: post.id, error: err.message });
    }
  }
  return { ok: true, checked: all.length, due: due.length, results };
}
