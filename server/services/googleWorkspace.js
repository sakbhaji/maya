import crypto from 'crypto';
import { config, isComposioConfigured, isGoogleOAuthConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';

const COMPOSIO_API_BASE = (process.env.COMPOSIO_BASE_URL || 'https://backend.composio.dev/api/v3.1').replace(/\/+$/, '');

const GOOGLE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/contacts',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/analytics.readonly',
  'https://www.googleapis.com/auth/adwords',
];

function getEncryptionKey() {
  const secret =
    config.googleTokenEncryptionKey ||
    (config.googleClientSecret ? `${config.googleClientSecret}:${config.supabaseKey || ''}` : '');
  if (!secret) {
    throw new Error('GOOGLE_TOKEN_ENCRYPTION_KEY or GOOGLE_CLIENT_SECRET must be configured.');
  }
  return crypto.createHash('sha256').update(secret).digest();
}

export function createGoogleOAuthState() {
  const nonce = crypto.randomBytes(16).toString('hex');
  const ts = String(Date.now());
  const payload = `${nonce}.${ts}`;
  const sig = crypto.createHmac('sha256', getEncryptionKey()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

export function verifyGoogleOAuthState(state, expectedState = '', maxAgeMs = 10 * 60 * 1000) {
  const raw = String(state || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 3) return false;
  const [nonce, tsStr, sig] = parts;
  if (!nonce || !/^\d+$/.test(tsStr) || !/^[0-9a-f]{64}$/i.test(sig || '')) return false;
  const age = Date.now() - Number(tsStr);
  if (age < 0 || age > maxAgeMs) return false;
  const payload = `${nonce}.${tsStr}`;
  const expectedSig = crypto.createHmac('sha256', getEncryptionKey()).update(payload).digest('hex');
  try {
    const a = Buffer.from(sig, 'hex');
    const b = Buffer.from(expectedSig, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    if (expectedState) {
      const c = Buffer.from(raw, 'utf8');
      const d = Buffer.from(String(expectedState), 'utf8');
      if (c.length !== d.length || !crypto.timingSafeEqual(c, d)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function encryptToken(plainText) {
  if (!plainText) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptToken(payload) {
  if (!payload || !payload.includes(':')) return '';
  const [ivHex, tagHex, encHex] = payload.split(':');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function resolveRedirectUri(origin = '') {
  if (config.googleRedirectUri) return config.googleRedirectUri;
  let base = (origin || config.publicBaseUrl || 'https://www.gurujitravel.online').replace(/\/+$/, '');
  if (/^https?:\/\/gurujitravel\.online$/i.test(base)) {
    base = 'https://www.gurujitravel.online';
  }
  return `${base}/api/google/callback`;
}

export function getGoogleAuthUrl(origin = '', state = '') {
  if (!isGoogleOAuthConfigured) {
    throw new Error('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured in environment variables.');
  }
  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: resolveRedirectUri(origin),
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent select_account',
    include_granted_scopes: 'true',
    scope: GOOGLE_SCOPES.join(' '),
  });
  if (state) params.set('state', state);
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function handleGoogleOAuthCallback(code, origin = '') {
  if (!isGoogleOAuthConfigured) {
    throw new Error('Google OAuth credentials are missing.');
  }
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: resolveRedirectUri(origin),
      grant_type: 'authorization_code',
    }),
  });
  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(tokenData.error_description || tokenData.error || 'Google token exchange failed.');
  }

  const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const profile = await profileRes.json().catch(() => ({}));
  const email = String(profile.email || '').toLowerCase();
  if (!email) throw new Error('Could not retrieve Google account email.');

  const expiresAt = new Date(Date.now() + Number(tokenData.expires_in || 3500) * 1000).toISOString();
  const scopes = String(tokenData.scope || GOOGLE_SCOPES.join(' ')).split(/\s+/).filter(Boolean);

  if (supabase) {
    const existing = await supabase
      .from('google_accounts')
      .select('id, refresh_token_encrypted')
      .eq('email', email)
      .maybeSingle();

    const refreshEncrypted = tokenData.refresh_token
      ? encryptToken(tokenData.refresh_token)
      : existing?.data?.refresh_token_encrypted || '';

    const upsertPayload = {
      email,
      display_name: profile.name || email,
      avatar_url: profile.picture || null,
      access_token_encrypted: encryptToken(tokenData.access_token),
      refresh_token_encrypted: refreshEncrypted,
      token_expires_at: expiresAt,
      scopes,
      status: 'connected',
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from('google_accounts')
      .upsert(upsertPayload, { onConflict: 'email' });
    if (error) {
      console.error('Supabase google_accounts upsert error:', error.message);
    }
  }

  return { email, displayName: profile.name || email, connected: true };
}

export async function listConnectedGoogleAccounts() {
  if (!supabase) {
    return { configured: isGoogleOAuthConfigured, accounts: [] };
  }
  const { data, error } = await supabase
    .from('google_accounts')
    .select('email, display_name, avatar_url, status, updated_at, scopes')
    .eq('status', 'connected')
    .order('updated_at', { ascending: false });

  if (error) {
    return { configured: isGoogleOAuthConfigured, accounts: [], warning: error.message };
  }
  return { configured: isGoogleOAuthConfigured, accounts: data || [] };
}

export async function disconnectGoogleAccount(email) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!cleanEmail) throw new Error('Account email is required.');

  const { error } = await supabase.from('google_accounts').delete().eq('email', cleanEmail);
  if (error) throw new Error(error.message);
  await supabase.from('google_workspace_cache').delete().eq('account_email', cleanEmail);
  return { disconnected: true, email: cleanEmail };
}

async function getValidAccessToken(accountEmail = '') {
  if (!supabase) throw new Error('Supabase is required to load stored Google tokens.');
  let query = supabase
    .from('google_accounts')
    .select('*')
    .eq('status', 'connected')
    .order('updated_at', { ascending: false });

  if (accountEmail) {
    query = query.eq('email', String(accountEmail).toLowerCase().trim());
  }
  const { data, error } = await query.limit(1);
  if (error) throw new Error(error.message);
  const account = data?.[0];
  if (!account) {
    throw new Error('No connected Google account found. Please click "Connect Google Account" on the dashboard.');
  }

  const now = Date.now();
  const expiresMs = account.token_expires_at ? new Date(account.token_expires_at).getTime() : 0;
  if (account.access_token_encrypted && expiresMs - now > 120_000) {
    const accessToken = decryptToken(account.access_token_encrypted);
    if (accessToken) return { accessToken, account };
  }

  const refreshToken = decryptToken(account.refresh_token_encrypted);
  if (!refreshToken) {
    throw new Error(`Refresh token missing for ${account.email}. Please reconnect Google Account.`);
  }

  const refreshRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const refreshed = await refreshRes.json().catch(() => ({}));
  if (!refreshRes.ok || !refreshed.access_token) {
    throw new Error(refreshed.error_description || 'Failed to refresh Google access token.');
  }

  const newExpiresAt = new Date(Date.now() + Number(refreshed.expires_in || 3500) * 1000).toISOString();
  await supabase
    .from('google_accounts')
    .update({
      access_token_encrypted: encryptToken(refreshed.access_token),
      token_expires_at: newExpiresAt,
      updated_at: new Date().toISOString(),
    })
    .eq('email', account.email);

  return { accessToken: refreshed.access_token, account };
}

async function googleFetchJson(url, accessToken, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(options.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message || json?.error_description || `Google API error (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return json;
}

// 1. GMAIL (Calm Important-First Display Rule)
async function fetchGmailMetrics(accessToken) {
  try {
    const [unreadList, importantList, promoList, enquiryList, sentRecent] = await Promise.all([
      googleFetchJson(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages?q=is:unread+in:inbox&maxResults=100',
        accessToken
      ),
      googleFetchJson(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages?q=is:unread+is:important+-category:promotions+-category:social&maxResults=8',
        accessToken
      ),
      googleFetchJson(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages?q=(category:promotions+OR+category:social+OR+in:spam)+older_than:1d&maxResults=50',
        accessToken
      ),
      googleFetchJson(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages?q=is:unread+(flight+OR+visa+OR+booking+OR+ticket+OR+quote+OR+travel)&maxResults=30',
        accessToken
      ),
      googleFetchJson(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages?q=in:sent+newer_than:7d&maxResults=50',
        accessToken
      ),
    ]);

    const importantIds = (importantList.messages || []).slice(0, 5).map((m) => m.id);
    const importantDetails = await Promise.all(
      importantIds.map((id) =>
        googleFetchJson(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
          accessToken
        ).catch(() => null)
      )
    );

    const importantEmails = importantDetails.filter(Boolean).map((m) => {
      const hdrs = m.payload?.headers || [];
      const getH = (n) => hdrs.find((h) => h.name?.toLowerCase() === n.toLowerCase())?.value || '';
      return {
        id: m.id,
        threadId: m.threadId,
        from: getH('From'),
        subject: getH('Subject') || '(No Subject)',
        date: getH('Date'),
        snippet: String(m.snippet || '').slice(0, 160),
      };
    });

    const cleanupMessageIds = (promoList.messages || []).map((m) => m.id);
    const cleanupCount = Number(promoList.resultSizeEstimate || cleanupMessageIds.length || 0);
    const unreadCount = Number(unreadList.resultSizeEstimate || (unreadList.messages || []).length || 0);
    const customerEnquiries = Number(enquiryList.resultSizeEstimate || (enquiryList.messages || []).length || 0);
    const awaitingReplies = Math.max(importantEmails.length, customerEnquiries);
    const aiRepliedCount = 0; // Incremented when JARVIS sends Gmail replies

    let calmSummary = 'Inbox is calm — no urgent emails need your attention right now.';
    if (importantEmails.length > 0 && cleanupCount > 0) {
      calmSummary = `You have ${importantEmails.length} important email(s) to read. Also ${cleanupCount} promotional/unnecessary emails are ready for cleanup — approve to delete?`;
    } else if (importantEmails.length > 0) {
      calmSummary = `You have ${importantEmails.length} important email(s) that need your attention.`;
    } else if (cleanupCount > 0) {
      calmSummary = `No urgent emails right now. You have ${cleanupCount} promotional/unnecessary emails — can I delete them?`;
    }

    return {
      status: 'connected',
      unreadCount,
      importantCount: importantEmails.length,
      importantEmails,
      customerEnquiries,
      awaitingReplies,
      aiRepliedCount,
      sentLast7d: Number(sentRecent.resultSizeEstimate || (sentRecent.messages || []).length || 0),
      cleanupCount,
      cleanupMessageIds,
      calmSummary,
    };
  } catch (err) {
    return { status: 'error', error: err.message, importantEmails: [], cleanupMessageIds: [] };
  }
}

// 2. GOOGLE CALENDAR
async function fetchCalendarMetrics(accessToken) {
  try {
    const now = new Date();
    const endOfWeek = new Date(now.getTime() + 7 * 86400_000);
    const url =
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?` +
      new URLSearchParams({
        timeMin: now.toISOString(),
        timeMax: endOfWeek.toISOString(),
        singleEvents: true,
        orderBy: 'startTime',
        maxResults: '25',
      }).toString();

    const data = await googleFetchJson(url, accessToken);
    const items = Array.isArray(data.items) ? data.items : [];
    const todayStr = now.toISOString().slice(0, 10);

    const events = items.map((ev) => {
      const start = ev.start?.dateTime || ev.start?.date || '';
      const end = ev.end?.dateTime || ev.end?.date || '';
      return {
        id: ev.id,
        summary: ev.summary || '(Untitled Event)',
        start,
        end,
        location: ev.location || '',
        meetLink: ev.hangoutLink || '',
        isToday: start.startsWith(todayStr),
      };
    });

    const todayMeetings = events.filter((e) => e.isToday);
    const nextEvent = events[0] || null;
    let nextMeetingCountdown = null;
    if (nextEvent?.start) {
      const diffMins = Math.max(0, Math.round((new Date(nextEvent.start).getTime() - now.getTime()) / 60000));
      nextMeetingCountdown = {
        summary: nextEvent.summary,
        start: nextEvent.start,
        minutesUntil: diffMins,
      };
    }

    // Calculate simple available 1-hour slots today between 9:00 and 18:00 local server/UTC estimate
    const busyHours = new Set(
      todayMeetings
        .map((m) => (m.start.includes('T') ? new Date(m.start).getHours() : null))
        .filter((h) => h !== null)
    );
    const availableSlots = [];
    for (let hr = 9; hr <= 17; hr++) {
      if (!busyHours.has(hr)) {
        availableSlots.push(`${String(hr).padStart(2, '0')}:00 - ${String(hr + 1).padStart(2, '0')}:00`);
      }
    }

    return {
      status: 'connected',
      todayCount: todayMeetings.length,
      upcomingCount: events.length,
      remindersCount: events.filter((e) => !e.start.includes('T')).length,
      nextMeeting: nextMeetingCountdown,
      availableSlots: availableSlots.slice(0, 5),
      events: events.slice(0, 8),
    };
  } catch (err) {
    return { status: 'error', error: err.message, events: [], availableSlots: [] };
  }
}

// 3. GOOGLE CONTACTS (People API)
async function fetchContactsMetrics(accessToken) {
  try {
    const data = await googleFetchJson(
      'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,phoneNumbers,metadata&pageSize=200&sortOrder=LAST_MODIFIED_DESCENDING',
      accessToken
    );
    const connections = Array.isArray(data.connections) ? data.connections : [];
    const totalContacts = Number(data.totalPeople || data.totalItems || connections.length || 0);

    const seenKeys = new Set();
    let duplicateCount = 0;
    const recentContacts = [];
    const thirtyDaysAgo = Date.now() - 30 * 86400_000;
    let newCustomerContacts = 0;

    for (const c of connections) {
      const name = c.names?.[0]?.displayName || 'Unnamed Contact';
      const email = (c.emailAddresses?.[0]?.value || '').toLowerCase();
      const phone = (c.phoneNumbers?.[0]?.value || '').replace(/\D/g, '');
      const key = email || phone || name.toLowerCase();
      if (key && seenKeys.has(key)) {
        duplicateCount += 1;
      } else if (key) {
        seenKeys.add(key);
      }

      const updated = c.metadata?.sources?.[0]?.updateTime;
      if (updated && new Date(updated).getTime() >= thirtyDaysAgo) {
        newCustomerContacts += 1;
      }

      if (recentContacts.length < 6) {
        recentContacts.push({
          resourceName: c.resourceName,
          name,
          email: c.emailAddresses?.[0]?.value || '',
          phone: c.phoneNumbers?.[0]?.value || '',
        });
      }
    }

    return {
      status: 'connected',
      totalContacts,
      newCustomerContacts,
      duplicateCount,
      recentContacts,
    };
  } catch (err) {
    return { status: 'error', error: err.message, recentContacts: [] };
  }
}

// 4. GOOGLE DRIVE
async function fetchDriveMetrics(accessToken) {
  try {
    const [about, recentFiles, folderList] = await Promise.all([
      googleFetchJson(
        'https://www.googleapis.com/drive/v3/about?fields=storageQuota',
        accessToken
      ),
      googleFetchJson(
        'https://www.googleapis.com/drive/v3/files?pageSize=25&orderBy=modifiedTime+desc&q=trashed=false&fields=files(id,name,mimeType,size,modifiedTime,webViewLink)',
        accessToken
      ),
      googleFetchJson(
        "https://www.googleapis.com/drive/v3/files?pageSize=50&q=mimeType='application/vnd.google-apps.folder'+and+trashed=false&fields=files(id,name)",
        accessToken
      ),
    ]);

    const quota = about.storageQuota || {};
    const usedBytes = Number(quota.usage || 0);
    const limitBytes = Number(quota.limit || 15 * 1024 ** 3);
    const storagePercent = limitBytes > 0 ? Math.min(100, Number(((usedBytes / limitBytes) * 100).toFixed(1))) : 0;
    const files = Array.isArray(recentFiles.files) ? recentFiles.files : [];
    const folders = Array.isArray(folderList.files) ? folderList.files : [];

    const largeFiles = files.filter((f) => Number(f.size || 0) > 10 * 1024 * 1024);
    const nameCounts = new Map();
    for (const f of files) {
      const k = String(f.name || '').toLowerCase();
      nameCounts.set(k, (nameCounts.get(k) || 0) + 1);
    }
    const duplicateFilesCount = Array.from(nameCounts.values()).filter((n) => n > 1).length;

    const importantBusinessDocs = files
      .filter((f) => /invoice|visa|ticket|booking|passport|itinerary|sheet|report|lead|client/i.test(f.name || ''))
      .slice(0, 5);

    return {
      status: 'connected',
      totalFilesSampled: files.length,
      totalFolders: folders.length,
      storageUsedGb: Number((usedBytes / 1024 ** 3).toFixed(2)),
      storageLimitGb: Number((limitBytes / 1024 ** 3).toFixed(2)),
      storagePercent,
      largeOrDuplicateCount: largeFiles.length + duplicateFilesCount,
      recentDocuments: files.slice(0, 6).map((f) => ({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        modifiedTime: f.modifiedTime,
        webViewLink: f.webViewLink,
      })),
      importantBusinessDocs: importantBusinessDocs.map((f) => ({
        id: f.id,
        name: f.name,
        webViewLink: f.webViewLink,
      })),
    };
  } catch (err) {
    return { status: 'error', error: err.message, recentDocuments: [], importantBusinessDocs: [] };
  }
}

// 5. GOOGLE SHEETS
async function fetchSheetsMetrics(accessToken) {
  try {
    const sheetsRes = await googleFetchJson(
      "https://www.googleapis.com/drive/v3/files?pageSize=15&q=mimeType='application/vnd.google-apps.spreadsheet'+and+trashed=false&orderBy=modifiedTime+desc&fields=files(id,name,modifiedTime,webViewLink)",
      accessToken
    );
    const spreadsheets = Array.isArray(sheetsRes.files) ? sheetsRes.files : [];

    let totalLeads = 0;
    let lastSyncTime = null;
    let failedSyncs = 0;
    if (supabase) {
      const [leadsCount, syncLogs] = await Promise.all([
        supabase.from('leads').select('id', { count: 'exact', head: true }),
        supabase
          .from('ai_agent_tasks')
          .select('status, created_at')
          .ilike('task_title', '%sheet%')
          .order('created_at', { ascending: false })
          .limit(10),
      ]);
      totalLeads = Number(leadsCount.count || 0);
      const logs = syncLogs.data || [];
      lastSyncTime = logs[0]?.created_at || null;
      failedSyncs = logs.filter((l) => String(l.status || '').toLowerCase() === 'failed').length;
    }

    return {
      status: 'connected',
      connectedSpreadsheetsCount: spreadsheets.length,
      spreadsheets: spreadsheets.slice(0, 5),
      totalLeadsRecords: totalLeads,
      lastSyncTime,
      pendingSyncs: 0,
      failedSyncs,
    };
  } catch (err) {
    return { status: 'error', error: err.message, spreadsheets: [] };
  }
}

// 6. GOOGLE TASKS
async function fetchTasksMetrics(accessToken) {
  try {
    const listsRes = await googleFetchJson(
      'https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=10',
      accessToken
    );
    const lists = Array.isArray(listsRes.items) ? listsRes.items : [];
    const primaryList = lists[0];
    if (!primaryList) {
      return {
        status: 'connected',
        todayCount: 0,
        upcomingCount: 0,
        completedCount: 0,
        overdueCount: 0,
        items: [],
      };
    }

    const tasksRes = await googleFetchJson(
      `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(primaryList.id)}/tasks?showCompleted=true&maxResults=50`,
      accessToken
    );
    const allTasks = Array.isArray(tasksRes.items) ? tasksRes.items : [];
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);

    let todayCount = 0;
    let upcomingCount = 0;
    let completedCount = 0;
    let overdueCount = 0;
    const activeItems = [];

    for (const t of allTasks) {
      if (t.status === 'completed') {
        completedCount += 1;
        continue;
      }
      const dueStr = t.due ? t.due.slice(0, 10) : '';
      let isOverdue = false;
      if (dueStr && dueStr < todayStr) {
        overdueCount += 1;
        isOverdue = true;
      } else if (dueStr === todayStr) {
        todayCount += 1;
      } else {
        upcomingCount += 1;
      }
      activeItems.push({
        id: t.id,
        taskListId: primaryList.id,
        title: t.title || '(Untitled Task)',
        due: dueStr || null,
        overdue: isOverdue,
      });
    }

    return {
      status: 'connected',
      taskListId: primaryList.id,
      todayCount,
      upcomingCount,
      completedCount,
      overdueCount,
      items: activeItems.slice(0, 8),
    };
  } catch (err) {
    return { status: 'error', error: err.message, items: [] };
  }
}

// 7. GOOGLE ADS
async function fetchGoogleAdsMetrics(accessToken) {
  if (!config.googleAdsDeveloperToken || !config.googleAdsCustomerId) {
    return {
      status: 'pending',
      message: 'Add GOOGLE_ADS_DEVELOPER_TOKEN and GOOGLE_ADS_CUSTOMER_ID to load live Google Ads.',
      activeCampaigns: 0,
      dailyBudget: 0,
      totalSpend: 0,
      clicks: 0,
      impressions: 0,
      ctr: 0,
      cpc: 0,
      conversions: 0,
      costPerConversion: 0,
      recommendations: [],
    };
  }

  try {
    const query = `
      SELECT
        campaign.id,
        campaign.name,
        campaign.status,
        campaign_budget.amount_micros,
        metrics.cost_micros,
        metrics.clicks,
        metrics.impressions,
        metrics.conversions
      FROM campaign
      WHERE segments.date DURING LAST_30_DAYS
      LIMIT 25
    `;
    const data = await googleFetchJson(
      `https://googleads.googleapis.com/v18/customers/${config.googleAdsCustomerId}/googleAds:search`,
      accessToken,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'developer-token': config.googleAdsDeveloperToken,
        },
        body: JSON.stringify({ query }),
      }
    );

    const rows = Array.isArray(data.results) ? data.results : [];
    let activeCampaigns = 0;
    let dailyBudget = 0;
    let totalSpend = 0;
    let clicks = 0;
    let impressions = 0;
    let conversions = 0;

    for (const r of rows) {
      if (r.campaign?.status === 'ENABLED') activeCampaigns += 1;
      dailyBudget += Number(r.campaignBudget?.amountMicros || 0) / 1e6;
      totalSpend += Number(r.metrics?.costMicros || 0) / 1e6;
      clicks += Number(r.metrics?.clicks || 0);
      impressions += Number(r.metrics?.impressions || 0);
      conversions += Number(r.metrics?.conversions || 0);
    }

    const ctr = impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0;
    const cpc = clicks > 0 ? Number((totalSpend / clicks).toFixed(2)) : 0;
    const costPerConversion = conversions > 0 ? Number((totalSpend / conversions).toFixed(2)) : 0;

    return {
      status: 'connected',
      activeCampaigns,
      dailyBudget: Number(dailyBudget.toFixed(2)),
      totalSpend: Number(totalSpend.toFixed(2)),
      clicks,
      impressions,
      ctr,
      cpc,
      conversions: Number(conversions.toFixed(1)),
      costPerConversion,
      recommendations:
        conversions > 0
          ? [`Google Ads CPA is $${costPerConversion} across ${activeCampaigns} active campaign(s). Ask JARVIS before scaling budgets.`]
          : ['Review search keyword match types and conversion tracking before increasing spend.'],
    };
  } catch (err) {
    return { status: 'error', error: err.message, recommendations: [] };
  }
}

