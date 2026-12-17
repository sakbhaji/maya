import express from 'express';
import { db } from '../supabaseClient.js';
import { config, isGeminiConfigured, isMetaAIConfigured, isSupabaseConfigured } from '../config.js';
import {
  buildCommandCentreCsv,
  getCommandCentreData,
  syncCommandCentreToGoogleSheets,
  updateMetaCampaignStatus,
} from '../services/commandCentre.js';
import { replyToAllPendingMetaMessages } from '../services/metaAutoReply.js';
import { syncSocialLeadsToCrm } from '../services/socialLeadCapture.js';
import { isTriggerConfigured, triggerTask } from '../services/triggerClient.js';

const router = express.Router();

router.get('/status', (req, res) => {
  res.json({
    agencyName: config.agencyName,
    currency: config.agencyCurrency,
    country: config.agencyCountry,
    supabaseConnected: isSupabaseConfigured,
    metaAiConnected: isMetaAIConfigured || isGeminiConfigured,
    geminiFallbackConnected: isGeminiConfigured,
    triggerConfigured: isTriggerConfigured(),
    triggerProjectRef: config.triggerProjectRef,
    model: isMetaAIConfigured
      ? `${config.metaAiModel}${isGeminiConfigured ? ` (+ ${config.geminiModel} fallback)` : ''}`
      : config.geminiModel,
  });
});

router.get('/', async (req, res) => {
  try {
    const summary = await db.getDashboardSummary();
    res.json(summary);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Real-time Business Command Centre (cached Supabase by default; pass mode=live for on-demand refresh)
router.get('/command-centre', async (req, res) => {
  try {
    const { range = '30d', from = '', to = '', mode = 'cached' } = req.query;
    const data = await getCommandCentreData({
      range: String(range),
      from: String(from),
      to: String(to),
      mode: String(mode) === 'live' ? 'live' : 'cached',
    });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Meta Ads campaign management (Pause / Activate via Graph API v27.0)
router.post('/campaigns/:id/status', async (req, res) => {
  try {
    const result = await updateMetaCampaignStatus(req.params.id, req.body?.status);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Trigger.dev Development Test Task (1-click verification from Dashboard)
router.post('/trigger-test', async (req, res) => {
  try {
    if (!isTriggerConfigured()) {
      return res.status(400).json({
        triggered: false,
        error: 'TRIGGER_SECRET_KEY is not configured on the server.',
      });
    }
    const result = await triggerTask(
      'dev-test-task',
      {
        source: 'jarvis-dashboard',
        message: req.body?.message || 'Guruji Travel JARVIS Trigger.dev verification ping',
        triggeredAt: new Date().toISOString(),
      },
      {
        tags: ['dev-test', 'dashboard'],
      }
    );
    if (!result.triggered) {
      return res.status(502).json(result);
    }
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ triggered: false, error: err.message });
  }
});

// Excel / CSV Export
router.get('/export', async (req, res) => {
  try {
    const { range = '30d', from = '', to = '', format = 'csv' } = req.query;
    const data = await getCommandCentreData({
      range: String(range),
      from: String(from),
      to: String(to),
    });
    const csv = buildCommandCentreCsv(data);
    const safeRange = String(range).replace(/[^a-z0-9_-]/gi, '');
    const ext = format === 'excel' || format === 'xls' ? 'csv' : 'csv';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="guruji-travel-command-centre-${safeRange}.${ext}"`
    );
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Google Sheets live synchronization (via connected Composio Google Sheets account)
router.post('/sync-sheets', async (req, res) => {
  try {
    const { range = '30d', from = '', to = '', spreadsheetId = '' } = req.body || {};
    const data = await getCommandCentreData({
      range: String(range),
      from: String(from),
      to: String(to),
    });
    const result = await syncCommandCentreToGoogleSheets(data, String(spreadsheetId || ''));
    res.status(result.synced ? 200 : 200).json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Trigger replies to all pending Facebook & Instagram comments and DMs
router.post('/reply-pending-social', async (req, res) => {
  try {
    const { channels, maxReplies = 20, dryRun = false, background = false } = req.body || {};
    if (background && isTriggerConfigured()) {
      const dispatched = await triggerTask(
        'reply-all-pending-social',
        { channels, maxReplies, dryRun },
        { tags: ['social-sweep', 'dashboard'] }
      );
      if (dispatched.triggered) {
        return res.json({ mode: 'trigger.dev', ...dispatched });
      }
    }
    const result = await replyToAllPendingMetaMessages({ channels, maxReplies, dryRun });
    return res.json({ mode: 'direct', ...result });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Sync all FB/IG DMs, organic comments & Ad comments into CRM leads + follow-ups + WhatsApp Hello greetings
router.post('/sync-social-leads', async (req, res) => {
  try {
    const { maxThreads = 35, sendWhatsApp = true } = req.body || {};
    const result = await syncSocialLeadsToCrm({ maxThreads, sendWhatsApp });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
