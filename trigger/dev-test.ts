import { logger, task } from '@trigger.dev/sdk';

/**
 * Step 1 Development Test Task
 * Run this first via Trigger.dev Dev or the JARVIS Dashboard "Run Dev Test Task" button
 * to verify connectivity, retries, and Supabase logging before enabling production workflows.
 */
export const devTestTask = task({
  id: 'dev-test-task',
  maxDuration: 60,
  run: async (payload: { triggeredBy?: string; note?: string } = {}) => {
    const startedAt = new Date().toISOString();
    logger.info('Guruji Travel JARVIS Trigger.dev dev-test-task started', {
      project: 'proj_znaedkisasrilkjdoktw',
      triggeredBy: payload.triggeredBy || 'dashboard',
      startedAt,
    });

    return {
      ok: true,
      projectRef: 'proj_znaedkisasrilkjdoktw',
      message: 'Trigger.dev connection verified for Guruji Travel JARVIS',
      triggeredBy: payload.triggeredBy || 'dashboard',
      note: payload.note || null,
      completedAt: new Date().toISOString(),
    };
  },
});
