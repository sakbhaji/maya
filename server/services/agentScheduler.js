import { config } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { agentStore, DEFAULT_CLIENT_ID } from './agentStore.js';
import { generateMarketingPoster, sendWhatsAppImagePreview } from './posterStudio.js';
import { sendDailyOwnerReport } from './dailyReportService.js';
import { sendWhatsAppTemplate } from '../routes/whatsapp.js';
import { runDueScheduledPosts } from './contentCalendarService.js';

export function getLocalTimeParts(timezone = 'America/Edmonton', date = new Date()) {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
    return {
      localDate: `${parts.year}-${parts.month}-${parts.day}`,
      hour: Number(parts.hour === '24' ? 0 : parts.hour),
      minute: Number(parts.minute),
      timezone,
    };
  } catch {
    return {
      localDate: date.toISOString().slice(0, 10),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      timezone: 'UTC',
    };
  }
}

function zonedWallTimeToUtcDate(ymd, hour, minute, timeZone) {
  const [y, m, d] = ymd.split('-').map(Number);
  const utcGuessMs = Date.UTC(y, m - 1, d, hour, minute, 0, 0);
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(fmt.formatToParts(new Date(utcGuessMs)).map((p) => [p.type, p.value]));
    const zonedAsUtcMs = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour === '24' ? 0 : parts.hour),
      Number(parts.minute),
      Number(parts.second),
      0
    );
    return new Date(utcGuessMs - (zonedAsUtcMs - utcGuessMs));
  } catch {
    return new Date(utcGuessMs);
  }
}

export function computeNextRunIso(job, fromDate = new Date()) {
  const tz = job.timezone || 'America/Edmonton';
  const targetHour = Math.min(23, Math.max(0, Number(job.schedule_hour ?? 7)));
  const targetMinute = Math.min(59, Math.max(0, Number(job.schedule_minute ?? 0)));
  const nowParts = getLocalTimeParts(tz, fromDate);
  const daysToAdd =
    nowParts.hour > targetHour || (nowParts.hour === targetHour && nowParts.minute >= targetMinute) ? 1 : 0;
  const [y, m, d] = nowParts.localDate.split('-').map(Number);
  const targetYmd = new Date(Date.UTC(y, m - 1, d + daysToAdd, 12, 0, 0)).toISOString().slice(0, 10);
  return zonedWallTimeToUtcDate(targetYmd, targetHour, targetMinute, tz).toISOString();
}