// 8. GOOGLE ANALYTICS (GA4)
async function fetchAnalyticsMetrics(accessToken) {
  if (!config.ga4PropertyId) {
    return {
      status: 'pending',
      message: 'Add GA4_PROPERTY_ID in environment variables to load live website analytics.',
      visitors: 0,
      activeUsers: 0,
      conversions: 0,
      engagementRate: 0,
      trafficSources: [],
      popularPages: [],
      dailyTrend: [],
    };
  }

  try {
    const property = config.ga4PropertyId.replace(/^properties\//, '');
    const [trendRes, sourceRes, pagesRes] = await Promise.all([
      googleFetchJson(
        `https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport`,
        accessToken,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dateRanges: [{ startDate: '14daysAgo', endDate: 'today' }],
            dimensions: [{ name: 'date' }],
            metrics: [
              { name: 'totalUsers' },
              { name: 'activeUsers' },
              { name: 'conversions' },
              { name: 'engagementRate' },
            ],
            orderBys: [{ dimension: { dimensionName: 'date' } }],
          }),
        }
      ),
      googleFetchJson(
        `https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport`,
        accessToken,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dateRanges: [{ startDate: '30daysAgo', endDate: 'today' }],
            dimensions: [{ name: 'sessionDefaultChannelGroup' }],
            metrics: [{ name: 'sessions' }],
            limit: 6,
          }),
        }
      ),
      googleFetchJson(
        `https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport`,
        accessToken,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dateRanges: [{ startDate: '30daysAgo', endDate: 'today' }],
            dimensions: [{ name: 'pagePath' }],
            metrics: [{ name: 'screenPageViews' }],
            limit: 5,
          }),
        }
      ),
    ]);

    const dailyTrend = (trendRes.rows || []).map((r) => {
      const rawDate = r.dimensionValues?.[0]?.value || '';
      const label = rawDate.length === 8 ? `${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}` : rawDate;
      return {
        date: label,
        visitors: Number(r.metricValues?.[0]?.value || 0),
        activeUsers: Number(r.metricValues?.[1]?.value || 0),
        conversions: Number(r.metricValues?.[2]?.value || 0),
      };
    });

    const visitors = dailyTrend.reduce((s, d) => s + d.visitors, 0);
    const activeUsers = dailyTrend.reduce((s, d) => s + d.activeUsers, 0);
    const conversions = dailyTrend.reduce((s, d) => s + d.conversions, 0);
    const avgEng =
      (trendRes.rows || []).length > 0
        ? ((trendRes.rows || []).reduce((s, r) => s + Number(r.metricValues?.[3]?.value || 0), 0) /
            trendRes.rows.length) *
          100
        : 0;

    return {
      status: 'connected',
      visitors,
      activeUsers,
      conversions,
      engagementRate: Number(avgEng.toFixed(1)),
      trafficSources: (sourceRes.rows || []).map((r) => ({
        name: r.dimensionValues?.[0]?.value || 'Direct',
        value: Number(r.metricValues?.[0]?.value || 0),
      })),
      popularPages: (pagesRes.rows || []).map((r) => ({
        path: r.dimensionValues?.[0]?.value || '/',
        views: Number(r.metricValues?.[0]?.value || 0),
      })),
      dailyTrend,
    };
  } catch (err) {
    return { status: 'error', error: err.message, trafficSources: [], popularPages: [], dailyTrend: [] };
  }
}

