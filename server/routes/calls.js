import express from 'express';
import { config } from '../config.js';
import { runAIAssistant } from '../aiAgent.js';
import { getOwnerProfile } from '../services/ownerBossMode.js';
import { initiateOutboundPlivoCall } from '../services/plivoCallService.js';

const router = express.Router();

// Store short-lived phone call conversation history & owner identity in memory by CallUUID
const activeCallSessions = new Map();

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function cleanSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
}

function getBaseUrl(req) {
  if (config.publicBaseUrl && !config.publicBaseUrl.includes('localhost')) {
    return config.publicBaseUrl;
  }
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (host && !host.includes('localhost')) {
    const proto = req.headers['x-forwarded-proto'] || 'https';
    return `${proto}://${host}`;
  }
  return config.publicBaseUrl;
}

// Plivo sends form-urlencoded or JSON payloads to Answer / Respond webhooks
router.use(express.urlencoded({ extended: true }));

// POST /api/calls/answer — Plivo XML Application Answer URL
router.all('/answer', (req, res) => {
  const callUuid = req.body?.CallUUID || req.query?.CallUUID || `call-${Date.now()}`;
  const fromPhone = req.body?.From || req.query?.from || '';
  const toPhone = req.body?.To || req.query?.to || '';
  const owner = getOwnerProfile(fromPhone) || getOwnerProfile(toPhone) || null;

  activeCallSessions.set(callUuid, { history: [], owner });

  const respondUrl = `${getBaseUrl(req)}/api/calls/respond?callUuid=${encodeURIComponent(callUuid)}`;
  const greeting = owner
    ? `Namaste ${owner.name}! Main Maya bol rahi hoon, aapki personal AI assistant. Bataiye aaj leads, ads, ya bookings mein kya check karna hai?`
    : 'Namaste! Guruji Travel me aapka swagat hai. Main Maya bol rahi hoon. Aaj flight tickets, visa, hotel ya holiday package me aapki kya help kar sakti hoon?';
  const hints =
    'Maya, Guruji Travel, Pankaj, leads, ads, bookings, Toronto, Brampton, Vancouver, Delhi, Amritsar, Mumbai, Super Visa, Canada, flight, hotel, package';

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <GetInput action="${escapeXml(respondUrl)}" method="POST" inputType="speech" speechEndTimeout="2" language="en-IN" hints="${escapeXml(hints)}" redirect="true">
    <Speak voice="Polly.Aditi">${escapeXml(greeting)}</Speak>
  </GetInput>
  <Speak voice="Polly.Aditi">Aapki awaaz nahi aayi. Kripya dobara call karein. Dhanyavaad!</Speak>
</Response>`;

  res.set('Content-Type', 'application/xml');
  res.send(xml);
});

// POST /api/calls/respond — Handles caller speech and replies via MAYA
router.post('/respond', async (req, res) => {
  const callUuid = req.query?.callUuid || req.body?.CallUUID || `call-${Date.now()}`;
  const speech = String(req.body?.Speech || '').trim();
  const respondUrl = `${getBaseUrl(req)}/api/calls/respond?callUuid=${encodeURIComponent(callUuid)}`;

  if (!speech) {
    const retryXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <GetInput action="${escapeXml(respondUrl)}" method="POST" inputType="speech" speechEndTimeout="2" language="en-IN" redirect="true">
    <Speak voice="Polly.Aditi">Aapki awaaz clear nahi aayi, please ek baar phir boliye.</Speak>
  </GetInput>
</Response>`;
    res.set('Content-Type', 'application/xml');
    return res.send(retryXml);
  }

  try {
    const session = activeCallSessions.get(callUuid) || { history: [], owner: null };
    const { history, owner } = session;
    const prompt = owner
      ? `[OWNER PHONE CALL — Speaking with ${owner.name} (${owner.role}). Reply as MAYA, their personal JARVIS executive assistant — warm, crisp, under 3 short spoken sentences, no markdown. NEVER treat ${owner.name} like a travel customer.] ${speech}`
      : `[Phone Call — keep reply concise, warm, under 3 short spoken sentences, no markdown] ${speech}`;
    const result = await runAIAssistant(history, prompt);

    history.push({ role: 'user', content: speech });
    history.push({ role: 'assistant', content: result.reply });
    activeCallSessions.set(callUuid, { history: history.slice(-10), owner });

    const spokenReply = cleanSpeech(result.reply);

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <GetInput action="${escapeXml(respondUrl)}" method="POST" inputType="speech" speechEndTimeout="2" language="en-IN" redirect="true">
    <Speak voice="Polly.Aditi">${escapeXml(spokenReply)}</Speak>
  </GetInput>
  <Speak voice="Polly.Aditi">${owner ? `Dhanyavaad ${escapeXml(owner.name)}! Main yahin hoon jab bhi zaroorat ho.` : 'Thank you for calling Guruji Travel. Have a wonderful day!'}</Speak>
</Response>`;

    res.set('Content-Type', 'application/xml');
    res.send(xml);
  } catch (err) {
    const errXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Speak voice="Polly.Aditi">I am having a brief connection issue. Please try again in a moment.</Speak>
</Response>`;
    res.set('Content-Type', 'application/xml');
    res.send(errXml);
  }
});

// POST /api/calls/outbound — Trigger an outbound MAYA call via Plivo REST API
router.post('/outbound', async (req, res) => {
  const to = String(req.body?.to || '').trim();
  const result = await initiateOutboundPlivoCall({ toPhone: to, baseUrl: getBaseUrl(req) });
  if (!result.ok) {
    return res.status(result.status || 400).json({ error: result.error });
  }
  return res.json(result);
});

export default router;
