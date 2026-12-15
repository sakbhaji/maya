import { logger, task } from '@trigger.dev/sdk';
import { supabase } from '../server/supabaseClient.js';

/**
 * Event-driven scheduled customer follow-up & AI calling task.
 * Triggered with `delay` until `scheduled_for` (zero continuous polling).
 */
export const customerFollowUpTask = task({
  id: 'customer-followup-exec',
  maxDuration: 120,
  retry: {
    maxAttempts: 3,
    minTimeoutInMs: 2000,
    maxTimeoutInMs: 20000,
    factor: 2,
  },
  run: async (payload: { followUpId: string; appBaseUrl?: string }) => {
    if (!supabase) {
      throw new Error('Supabase is not configured');
    }

    const { data: followUp, error } = await supabase
      .from('follow_ups')
      .select('*')
      .eq('id', payload.followUpId)
      .single();

    if (error || !followUp) {
      logger.warn('Follow-up not found; skipping', { followUpId: payload.followUpId });
      return { status: 'skipped', reason: 'not_found' };
    }

    if (followUp.status !== 'Pending') {
      logger.info('Follow-up already processed; skipping', {
        followUpId: payload.followUpId,
        status: followUp.status,
      });
      return { status: 'skipped', reason: `already_${followUp.status}` };
    }

    const baseUrl = (payload.appBaseUrl || process.env.PUBLIC_BASE_URL || 'https://www.gurujitravel.online').replace(
      /\/+$/,
      ''
    );

    const res = await fetch(`${baseUrl}/api/followups/${encodeURIComponent(followUp.id)}/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error || `Follow-up execute failed (${res.status})`);
    }

    logger.info('Scheduled follow-up executed', { followUpId: followUp.id, channel: followUp.channel });
    return { status: 'completed', followUpId: followUp.id, result: json };
  },
});
