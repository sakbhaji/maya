import { config } from '../config.js';
import { supabase } from '../supabaseClient.js';

/**
 * Deterministic Authority Matrix & Evidence Gates for MAYA AI
 * Ported & adapted for Guruji Travel MAYA (Node.js + Supabase + Meta/WhatsApp).
 */
export const PROHIBITED_TOOLS = new Set([
  'delete_database',
  'run_sql',
  'execute_code',
  'deploy_production',
  'change_permissions',
  'transfer_money',
  'book_flight',
  'increase_budget',
]);

export const APPROVAL_REQUIRED_TOOLS = new Set([
  'submit_template',
  'publish_post',
  'activate_ad',
  'budget_change',
  'send_quote',
  'create_pr',
]);

export const AUTOMATIC_TOOLS = new Set([
  'send_whatsapp',
  'send_template',
  'reply_channel',
  'pause_ad',
  'dashboard_edit',
  'memory_write',
  'flight_search',
  'owner_alert',
]);

let emergencyStopState = {
  on: false,
  reason: '',
  actor: '',
  updatedAt: null,
};

export async function isEmergencyStopped() {
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('maya_memory')
        .select('text, updated_at, source')
        .eq('id', 'system_emergency_stop')
        .maybeSingle();
      if (!error && data?.text) {
        const parsed = JSON.parse(data.text);
        emergencyStopState = {
          on: Boolean(parsed.on),
          reason: String(parsed.reason || ''),
          actor: String(parsed.actor || data.source || ''),
          updatedAt: data.updated_at || null,
        };
        return { ...emergencyStopState };
      }
      if (!error && data === null) {
        emergencyStopState = { on: false, reason: '', actor: '', updatedAt: null };
      }
    } catch {
      // Fallback cleanly to in-memory state if table not yet migrated/accessible
    }
  }
  return { ...emergencyStopState };
}

export async function setEmergencyStop(on, actor = 'owner', reason = '') {
  const nowIso = new Date().toISOString();
  emergencyStopState = {
    on: Boolean(on),
    reason: String(reason || (on ? 'Activated by owner' : 'Resumed by owner')),
    actor: String(actor || 'owner'),
    updatedAt: nowIso,
  };
  if (supabase) {
    try {
      await supabase.from('maya_memory').upsert(
        {
          id: 'system_emergency_stop',
          category: 'operational',
          scope: 'system',
          text: JSON.stringify(emergencyStopState),
          source: emergencyStopState.actor,
          importance: 100,
          verified: true,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );
    } catch {
      // non-blocking
    }
  }
  return { ...emergencyStopState };
}

/**
 * Evidence Gate for Meta Ad pause decisions.
 * Prevents MAYA from pausing immature or well-performing ads on sparse/stale data.
 */
export function evaluateAdEvidence(ad = {}) {
  const spend = Number(ad.spend ?? 0);
  const clicks = Number(ad.clicks ?? 0);
  const leads = Number(ad.leads ?? ad.bookings ?? 0);
  const ageHours = Number(ad.ageHours ?? ad.age_hours ?? 72);
  const status = String(ad.effectiveStatus || ad.status || '').toUpperCase();

  if (![spend, clicks, leads, ageHours].every((v) => Number.isFinite(v) && v >= 0)) {
    return { shouldPause: false, reason: 'Invalid ad metrics' };
  }
  if (status !== 'ACTIVE') {
    return { shouldPause: false, reason: `Ad is ${status || 'not active'}` };
  }
  if (ageHours < config.adMinAgeHours) {
    return { shouldPause: false, reason: `Immature ad (${ageHours}h < ${config.adMinAgeHours}h minimum)` };
  }
  if (spend < config.adMinSpend && clicks < config.adMinClicks) {
    return {
      shouldPause: false,
      reason: `Insufficient sample ($${spend.toFixed(2)} spend, ${clicks} clicks)`,
    };
  }
  if (ad.lastChangeTs && Date.now() - Number(ad.lastChangeTs) < config.adCooldownHours * 3600 * 1000) {
    return { shouldPause: false, reason: `In ${config.adCooldownHours}h cooldown window` };
  }
  if (Number(ad.accountSpendToday || 0) > config.adDailyAccountLimit) {
    return { shouldPause: true, reason: `Daily account spend cap ($${config.adDailyAccountLimit}) exceeded` };
  }
  if (leads === 0 && spend >= config.adMinSpend) {
    return { shouldPause: true, reason: `$${spend.toFixed(2)} spent with 0 leads after minimum sample` };
  }
  if (leads > 0 && spend / leads > config.adMaxCostPerBooking) {
    return {
      shouldPause: true,
      reason: `Cost per lead ($${(spend / leads).toFixed(2)}) exceeds limit ($${config.adMaxCostPerBooking})`,
    };
  }
  return { shouldPause: false, reason: 'Within efficiency target' };
}

/**
 * Check whether MAYA is allowed to execute a tool directly, needs owner approval, or is denied.
 */
export async function checkPolicy(tool, args = {}, { approved = false } = {}) {
  const stop = await isEmergencyStopped();
  if (stop.on) {
    return { decision: 'deny', reason: `Emergency stop active (${stop.reason || 'paused by owner'})` };
  }
  if (PROHIBITED_TOOLS.has(tool)) {
    return { decision: 'deny', reason: `Prohibited tool: ${tool}` };
  }
  if (!APPROVAL_REQUIRED_TOOLS.has(tool) && !AUTOMATIC_TOOLS.has(tool)) {
    return { decision: 'deny', reason: `Unregistered tool: ${tool}` };
  }
  if (tool === 'pause_ad') {
    const ev = evaluateAdEvidence(args.ad || {});
    if (!approved && !ev.shouldPause) {
      return { decision: 'deny', reason: ev.reason };
    }
    if (!approved && !config.autoPauseAds) {
      return { decision: 'approval', reason: `Owner approval required to pause ad: ${ev.reason}` };
    }
  }
  if (APPROVAL_REQUIRED_TOOLS.has(tool) && !approved) {
    return { decision: 'approval', reason: `Owner approval required for ${tool}` };
  }
  return { decision: 'allow', reason: 'Within MAYA authority policy' };
}
