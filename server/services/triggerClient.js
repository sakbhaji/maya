import { config } from '../config.js';

const TRIGGER_API_BASE = (process.env.TRIGGER_API_URL || 'https://api.trigger.dev').replace(/\/+$/, '');
const TRIGGER_TIMEOUT_MS = 8000;

export const isTriggerConfigured = () =>
  Boolean(config.triggerSecretKey && !config.triggerSecretKey.includes('your-trigger'));

async function fetchTriggerJson(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TRIGGER_TIMEOUT_MS);
  try {
    const res = await fetch(`${TRIGGER_API_BASE}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${config.triggerSecretKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Trigger a Trigger.dev task via official REST API (works seamlessly on Vercel serverless).
 * Supports idempotencyKey (duplicate prevention) and delay (event-driven scheduling).
 */
export async function triggerTask(taskId, payload = {}, options = {}) {
  if (!isTriggerConfigured()) {
    return {
      triggered: false,
      status: 'disconnected',
      error: 'TRIGGER_SECRET_KEY is not configured on the server.',
    };
  }

  const body = { payload };
  const opts = {};
  if (options.idempotencyKey) opts.idempotencyKey = String(options.idempotencyKey);
  if (options.delay) opts.delay = options.delay;
  if (options.ttl) opts.ttl = options.ttl;
  if (Object.keys(opts).length > 0) body.options = opts;

  try {
    const { ok, status, data } = await fetchTriggerJson(
      `/api/v1/tasks/${encodeURIComponent(taskId)}/trigger`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    );

    if (!ok) {
      return {
        triggered: false,
        status: 'failed',
        error: data?.error || data?.message || `Trigger.dev HTTP ${status}`,
      };
    }

    return {
      triggered: true,
      status: 'queued',
      runId: data?.id || data?.runId || null,
      taskId,
      projectRef: config.triggerProjectRef,
    };
  } catch (err) {
    return {
      triggered: false,
      status: 'failed',
      error: err.message,
    };
  }
}

/**
 * Fetch real Trigger.dev runs and execution summary for the Command Centre dashboard.
 * Never returns fake statistics if TRIGGER_SECRET_KEY is absent or unreachable.
 */
export async function listTriggerRuns(limit = 20) {
  if (!isTriggerConfigured()) {
    return {
      status: 'disconnected',
      projectRef: config.triggerProjectRef,
      reason: 'TRIGGER_SECRET_KEY is not configured on this server.',
      counts: { running: 0, completed: 0, scheduled: 0, failed: 0, awaitingApproval: 0 },
      runs: [],
    };
  }

  const endpoints = [
    `/api/v3/runs?page[size]=${limit}`,
    `/api/v1/runs?page[size]=${limit}`,
  ];

  let lastReason = 'Unable to reach Trigger.dev API';
  for (const ep of endpoints) {
    try {
      const { ok, status, data } = await fetchTriggerJson(ep, { method: 'GET' });
      if (!ok) {
        lastReason = data?.error || data?.message || `Trigger.dev HTTP ${status}`;
        continue;
      }

      const rawRuns = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
      const counts = { running: 0, completed: 0, scheduled: 0, failed: 0, awaitingApproval: 0 };

      const runs = rawRuns.map((r) => {
        const st = String(r.status || 'UNKNOWN').toUpperCase();
        if (['EXECUTING', 'REATTEMPTING'].includes(st)) counts.running++;
        else if (['COMPLETED'].includes(st)) counts.completed++;
        else if (['QUEUED', 'DELAYED', 'PENDING_VERSION', 'DEQUEUED'].includes(st)) counts.scheduled++;
        else if (['WAITING', 'WAITING_FOR_DEPLOY', 'FROZEN'].includes(st)) counts.awaitingApproval++;
        else if (['FAILED', 'CRASHED', 'SYSTEM_FAILURE', 'CANCELED', 'EXPIRED', 'TIMED_OUT'].includes(st)) {
          counts.failed++;
        }

        return {
          id: r.id,
          taskId: r.taskIdentifier || r.task?.slug || 'unknown',
          status: st,
          createdAt: r.createdAt || null,
          finishedAt: r.finishedAt || null,
          durationMs: r.durationMs ?? null,
          costInCents: r.costInCents ?? null,
          isTest: Boolean(r.isTest),
        };
      });

      return {
        status: 'connected',
        projectRef: config.triggerProjectRef,
        reason: null,
        counts,
        runs,
      };
    } catch (err) {
      lastReason = err.message;
    }
  }

  return {
    status: 'disconnected',
    projectRef: config.triggerProjectRef,
    reason: lastReason,
    counts: { running: 0, completed: 0, scheduled: 0, failed: 0, awaitingApproval: 0 },
    runs: [],
  };
}
