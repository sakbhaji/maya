import express from 'express';
import { config } from '../config.js';
import {
  generateCampaignDraft,
  listCampaignDrafts,
  publishApprovedCampaignDraft,
} from '../services/campaignStudio.js';
import { isTriggerConfigured, triggerTask } from '../services/triggerClient.js';

const router = express.Router();

// GET /api/campaigns — List AI Campaign Studio drafts & approval queue from Supabase
router.get('/', async (_req, res) => {
  try {
    const result = await listCampaignDrafts(25);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/campaigns/generate — Run Creator → Critic → Policy Validation (saves Pending Approval)
router.post('/generate', async (req, res) => {
  try {
    const draft = await generateCampaignDraft(req.body || {});
    res.status(201).json(draft);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/campaigns/:id/approve — Mandatory client approval gate before creating PAUSED Meta draft
router.post('/:id/approve', async (req, res) => {
  try {
    const taskId = req.params.id;
    const { approvedByClient, approvedByName = 'Client', posterDataUrl = null, draft = null } = req.body || {};

    if (approvedByClient !== true) {
      return res.status(403).json({
        error: 'Explicit client approval (approvedByClient: true) is required before publishing any ad or changing budgets.',
      });
    }

    // Gradual Trigger.dev handoff when enabled; otherwise execute directly so nothing breaks
    if (config.triggerWorkflowsEnabled && isTriggerConfigured()) {
      const triggered = await triggerTask(
        'campaign-approval-workflow',
        {
          taskId,
          approvedByClient: true,
          approvedByName,
          posterDataUrl,
          draft,
        },
        {
          idempotencyKey: `campaign-approve-${taskId}`,
          tags: ['campaign-approval', 'client-approved'],
        }
      );

      if (triggered.triggered) {
        return res.json({
          published: false,
          queuedViaTrigger: true,
          runId: triggered.runId,
          status: 'Queued in Trigger.dev (PAUSED Meta draft)',
          message: `Client approval recorded. Campaign publishing queued in Trigger.dev (Run ${triggered.runId}).`,
        });
      }
    }

    const result = await publishApprovedCampaignDraft({
      taskId,
      approvedByClient: true,
      approvedByName,
      posterDataUrl,
      draftOverride: draft,
    });
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

export default router;
