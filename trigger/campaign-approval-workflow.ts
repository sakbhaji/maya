import { logger, task } from '@trigger.dev/sdk';
import { supabase } from '../server/supabaseClient.js';
import { publishApprovedCampaignDraft } from '../server/services/campaignStudio.js';

/**
 * Multi-Agent Ad Campaign Workflow:
 * Creator → Critic → Policy Validation → Mandatory Client Approval → Publish (PAUSED on Meta).
 * Never publishes or modifies ad budgets without explicit `approvedByClient: true`.
 */
export const campaignApprovalWorkflowTask = task({
  id: 'campaign-approval-workflow',
  maxDuration: 180,
  retry: {
    maxAttempts: 2,
    minTimeoutInMs: 2000,
    maxTimeoutInMs: 10000,
    factor: 2,
  },
  run: async (payload: { taskId: string; approvedByClient: boolean; approvedBy?: string }) => {
    if (!payload.approvedByClient) {
      logger.warn('Blocked unapproved campaign publish attempt', { taskId: payload.taskId });
      return { status: 'awaiting_approval', message: 'Client approval is mandatory before publishing ads.' };
    }

    const result = await publishApprovedCampaignDraft(payload.taskId, payload.approvedBy || 'Client');
    if (supabase) {
      await supabase
        .from('ai_agent_tasks')
        .update({
          status: result.published ? 'Completed' : 'Failed',
          notes: result.message,
        })
        .eq('id', payload.taskId);
    }

    logger.info('Approved campaign publish workflow finished', {
      taskId: payload.taskId,
      published: result.published,
      campaignId: result.metaCampaignId || null,
    });

    return result;
  },
});