async function fetchComposioGoogleAccounts() {
  if (!isComposioConfigured) return {};
  try {
    const res = await fetch(`${COMPOSIO_API_BASE}/connected_accounts?limit=100`, {
      headers: { 'x-api-key': config.composioApiKey, Accept: 'application/json' },
    });
    if (!res.ok) return {};
    const json = await res.json().catch(() => ({}));
    const items = Array.isArray(json.items) ? json.items : Array.isArray(json.data) ? json.data : [];
    const map = {};
    for (const item of items) {
      const status = String(item.status || '').toUpperCase();
      if (!['ACTIVE', 'CONNECTED'].includes(status)) continue;
      const slug = String(item.toolkit?.slug || item.appName || item.integrationId || '').toLowerCase();
      if (!slug) continue;
      if (!map[slug]) {
        map[slug] = {
          id: item.id,
          userId: item.user_id || item.userId || item.entityId || 'guruji-travel-admin',
          slug,
          email: item.connectionParams?.email || item.memberInfo?.email || null,
        };
      }
    }
    return map;
  } catch {
    return {};
  }
}

async function executeComposioTool(toolSlug, account, args = {}) {
  if (!isComposioConfigured || !account?.id) {
    throw new Error(`Composio account not connected for ${toolSlug}.`);
  }
  const res = await fetch(`${COMPOSIO_API_BASE}/tools/execute/${encodeURIComponent(toolSlug)}`, {
    method: 'POST',
    headers: {
      'x-api-key': config.composioApiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      connected_account_id: account.id,
      user_id: account.userId || 'guruji-travel-admin',
      arguments: args,
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.successful === false) {
    throw new Error(json.error || json.message || `Composio ${toolSlug} failed (${res.status})`);
  }
  return json.data || json.response_data || json;
}

async function fetchComposioGmailMetrics(gmailAccount) {
  if (!gmailAccount) return { status: 'disconnected', importantEmails: [], cleanupMessageIds: [] };
  try {
    const [inboxRes, promoRes] = await Promise.all([
      executeComposioTool('GMAIL_FETCH_EMAILS', gmailAccount, {
        max_results: 20,
        q: 'in:inbox',
      }).catch(() => ({})),
      executeComposioTool('GMAIL_FETCH_EMAILS', gmailAccount, {
        max_results: 30,
        q: '(category:promotions OR category:social OR in:spam) older_than:1d',
      }).catch(() => ({})),
    ]);

    const rawMessages = Array.isArray(inboxRes.messages)
      ? inboxRes.messages
      : Array.isArray(inboxRes.response_data?.messages)
      ? inboxRes.response_data.messages
      : [];

    const normalized = rawMessages.map((m) => {
      const labelIds = Array.isArray(m.labelIds) ? m.labelIds : [];
      const subject = m.subject || m.payload?.headers?.find?.((h) => h.name?.toLowerCase() === 'subject')?.value || '(No Subject)';
      const from = m.sender || m.from || m.payload?.headers?.find?.((h) => h.name?.toLowerCase() === 'from')?.value || '';
      const date = m.messageTimestamp || m.date || '';
      const snippet = String(m.preview?.body || m.snippet || m.messageText || '').replace(/\s+/g, ' ').slice(0, 160);
      const isUnread = labelIds.includes('UNREAD') || m.isUnread === true;
      const isPromo = labelIds.includes('CATEGORY_PROMOTIONS') || labelIds.includes('CATEGORY_SOCIAL') || labelIds.includes('SPAM');
      const isEnquiry = /flight|visa|booking|ticket|quote|travel|toronto|delhi|canada|india|package/i.test(`${subject} ${snippet}`);
      return {
        id: m.messageId || m.id || '',
        threadId: m.threadId || '',
        from,
        subject,
        date,
        snippet,
        isUnread,
        isPromo,
        isEnquiry,
      };
    });

    const unreadEmails = normalized.filter((m) => m.isUnread);
    const importantEmails = normalized.filter((m) => !m.isPromo).slice(0, 6);
    const customerEnquiries = normalized.filter((m) => m.isEnquiry).length;

    const promoMessages = Array.isArray(promoRes.messages)
      ? promoRes.messages
      : Array.isArray(promoRes.response_data?.messages)
      ? promoRes.response_data.messages
      : [];
    const cleanupMessageIds = promoMessages.map((m) => m.messageId || m.id).filter(Boolean);
    const cleanupCount = cleanupMessageIds.length;

    let calmSummary = 'Inbox is calm — no urgent emails right now.';
    if (importantEmails.length > 0 && cleanupCount > 0) {
      calmSummary = `You have ${importantEmails.length} recent important email(s) (via Composio Gmail) and ${cleanupCount} promotional email(s) ready for cleanup.`;
    } else if (importantEmails.length > 0) {
      calmSummary = `You have ${importantEmails.length} recent important email(s) in Gmail (via Composio).`;
    } else if (cleanupCount > 0) {
      calmSummary = `No urgent emails right now. ${cleanupCount} promotional email(s) can be cleaned up with your approval.`;
    }

    return {
      status: 'connected',
      provider: 'composio',
      unreadCount: unreadEmails.length,
      importantCount: importantEmails.length,
      importantEmails,
      customerEnquiries,
      awaitingReplies: Math.max(unreadEmails.filter((m) => !m.isPromo).length, customerEnquiries),
      aiRepliedCount: 0,
      cleanupCount,
      cleanupMessageIds,
      calmSummary,
    };
  } catch (err) {
    return { status: 'error', provider: 'composio', error: err.message, importantEmails: [], cleanupMessageIds: [] };
  }
}

async function fetchComposioCalendarMetrics(calAccount) {
  if (!calAccount) return { status: 'disconnected', events: [], availableSlots: [] };
  try {
    const now = new Date();
    const endOfWeek = new Date(now.getTime() + 7 * 86400_000);
    const res = await executeComposioTool('GOOGLECALENDAR_FIND_EVENT', calAccount, {
      calendar_id: 'primary',
      timeMin: now.toISOString(),
      timeMax: endOfWeek.toISOString(),
      single_events: true,
      order_by: 'startTime',
      max_results: 20,
    });
    const items = Array.isArray(res.items)
      ? res.items
      : Array.isArray(res.events)
      ? res.events
      : Array.isArray(res.data?.items)
      ? res.data.items
      : [];
    const todayStr = now.toISOString().slice(0, 10);
    const events = items.map((ev) => {
      const start = ev.start?.dateTime || ev.start?.date || ev.start || '';
      const end = ev.end?.dateTime || ev.end?.date || ev.end || '';
      return {
        id: ev.id || '',
        summary: ev.summary || '(Untitled Event)',
        start,
        end,
        location: ev.location || '',
        meetLink: ev.hangoutLink || '',
        isToday: String(start).startsWith(todayStr),
      };
    });
    const todayMeetings = events.filter((e) => e.isToday);
    const nextEvent = events[0] || null;
    return {
      status: 'connected',
      provider: 'composio',
      todayCount: todayMeetings.length,
      upcomingCount: events.length,
      remindersCount: events.filter((e) => !String(e.start).includes('T')).length,
      nextMeeting: nextEvent
        ? {
            summary: nextEvent.summary,
            start: nextEvent.start,
            minutesUntil: Math.max(0, Math.round((new Date(nextEvent.start).getTime() - now.getTime()) / 60000)),
          }
        : null,
      availableSlots: [],
      events: events.slice(0, 8),
    };
  } catch (err) {
    return { status: 'error', provider: 'composio', error: err.message, events: [], availableSlots: [] };
  }
}

async function getComposioGoogleWorkspaceOverview() {
  const composioMap = await fetchComposioGoogleAccounts();
  const googleSlugs = ['gmail', 'googlecalendar', 'googlesheets', 'googledrive', 'googlecontacts', 'googletasks'].filter(
    (s) => Boolean(composioMap[s])
  );
  if (googleSlugs.length === 0) return null;

  const [gmail, calendar] = await Promise.all([
    fetchComposioGmailMetrics(composioMap.gmail),
    fetchComposioCalendarMetrics(composioMap.googlecalendar),
  ]);

  let totalLeads = 0;
  if (supabase) {
    try {
      const leadsCount = await supabase.from('leads').select('id', { count: 'exact', head: true });
      totalLeads = Number(leadsCount?.count || 0);
    } catch {
      totalLeads = 0;
    }
  }

  const sheets = composioMap.googlesheets
    ? {
        status: 'connected',
        provider: 'composio',
        connectedSpreadsheetsCount: 1,
        spreadsheets: [],
        totalLeadsRecords: totalLeads,
        lastSyncTime: null,
        pendingSyncs: 0,
        failedSyncs: 0,
      }
    : { status: 'disconnected', spreadsheets: [] };

  const accountLabel = composioMap.gmail?.email || composioMap.googlecalendar?.email || 'Connected via Composio';

  return {
    configured: true,
    connected: true,
    provider: 'composio',
    connectedServices: googleSlugs,
    activeAccount: {
      email: accountLabel,
      displayName: 'Google Workspace (Composio)',
      avatarUrl: null,
    },
    accounts: [
      {
        email: accountLabel,
        display_name: `Composio (${googleSlugs.join(', ')})`,
        status: 'connected',
      },
    ],
    syncedAt: new Date().toISOString(),
    services: {
      gmail,
      calendar,
      contacts: { status: composioMap.googlecontacts ? 'connected' : 'disconnected', recentContacts: [] },
      drive: { status: composioMap.googledrive ? 'connected' : 'disconnected', recentDocuments: [], importantBusinessDocs: [] },
      sheets,
      tasks: { status: composioMap.googletasks ? 'connected' : 'disconnected', items: [] },
      ads: { status: 'pending', message: 'Google Ads requires GOOGLE_ADS_DEVELOPER_TOKEN & GOOGLE_ADS_CUSTOMER_ID.' },
      analytics: { status: 'pending', message: 'Google Analytics requires GA4_PROPERTY_ID.' },
    },
  };
}

export async function getGoogleWorkspaceOverview(accountEmail = '') {
  const { configured, accounts } = await listConnectedGoogleAccounts();
  if (!configured || accounts.length === 0) {
    const composioOverview = await getComposioGoogleWorkspaceOverview();
    if (composioOverview) return composioOverview;

    if (!configured) {
      return {
        configured: false,
        connected: false,
        accounts: [],
        message: 'Connect Gmail / Calendar / Sheets in the Apps tab (Composio) or add GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET.',
        syncedAt: new Date().toISOString(),
      };
    }
    return {
      configured: true,
      connected: false,
      accounts: [],
      message: 'No Google account connected yet. Connect via Apps tab (Composio) or click "Connect Google Account".',
      syncedAt: new Date().toISOString(),
    };
  }

  try {
    const { accessToken, account } = await getValidAccessToken(accountEmail);
    const [gmail, calendar, contacts, drive, sheets, tasks, ads, analytics] = await Promise.all([
      fetchGmailMetrics(accessToken),
      fetchCalendarMetrics(accessToken),
      fetchContactsMetrics(accessToken),
      fetchDriveMetrics(accessToken),
      fetchSheetsMetrics(accessToken),
      fetchTasksMetrics(accessToken),
      fetchGoogleAdsMetrics(accessToken),
      fetchAnalyticsMetrics(accessToken),
    ]);

    const snapshot = {
      configured: true,
      connected: true,
      activeAccount: {
        email: account.email,
        displayName: account.display_name || account.email,
        avatarUrl: account.avatar_url || null,
      },
      accounts,
      syncedAt: new Date().toISOString(),
      services: { gmail, calendar, contacts, drive, sheets, tasks, ads, analytics },
    };

    if (supabase) {
      try {
        await supabase.from('google_workspace_cache').upsert(
          {
            account_email: account.email,
            snapshot_json: snapshot.services,
            synced_at: snapshot.syncedAt,
          },
          { onConflict: 'account_email' }
        );
      } catch {
        // Non-blocking cache write
      }
    }

    return snapshot;
  } catch (err) {
    // Graceful cache fallback if live fetch fails
    if (supabase && accounts[0]?.email) {
      const target = accountEmail || accounts[0].email;
      const { data } = await supabase
        .from('google_workspace_cache')
        .select('snapshot_json, synced_at')
        .eq('account_email', target)
        .maybeSingle();
      if (data?.snapshot_json) {
        return {
          configured: true,
          connected: true,
          cached: true,
          warning: err.message,
          activeAccount: { email: target, displayName: target },
          accounts,
          syncedAt: data.synced_at,
          services: data.snapshot_json,
        };
      }
    }
    return {
      configured: true,
      connected: false,
      accounts,
      error: err.message,
      syncedAt: new Date().toISOString(),
    };
  }
}

function sanitizeMimeHeader(value) {
  return String(value || '').replace(/[\r\n]+/g, ' ').trim();
}

function sanitizeMimeToken(value, fallback) {
  const clean = String(value || '').replace(/[\r\n"\\]+/g, '').trim();
  return clean || fallback;
}

export function buildRawMimeEmail({ to, subject, body, attachment = null }) {
  const safeTo = sanitizeMimeHeader(to);
  const safeSubject = sanitizeMimeHeader(subject);
  if (!attachment) {
    const lines = [
      `To: ${safeTo}`,
      `Subject: ${safeSubject}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'MIME-Version: 1.0',
      '',
      body || '',
    ];
    return Buffer.from(lines.join('\r\n')).toString('base64url');
  }

  const boundary = `guruji_boundary_${Date.now()}`;
  const safeMimeType = sanitizeMimeToken(attachment.mimeType, 'application/pdf');
  const safeFilename = sanitizeMimeToken(attachment.filename, 'document.pdf');
  const lines = [
    `To: ${safeTo}`,
    `Subject: ${safeSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    body || '',
    '',
    `--${boundary}`,
    `Content-Type: ${safeMimeType}; name="${safeFilename}"`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: attachment; filename="${safeFilename}"`,
    '',
    attachment.base64,
    `--${boundary}--`,
  ];
  return Buffer.from(lines.join('\r\n')).toString('base64url');
}

export async function executeGmailAction({
  accountEmail = '',
  action = 'read',
  messageId = '',
  messageIds = [],
  to = '',
  subject = '',
  body = '',
  attachment = null,
  approvedByClient = false,
}) {
  let accessToken = null;
  try {
    const tokenRes = await getValidAccessToken(accountEmail);
    accessToken = tokenRes.accessToken;
  } catch (oauthErr) {
    const composioMap = await fetchComposioGoogleAccounts();
    const gmailAcc = composioMap.gmail;
    if (!gmailAcc) throw oauthErr;

    if (action === 'read') {
      if (!messageId) throw new Error('messageId is required to read an email.');
      return executeComposioTool('GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID', gmailAcc, { message_id: messageId });
    }
    if (action === 'draft') {
      if (!to) throw new Error('Recipient "to" email is required.');
      return executeComposioTool('GMAIL_CREATE_EMAIL_DRAFT', gmailAcc, {
        recipient_email: to,
        subject: subject || '(No Subject)',
        body: body || '',
      });
    }
    if (action === 'send' || action === 'reply') {
      if (!to) throw new Error('Recipient "to" email is required.');
      return executeComposioTool('GMAIL_SEND_EMAIL', gmailAcc, {
        recipient_email: to,
        subject: subject || '(No Subject)',
        body: body || '',
      });
    }
    if (action === 'archive') {
      if (!messageId) throw new Error('messageId is required to archive.');
      return executeComposioTool('GMAIL_ADD_LABEL_TO_EMAIL', gmailAcc, {
        message_id: messageId,
        remove_label_ids: ['INBOX'],
      });
    }
    if (action === 'delete') {
      if (approvedByClient !== true) {
        throw new Error('Explicit client approval (approvedByClient: true) is required before deleting emails.');
      }
      if (!messageId) throw new Error('messageId is required to delete.');
      return executeComposioTool('GMAIL_MOVE_TO_TRASH', gmailAcc, { message_id: messageId });
    }
    if (action === 'bulk_cleanup_promotions') {
      if (approvedByClient !== true) {
        throw new Error('Explicit client approval (approvedByClient: true) is required before bulk deleting promotional emails.');
      }
      let ids = Array.isArray(messageIds) ? messageIds.filter(Boolean) : [];
      if (ids.length === 0) {
        const promoRes = await executeComposioTool('GMAIL_FETCH_EMAILS', gmailAcc, {
          max_results: 30,
          q: '(category:promotions OR category:social OR in:spam) older_than:1d',
        });
        const msgs = Array.isArray(promoRes.messages) ? promoRes.messages : [];
        ids = msgs.map((m) => m.messageId || m.id).filter(Boolean);
      }
      if (ids.length === 0) return { trashedCount: 0, message: 'No promotional/unnecessary emails left to delete.' };
      await Promise.all(
        ids.slice(0, 30).map((id) => executeComposioTool('GMAIL_MOVE_TO_TRASH', gmailAcc, { message_id: id }).catch(() => null))
      );
      return {
        provider: 'composio',
        trashedCount: Math.min(ids.length, 30),
        message: `Moved ${Math.min(ids.length, 30)} promotional/unnecessary emails to Trash via Composio Gmail.`,
      };
    }
    throw new Error(`Unsupported Gmail action: ${action}`);
  }

  if (action === 'read') {
    if (!messageId) throw new Error('messageId is required to read an email.');
    const msg = await googleFetchJson(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`,
      accessToken
    );
    const hdrs = msg.payload?.headers || [];
    const getH = (n) => hdrs.find((h) => h.name?.toLowerCase() === n.toLowerCase())?.value || '';
    return {
      id: msg.id,
      from: getH('From'),
      subject: getH('Subject'),
      date: getH('Date'),
      snippet: msg.snippet,
    };
  }

  if (action === 'draft') {
    if (!to) throw new Error('Recipient "to" email is required.');
    const raw = buildRawMimeEmail({ to, subject: subject || '(No Subject)', body, attachment });
    return googleFetchJson('https://gmail.googleapis.com/gmail/v1/users/me/drafts', accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { raw } }),
    });
  }

  if (action === 'send' || action === 'reply') {
    if (!to) throw new Error('Recipient "to" email is required.');
    const raw = buildRawMimeEmail({ to, subject: subject || '(No Subject)', body, attachment });
    return googleFetchJson('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
    });
  }

  if (action === 'archive') {
    if (!messageId) throw new Error('messageId is required to archive.');
    return googleFetchJson(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/modify`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ removeLabelIds: ['INBOX'] }),
      }
    );
  }

  if (action === 'delete') {
    if (approvedByClient !== true) {
      throw new Error('Explicit client approval (approvedByClient: true) is required before deleting emails.');
    }
    if (!messageId) throw new Error('messageId is required to delete.');
    return googleFetchJson(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/trash`,
      accessToken,
      { method: 'POST' }
    );
  }

  if (action === 'bulk_cleanup_promotions') {
    if (approvedByClient !== true) {
      throw new Error('Explicit client approval (approvedByClient: true) is required before bulk deleting promotional emails.');
    }
    let ids = Array.isArray(messageIds) ? messageIds.filter(Boolean) : [];
    if (ids.length === 0) {
      const promoList = await googleFetchJson(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages?q=(category:promotions+OR+category:social+OR+in:spam)+older_than:1d&maxResults=50',
        accessToken
      );
      ids = (promoList.messages || []).map((m) => m.id);
    }
    if (ids.length === 0) return { trashedCount: 0, message: 'No promotional/unnecessary emails left to delete.' };

    await Promise.all(
      ids.slice(0, 50).map((id) =>
        googleFetchJson(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}/trash`,
          accessToken,
          { method: 'POST' }
        ).catch(() => null)
      )
    );
    return { trashedCount: Math.min(ids.length, 50), message: `Moved ${Math.min(ids.length, 50)} promotional/unnecessary emails to Trash.` };
  }

  throw new Error(`Unsupported Gmail action: ${action}`);
}

export async function executeCalendarAction({
  accountEmail = '',
  action = 'schedule',
  eventId = '',
  summary = '',
  startTime = '',
  endTime = '',
  attendees = [],
  description = '',
  approvedByClient = false,
}) {
  let accessToken = null;
  try {
    const tokenRes = await getValidAccessToken(accountEmail);
    accessToken = tokenRes.accessToken;
  } catch (oauthErr) {
    const composioMap = await fetchComposioGoogleAccounts();
    const calAcc = composioMap.googlecalendar;
    if (!calAcc) throw oauthErr;

    if (action === 'schedule') {
      if (!summary || !startTime) throw new Error('summary and startTime (ISO) are required to schedule a meeting.');
      const end = endTime || new Date(new Date(startTime).getTime() + 30 * 60000).toISOString();
      return executeComposioTool('GOOGLECALENDAR_CREATE_EVENT', calAcc, {
        calendar_id: 'primary',
        summary,
        description,
        start_datetime: startTime,
        end_datetime: end,
        attendees: (Array.isArray(attendees) ? attendees : []).filter(Boolean),
      });
    }
    if (action === 'reschedule') {
      if (!eventId || !startTime) throw new Error('eventId and new startTime are required to reschedule.');
      const end = endTime || new Date(new Date(startTime).getTime() + 30 * 60000).toISOString();
      return executeComposioTool('GOOGLECALENDAR_PATCH_EVENT', calAcc, {
        calendar_id: 'primary',
        event_id: eventId,
        ...(summary ? { summary } : {}),
        start_datetime: startTime,
        end_datetime: end,
      });
    }
    if (action === 'cancel') {
      if (approvedByClient !== true) {
        throw new Error('Explicit client approval (approvedByClient: true) is required before cancelling a calendar event.');
      }
      if (!eventId) throw new Error('eventId is required to cancel.');
      return executeComposioTool('GOOGLECALENDAR_DELETE_EVENT', calAcc, {
        calendar_id: 'primary',
        event_id: eventId,
      });
    }
    throw new Error(`Unsupported Calendar action: ${action}`);
  }

  if (action === 'schedule') {
    if (!summary || !startTime) throw new Error('summary and startTime (ISO) are required to schedule a meeting.');
    const end = endTime || new Date(new Date(startTime).getTime() + 30 * 60000).toISOString();
    return googleFetchJson(
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          summary,
          description,
          start: { dateTime: startTime },
          end: { dateTime: end },
          attendees: (Array.isArray(attendees) ? attendees : [])
            .filter(Boolean)
            .map((e) => (typeof e === 'string' ? { email: e } : e)),
        }),
      }
    );
  }

  if (action === 'reschedule') {
    if (!eventId || !startTime) throw new Error('eventId and new startTime are required to reschedule.');
    const end = endTime || new Date(new Date(startTime).getTime() + 30 * 60000).toISOString();
    return googleFetchJson(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
      accessToken,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(summary ? { summary } : {}),
          start: { dateTime: startTime },
          end: { dateTime: end },
        }),
      }
    );
  }

  if (action === 'cancel') {
    if (approvedByClient !== true) {
      throw new Error('Explicit client approval (approvedByClient: true) is required before cancelling a calendar event.');
    }
    if (!eventId) throw new Error('eventId is required to cancel.');
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) throw new Error(`Calendar cancel failed (${res.status})`);
    return { cancelled: true, eventId };
  }

  throw new Error(`Unsupported Calendar action: ${action}`);
}

export async function executeContactsAction({
  accountEmail = '',
  action = 'search',
  query = '',
  name = '',
  email = '',
  phone = '',
}) {
  const { accessToken } = await getValidAccessToken(accountEmail);

  if (action === 'search') {
    const data = await googleFetchJson(
      `https://people.googleapis.com/v1/people:searchContacts?query=${encodeURIComponent(query || name || email || phone)}&readMask=names,emailAddresses,phoneNumbers`,
      accessToken
    );
    return {
      contacts: (data.results || []).map((r) => ({
        resourceName: r.person?.resourceName,
        name: r.person?.names?.[0]?.displayName || '',
        email: r.person?.emailAddresses?.[0]?.value || '',
        phone: r.person?.phoneNumbers?.[0]?.value || '',
      })),
    };
  }

  if (action === 'add') {
    if (!name) throw new Error('Contact name is required.');
    return googleFetchJson('https://people.googleapis.com/v1/people:createContact', accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        names: [{ givenName: name }],
        ...(email ? { emailAddresses: [{ value: email }] } : {}),
        ...(phone ? { phoneNumbers: [{ value: phone }] } : {}),
      }),
    });
  }

  throw new Error(`Unsupported Contacts action: ${action}`);
}

export async function executeTasksAction({
  accountEmail = '',
  action = 'create',
  taskListId = '@default',
  taskId = '',
  title = '',
  notes = '',
  due = '',
}) {
  const { accessToken } = await getValidAccessToken(accountEmail);

  if (action === 'create') {
    if (!title) throw new Error('Task title is required.');
    return googleFetchJson(
      `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(taskListId)}/tasks`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          ...(notes ? { notes } : {}),
          ...(due ? { due: new Date(due).toISOString() } : {}),
        }),
      }
    );
  }

  if (action === 'complete') {
    if (!taskId) throw new Error('taskId is required to complete a task.');
    return googleFetchJson(
      `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`,
      accessToken,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'completed' }),
      }
    );
  }

  throw new Error(`Unsupported Tasks action: ${action}`);
}
