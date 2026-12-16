import { logger, task } from '@trigger.dev/sdk';
import {
  processMetaWebhookPayload,
  replyToAllPendingMetaMessages,
} from '../server/services/metaAutoReply.js';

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
  run: async (payload: {
    webhookPayload?: Record<string, unknown>;
    payload?: Record<string, unknown>;
    receivedAt?: string;
  }) => {
    const incoming = (payload?.webhookPayload || payload?.payload || {}) as Record<string, unknown>;
    logger.info('Processing Meta social webhook payload in background', {
      object: incoming?.object,
      receivedAt: payload?.receivedAt,
    });

    const summary = await processMetaWebhookPayload(incoming);
    logger.info('Meta social auto-reply completed', summary);
    return summary;
  },
});

/**
 * On-demand batch sweep for all currently unreplied Facebook & Instagram comments and DMs.
 * Uses zero-token fast path for greetings/price checks and concise 1-line AI for complex messages.
 */
export const replyAllPendingSocialTask = task({
  id: 'reply-all-pending-social',
  maxDuration: 120,
  retry: {
    maxAttempts: 2,
    minTimeoutInMs: 2000,
    maxTimeoutInMs: 15000,
    factor: 2,
  },
  run: async (payload?: { channels?: string[]; maxReplies?: number; dryRun?: boolean }) => {
    logger.info('Running on-demand sweep for pending FB/IG comments and DMs', payload || {});
    const summary = await replyToAllPendingMetaMessages({
      channels: payload?.channels,
      maxReplies: payload?.maxReplies ?? 20,
      dryRun: Boolean(payload?.dryRun),
    });
    logger.info('Pending FB/IG reply sweep completed', summary);
    return summary;
  },
});