async function notifyWebhook(webhookUrl, payload) {
  if (!webhookUrl || !/^https:\/\//i.test(webhookUrl)) return null;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Auto-cancel pending lead follow-ups whenever a customer replies, converts to a booking, or opts out
export async function cancelPendingLeadFollowups({
  clientId = DEFAULT_CLIENT_ID,
  phone = '',
  leadId = '',
  reason = 'customer_replied',
}) {
  const cancelledJobs = [];
  const digits = String(phone || '').replace(/\D/g, '').slice(-10);

  // 1. Cancel matching scheduled jobs in agent_scheduled_jobs
  const jobs = await agentStore.listJobs(clientId);
  for (const job of jobs) {
    if (job.job_type !== 'lead_followup' || job.status !== 'active') continue;
    const jobPhone = String(job.payload?.phone || '').replace(/\D/g, '').slice(-10);
    const matchesPhone = digits && jobPhone && jobPhone === digits;
    const matchesLead = leadId && job.payload?.lead_id === leadId;
    if (matchesPhone || matchesLead) {
      await agentStore.updateJob(clientId, job.id, {
        status: 'cancelled',
        last_result: { cancelledReason: reason, cancelledAt: new Date().toISOString() },
      });
      cancelledJobs.push(job.id);
    }
  }

  // 2. Also cancel matching pending follow_ups rows in CRM Supabase table
  let cancelledCrmFollowups = 0;
  if (supabase && (digits || leadId)) {
    try {
      let q = supabase.from('follow_ups').select('id, phone, lead_id, status').in('status', ['Pending', 'scheduled']);
      const { data } = await q.limit(50);
      for (const row of data || []) {
        const rowDigits = String(row.phone || '').replace(/\D/g, '').slice(-10);
        if ((digits && rowDigits === digits) || (leadId && row.lead_id === leadId)) {
          await supabase.from('follow_ups').update({ status: 'Cancelled' }).eq('id', row.id);
          cancelledCrmFollowups += 1;
        }
      }
    } catch {
      // non-blocking
    }
  }

  if (cancelledJobs.length > 0 || cancelledCrmFollowups > 0) {
    await agentStore.appendAuditLog({
      clientId,
      actor: 'durable_scheduler',
      actorRole: 'jarvis_runtime',
      channel: 'scheduler',
      toolName: 'cancel_lead_followups',
      scopeRequired: 'schedule',
      status: 'executed',
      summary: `Auto-cancelled ${cancelledJobs.length} scheduled job(s) and ${cancelledCrmFollowups} CRM follow-up(s) (${reason})`,
      requestMeta: { phone: digits ? `***${digits.slice(-4)}` : null, leadId, reason },
    });
  }

  return { ok: true, cancelledJobs, cancelledCrmFollowups, reason };
}

async function checkLeadAutoCancelConditions(clientId, payload = {}) {
  if (!supabase) return null;
  const digits = String(payload.phone || '').replace(/\D/g, '').slice(-10);
  const leadId = payload.lead_id || '';
  const scheduledAt = payload.scheduled_at || payload.created_at || null;

  // 1. Check if lead converted to a booking or marked Converted/Lost
  if (leadId) {
    const { data: lead } = await supabase.from('leads').select('status, notes').eq('id', leadId).maybeSingle();
    if (lead && ['Converted', 'Lost'].includes(lead.status)) {
      return `lead_status_${lead.status.toLowerCase()}`;
    }
    if (lead?.notes && /\b(opt[\s-]?out|unsubscribe|stop)\b/i.test(lead.notes)) {
      return 'customer_opted_out';
    }
  }

  // 2. Check if customer booked or replied/opted out on WhatsApp since scheduling
  if (digits) {
    const { data: bookings } = await supabase
      .from('bookings')
      .select('id, booking_status')
      .ilike('phone', `%${digits}%`)
      .neq('booking_status', 'Cancelled')
      .limit(1);
    if (bookings && bookings.length > 0) {
      return 'customer_booked';
    }

    if (scheduledAt) {
      const { data: inbound } = await supabase
        .from('whatsapp_messages')
        .select('message_text, created_at')
        .eq('direction', 'Inbound')
        .ilike('phone_number', `%${digits}%`)
        .gt('created_at', scheduledAt)
        .order('created_at', { ascending: false })
        .limit(3);
      if (inbound && inbound.length > 0) {
        const optedOut = inbound.some((m) => /\b(stop|unsubscribe|opt[\s-]?out|dont message|don't message)\b/i.test(m.message_text || ''));
        return optedOut ? 'customer_opted_out' : 'customer_replied';
      }
    }
  }
  return null;
}

async function runDailyBrandedPosterJob(job, client) {
  const local = getLocalTimeParts(job.timezone || client?.timezone || 'America/Edmonton');
  const dayThemes = [
    { occasion: 'Weekend Escape & Family Travel', headline: 'Fly Home Faster', subheadline: 'Trusted Canada–India fares from Edmonton & Toronto.' },
    { occasion: 'Monday Travel Desk Spotlight', headline: 'Plan Your Next Trip', subheadline: 'Direct guidance for Canada–India flights & visas.' },
    { occasion: 'Tuesday Flight Deals', headline: 'Smart Routes Home', subheadline: 'Flexible one-stop & direct flight options in CAD.' },
    { occasion: 'Wednesday Visa & Super Visa Help', headline: 'Bring Family Closer', subheadline: 'Super Visa & visitor visa support made simple.' },
    { occasion: 'Thursday Holiday Packages', headline: 'Escape This Season', subheadline: 'Curated Dubai, Europe & India holiday packages.' },
    { occasion: 'Friday Family Travel', headline: 'Journeys Made Easy', subheadline: '24/7 personal travel support from Guruji Travel.' },
    { occasion: 'Saturday Travel Inspiration', headline: 'New Skies Await', subheadline: 'Book with confidence with Guruji Travel Canada.' },
  ];
  const theme = dayThemes[new Date().getDay()] || dayThemes[0];
  const caption = `${theme.headline} ✈️\n\n${theme.subheadline}\n\nCall or WhatsApp our Edmonton desk for live agency fares: ${client?.owner_contacts?.officeWhatsApp || '+1 780-263-2221'}`;
  const hashtags = '#GurujiTravel #CanadaToIndiaFlights #EdmontonTravel #TorontoToDelhi #BramptonTravel #SurreyTravel #SuperVisaCanada #TravelCanada2027';

  const poster = await generateMarketingPoster({
    topic: `${client?.business_name || 'Guruji Travel'} — ${theme.occasion} (${local.localDate})`,
    occasion: theme.occasion,
    headline: job.payload?.headline || theme.headline,
    subheadline: job.payload?.subheadline || theme.subheadline,
    aspectRatio: job.payload?.aspectRatio || '4:5',
    stylePreset: job.payload?.stylePreset || 'luxury-editorial',
    instagramCaption: `${caption}\n\n${hashtags}`,
    sendPreviewToWhatsApp: false,
  });

  // Create Approval Queue Item (NEVER auto-publish without owner approval!)
  const approval = await agentStore.createApproval(job.client_id, {
    action_type: 'creative_publish',
    title: `Daily 7 AM Poster Approval — ${theme.headline} (${local.localDate})`,
    summary: poster.ok
      ? `Branded 4:5 poster generated via ${poster.modelUsed}. Review poster, caption, and hashtags before publishing to ${client?.brand_guidelines?.instagram || '@gurujiinternationaltravel'}.`
      : `Daily poster creative brief prepared (${poster.error || 'image provider unavailable'}). Review brief or retry generation.`,
    payload: {
      posterId: poster.posterId || null,
      imageUrl: poster.publicUrl || null,
      caption,
      hashtags,
      instagramAccount: client?.brand_guidelines?.instagram || '@gurujiinternationaltravel',
      scheduledDate: local.localDate,
      modelUsed: poster.modelUsed || null,
    },
    requested_by: 'daily_7am_scheduler',
  });

  // Save in Creative Studio Drafts
  const draft = await agentStore.saveDraft(job.client_id, {
    draft_type: 'social_poster',
    title: `${theme.headline} (${local.localDate})`,
    body: caption,
    hashtags,
    asset_id: poster.posterId || null,
    asset_url: poster.publicUrl || null,
    status: 'pending_approval',
    approval_id: approval.id,
    metadata: {
      jobKey: job.job_key,
      localDate: local.localDate,
      modelUsed: poster.modelUsed || null,
      imageGenerated: Boolean(poster.ok),
      imageError: poster.ok ? null : poster.error,
    },
    created_by: 'daily_7am_scheduler',
  });

  // Notify owner on WhatsApp for approval if poster generated and enabled
  let ownerNotice = null;
  if (job.payload?.notifyOwnerWhatsApp !== false && poster.ok && poster.publicUrl) {
    ownerNotice = await sendWhatsAppImagePreview({
      toPhone: client?.owner_contacts?.officeWhatsApp || config.officeAlertWhatsAppNumber,
      imageUrl: poster.publicUrl,
      caption: `Daily 7 AM Poster Ready (${local.localDate})\n\nCaption:\n${caption}\n\n${hashtags}\n\nReply "Approve" or approve in JARVIS Dashboard to publish.`,
    });
  }

  return {
    ok: true,
    localDate: local.localDate,
    draftId: draft.id,
    approvalId: approval.id,
    posterOk: Boolean(poster.ok),
    posterId: poster.posterId || null,
    publicUrl: poster.publicUrl || null,
    ownerNotice,
  };
}

async function runLeadFollowupJob(job) {
  const payload = job.payload || {};
  if (payload.consent_verified !== true) {
    await agentStore.updateJob(job.client_id, job.id, {
      status: 'cancelled',
      last_error: 'Cancelled: explicit customer consent not verified.',
    });
    return { ok: false, skipped: true, reason: 'consent_not_verified' };
  }

  // Auto-cancel check: replied, booked, or opted out
  const cancelReason = await checkLeadAutoCancelConditions(job.client_id, payload);
  if (cancelReason) {
    await agentStore.updateJob(job.client_id, job.id, {
      status: 'cancelled',
      last_result: { autoCancelled: true, reason: cancelReason, checkedAt: new Date().toISOString() },
    });
    return { ok: true, autoCancelled: true, reason: cancelReason };
  }

  if (!payload.phone || !payload.template_name) {
    throw new Error('Lead follow-up job requires verified phone and approved template_name.');
  }

  const sent = await sendWhatsAppTemplate(
    payload.phone,
    payload.template_name,
    Array.isArray(payload.template_params) ? payload.template_params : [],
    payload.language || 'en_US'
  );

  // One-shot follow-up completes after successful send
  if (!job.recurring) {
    await agentStore.updateJob(job.client_id, job.id, { status: 'completed' });
  }
  return { ok: true, sent: true, templateName: payload.template_name, waResult: sent };
}

export async function executeScheduledJob(clientId = DEFAULT_CLIENT_ID, job, { force = false } = {}) {
  const client = await agentStore.getClient(clientId);
  const local = getLocalTimeParts(job.timezone || client?.timezone || 'America/Edmonton');
  const idempotencyKey = `${job.job_key}:${local.localDate}`;

  // Duplicate prevention: do not run twice on the same local date unless manually forced
  if (!force && job.recurring && job.last_run_date_local === local.localDate) {
    return { ok: true, skipped: true, reason: 'duplicate_prevented_for_local_date', localDate: local.localDate };
  }

  try {
    let result = null;
    if (job.job_type === 'daily_branded_poster') {
      result = await runDailyBrandedPosterJob(job, client);
    } else if (job.job_type === 'daily_owner_report') {
      result = await sendDailyOwnerReport({
        toPhone: job.payload?.toPhone || client?.owner_contacts?.officeWhatsApp || '',
        hours: Number(job.payload?.hours) || 24,
      });
    } else if (job.job_type === 'lead_followup') {
      result = await runLeadFollowupJob(job);
    } else if (job.job_type === 'webhook_task' && job.webhook_url) {
      result = await notifyWebhook(job.webhook_url, {
        clientId,
        jobId: job.id,
        jobKey: job.job_key,
        localDate: local.localDate,
        payload: job.payload,
      });
    } else {
      result = { ok: true, note: `Executed ${job.job_type}`, localDate: local.localDate };
    }

    if (job.webhook_url && job.job_type !== 'webhook_task') {
      result.webhook = await notifyWebhook(job.webhook_url, {
        event: 'job.completed',
        clientId,
        jobId: job.id,
        jobKey: job.job_key,
        result,
      });
    }

    await agentStore.updateJob(clientId, job.id, {
      idempotency_key: idempotencyKey,
      last_run_at: new Date().toISOString(),
      last_run_date_local: local.localDate,
      next_run_at: job.recurring ? computeNextRunIso(job, new Date(Date.now() + 3600000)) : null,
      retry_count: 0,
      last_error: null,
      last_result: result,
    });

    await agentStore.appendAuditLog({
      clientId,
      actor: force ? 'owner_manual_trigger' : 'durable_scheduler',
      actorRole: 'jarvis_runtime',
      channel: 'scheduler',
      toolName: `job:${job.job_key}`,
      scopeRequired: 'schedule',
      status: 'executed',
      summary: `Executed scheduled job "${job.name}" (${local.localDate} ${local.timezone})`,
      requestMeta: { jobId: job.id, force, idempotencyKey },
    });

    return { ok: true, jobId: job.id, jobKey: job.job_key, result };
  } catch (err) {
    const nextRetries = Number(job.retry_count || 0) + 1;
    const maxRetries = Number(job.max_retries || 3);
    const failedOut = nextRetries >= maxRetries;
    await agentStore.updateJob(clientId, job.id, {
      retry_count: nextRetries,
      status: failedOut ? 'failed' : job.status,
      last_error: err.message,
      next_run_at: failedOut ? null : new Date(Date.now() + nextRetries * 15 * 60000).toISOString(),
    });
    await agentStore.appendAuditLog({
      clientId,
      actor: 'durable_scheduler',
      actorRole: 'jarvis_runtime',
      channel: 'scheduler',
      toolName: `job:${job.job_key}`,
      scopeRequired: 'schedule',
      status: 'error',
      summary: `Scheduled job "${job.name}" failed (attempt ${nextRetries}/${maxRetries}): ${err.message}`,
      requestMeta: { jobId: job.id },
    });
    return { ok: false, jobId: job.id, error: err.message, retryCount: nextRetries, maxRetries };
  }
}

export async function runDueScheduledJobs(clientId = DEFAULT_CLIENT_ID) {
  const jobs = await agentStore.listJobs(clientId);
  const results = [];

  for (const job of jobs) {
    if (job.status !== 'active') continue;
    const local = getLocalTimeParts(job.timezone || 'America/Edmonton');

    let isDue = false;
    if (job.recurring && job.schedule_hour !== null && job.schedule_hour !== undefined) {
      const targetHour = Number(job.schedule_hour);
      const targetMinute = Number(job.schedule_minute ?? 0);
      isDue =
        (local.hour > targetHour || (local.hour === targetHour && local.minute >= targetMinute)) &&
        job.last_run_date_local !== local.localDate;
    } else if (job.next_run_at) {
      isDue = new Date(job.next_run_at).getTime() <= Date.now();
    }

    if (isDue) {
      results.push(await executeScheduledJob(clientId, job, { force: false }));
    }
  }

  const scheduledPosts = await runDueScheduledPosts(clientId).catch((err) => ({
    ok: false,
    error: err.message,
  }));

  return { ok: true, checked: jobs.length, executed: results.length, results, scheduledPosts };
}
