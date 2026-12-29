import express from 'express';
import { isSerpApiConfigured } from '../config.js';
import { searchCheapestFlights } from '../services/flightSearch.js';
import { listMemories, writeMemory } from '../services/mayaMemory.js';
import { isEmergencyStopped, setEmergencyStop } from '../services/mayaPolicy.js';

const router = express.Router();

// GET /api/maya/status — Brain health, emergency stop, SerpApi status, active rules & lessons count
router.get('/status', async (_req, res) => {
  try {
    const [stop, rules, lessons] = await Promise.all([
      isEmergencyStopped(),
      listMemories({ scope: 'owner_rule', limit: 20 }),
      listMemories({ scope: 'chat_lesson', limit: 20 }),
    ]);
    return res.json({
      ok: true,
      emergencyStop: stop,
      serpApiConfigured: isSerpApiConfigured,
      ownerRulesCount: rules.length,
      selfLearnedLessonsCount: lessons.length,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/maya/flights?from=YVR&to=DEL&date=2027-02-15&return_date=2027-03-01&adults=2
router.get('/flights', async (req, res) => {
  try {
    const { from, to, date, return_date, adults, currency, force } = req.query;
    const result = await searchCheapestFlights({
      departure: from,
      arrival: to,
      outboundDate: date,
      returnDate: return_date,
      adults: Number(adults) || 1,
      currency: currency || 'CAD',
      force: force === 'true',
    });
    return res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/maya/memory — List scoped memories, owner rules, and self-critique chat lessons
router.get('/memory', async (req, res) => {
  try {
    const { scope, category, limit } = req.query;
    const items = await listMemories({
      scope: scope || null,
      category: category || null,
      limit: Number(limit) || 30,
    });
    return res.json({ ok: true, count: items.length, items });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/maya/memory — Add a verified owner rule or business memory
router.post('/memory', async (req, res) => {
  try {
    const { category = 'procedural', scope = 'owner_rule', text, importance = 90, verified = true } = req.body || {};
    if (!text) return res.status(400).json({ ok: false, error: 'text is required' });
    const saved = await writeMemory({
      category,
      scope,
      text,
      source: 'api',
      importance,
      verified,
    });
    return res.status(201).json({ ok: true, item: saved });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/maya/emergency-stop — Toggle emergency stop kill-switch
router.post('/emergency-stop', async (req, res) => {
  try {
    const { on, reason = '' } = req.body || {};
    const state = await setEmergencyStop(Boolean(on), 'api', reason);
    return res.json({ ok: true, emergencyStop: state });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
