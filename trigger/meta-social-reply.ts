import { logger, task } from '@trigger.dev/sdk';
import { processMetaWebhookPayload } from '../server/services/metaAutoReply.js';

/**
 * Event-driven background execution for Facebook & Instagram (and future WhatsApp) AI replies.
 * Uses idempotency keys from the webhook event ID to prevent duplicates and retries automatically.
 */
export const metaSocialReplyTask = task({
  id: 'meta-social-reply',
  maxDuration: 60,
  retry: {
    maxAttempts: 3,
    minTimeoutInMs: 1500,
    maxTimeoutInMs: 15000,
    factor: 2,
  },
  run: async (payload: { webhookPayload: Record<string, unknown>; receivedAt?: string }) => {
    logger.info('Processing Meta social webhook payload in background', {
      object: payload?.webhookPayload?.object,
      receivedAt: payload?.receivedAt,
    });

    const summary = await processMetaWebhookPayload(payload.webhookPayload);
    logger.info('Meta social auto-reply completed', summary);
    return summary;
  },
});
