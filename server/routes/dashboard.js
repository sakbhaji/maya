import express from 'express';
import { db } from '../supabaseClient.js';
import { config, isGeminiConfigured, isMetaAIConfigured, isSupabaseConfigured } from '../config.js';

const router = express.Router();

router.get('/status', (req, res) => {
  res.json({
    agencyName: config.agencyName,
    currency: config.agencyCurrency,
    country: config.agencyCountry,
    supabaseConnected: isSupabaseConfigured,
    metaAiConnected: isMetaAIConfigured || isGeminiConfigured,
    geminiFallbackConnected: isGeminiConfigured,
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

export default router;
