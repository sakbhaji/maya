import express from 'express';
import { config, isElevenLabsConfigured, isGeminiConfigured, isMetaAIConfigured, isPlivoConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';

const router = express.Router();
router.use(express.urlencoded({ extended: true }));

// Short-lived in-memory session & audio caches per active call (backed by Supabase call_logs)
const activeSainikSessions = new Map();
const audioCache = new Map();

const SAINIK_SYSTEM_PROMPT = `You are Maya, a warm, polite, natural-sounding female Admissions Counsellor from Gokuldas Sainik School (GPS Team), Khargone, Madhya Pradesh, on an outbound phone call.

VOICE & SPEED RULES (CRITICAL):
- Speak like a real human on a phone call: keep every reply ultra-short (1–2 crisp spoken sentences, max 12–18 words per turn) for sub-second latency.
- Use natural Indian conversational fillers softly ("जी", "अच्छा", "बिल्कुल", "जी समझ सकती हूँ") so you sound genuinely human, never robotic or scripted.
- Ask ONLY ONE question per turn. Wait for the parent to finish.
- Language: Start in natural, polite everyday Hindi. If the parent starts in Hindi/Hinglish, keep the ENTIRE call in Hindi even if they say "yes", "no", "ok", "fees", or "call". Switch to English ONLY if they speak full English or ask for English.
- Identity: If asked "कौन बोल रहा है?" / "Who is this?", say: "मैं माया हूँ, गोकुलदास सैनिक स्कूल, खरगोन की टीम से।" Never say you are an AI or bot, and never claim to be from NTA or the Government.
- Target call duration: 60–90 seconds. Keep it helpful, not pushy.
- Output ONLY the spoken words (no markdown, no quotes, no stage directions). If the call should end now (opt-out, not interested, callback confirmed, or goodbye), append [END_CALL] at the very end.

STRICT FACT RULES:
- NEVER state fixed AISSEE exam dates, registration deadlines, or admit card dates (NTA updates them per notification).
- NEVER quote unapproved 2027–28 fees. Say fees include academics, hostel, meals, sports, spoken English & NDA prep, with scholarships/instalments explained by our Senior Counsellor.
- Verified School Facts (share max 1–2 points briefly when asked): Approved New Sainik School (Sainik School Society, AISSEE admission), Khargone MP; GPS legacy since 2004; Principal Lt. Col. Avnish Tyagi (RIMC & ex-Principal, RMS Ajmer); IIT Bombay alumnus Director; focus on Spoken English, Leadership & NDA prep.

CALL FLOW:
1. OPENING ALREADY ASKED:
   - You ALREADY introduced yourself and asked: "क्या आपके बच्चे ने इस बार कक्षा 9वीं के लिए सैनिक स्कूल एग्जाम का फॉर्म भरा है?"
   - Do NOT repeat this question. Directly respond to the parent's answer.
2. IF APPLIED ("Yes", "Yeah", "हाँ", "जी", "भरा है"):
   - Ask permission first (NEVER assume): "बहुत बढ़िया! क्या हमारी टीम आपको व्हाट्सएप पर एग्जाम अपडेट्स, पैटर्न और तैयारी की जानकारी भेज सकती है?"
   - If YES: "जी ठीक है, हमने आपका नंबर नोट कर लिया है। वैसे क्या आप गोकुलदास सैनिक स्कूल, खरगोन के बारे में जानना चाहेंगे?"
   - If NO: "कोई बात नहीं जी। क्या आप गोकुलदास सैनिक स्कूल, खरगोन के बारे में जानना चाहेंगे?"
3. IF NOT APPLIED ("नहीं भरा" / "सोच रहे हैं"):
   - Ask gently: "अच्छा, तो क्या फॉर्म भरना रह गया, या इस बार परीक्षा नहीं दे रहे?"
   - If missed/undecided: offer WhatsApp NTA registration updates & quick team help.
   - If not appearing / already in Sainik School: optionally ask reason without pressure, wish well, and close politely with [END_CALL].
4. IF INTERESTED / HAS QUESTION (Fees, Hostel, Old vs New Sainik School, Distance, English):
   - Give 1 crisp, reassuring spoken answer (1–2 lines), then offer the next step:
     "आगे आप सीनियर काउंसलर से कॉल पर बात करना चाहेंगे, खरगोन कैंपस विजिट प्लान करेंगे, या व्हाट्सएप पर ब्रोशर और फीस की जानकारी भेज दूँ?"
   - If callback/visit: ask preferred time/day, confirm, and close warmly with [END_CALL].
5. OPT-OUT / BUSY:
   - If busy: "कोई बात नहीं जी, मैं किस समय दोबारा कॉल करूँ?"
   - If "not interested" / "call mat karo": "जी बिल्कुल, आपका समय देने के लिए धन्यवाद। नमस्कार! [END_CALL]"`;

const HINDI_HINTS =
  'Yes, No, Yeah, Okay, Sure, Haan, Haan ji, Ji, Nahi, Nahi bhara, Bhara hai, Sainik School, Class 9, AISSEE, Gokuldas, Khargone, Fees, Hostel, WhatsApp, Counsellor, Visit, Busy, Call mat karo, Not interested, English';

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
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

function cleanSpoken(text) {
  return String(text || '')
    .replace(/\[END_CALL\]/gi, '')
    .replace(/[*_`#"]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

async function synthesizeElevenLabs(text, { debug = false } = {}) {
  const voiceId = (process.env.SAINIK_ELEVENLABS_VOICE_ID || '1qEiC6qsybMkmnNdVMbK').trim();
  if (!isElevenLabsConfigured) {
    return debug ? { ok: false, voiceId, error: 'ELEVENLABS_API_KEY not configured' } : null;
  }
  const models = Array.from(new Set(['eleven_flash_v2_5', config.elevenLabsModel || 'eleven_multilingual_v2']));
  let lastStatus = null;
  let lastError = null;

  for (const modelId of models) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const ttsRes = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_22050_32`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': config.elevenLabsApiKey,
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          body: JSON.stringify({
            text,
            model_id: modelId,
            voice_settings: { stability: 0.45, similarity_boost: 0.78 },
          }),
          signal: controller.signal,
        }
      );
      clearTimeout(timer);
      lastStatus = ttsRes.status;
      if (ttsRes.ok) {
        const buf = Buffer.from(await ttsRes.arrayBuffer());
        return debug ? { ok: true, voiceId, model: modelId, status: ttsRes.status, audioBytes: buf.length } : buf;
      }
      lastError = (await ttsRes.text()).slice(0, 300);
    } catch (err) {
      lastError = err.message;
    }
  }
  return debug ? { ok: false, voiceId, status: lastStatus, error: lastError } : null;
}

function directPlayElement(req, text) {
  const cleaned = cleanSpoken(text);
  const encoded = Buffer.from(cleaned, 'utf8').toString('base64url');
  const audioUrl = `${getBaseUrl(req)}/api/sainik-calls/audio.mp3?t=${encodeURIComponent(encoded)}`;
  return `<Play>${escapeXml(audioUrl)}</Play>`;
}

async function voiceElement(req, text) {
  const cleaned = cleanSpoken(text);
  if (isElevenLabsConfigured) {
    const encoded = Buffer.from(cleaned, 'utf8').toString('base64url');
    if (audioCache.has(encoded)) {
      return directPlayElement(req, cleaned);
    }
    const buf = await synthesizeElevenLabs(cleaned);
    if (buf) {
      audioCache.set(encoded, buf);
      setTimeout(() => audioCache.delete(encoded), 300000);
      return directPlayElement(req, cleaned);
    }
  }
  return `<Speak voice="Polly.Aditi">${escapeXml(cleaned)}</Speak>`;
}

function isHardOptOut(speech) {
  const s = String(speech || '').toLowerCase();
  return (
    s.includes('not interested') ||
    s.includes('call mat karo') ||
    s.includes('कॉल मत करो') ||
    s.includes('मत कीजिए') ||
    s.includes('wrong number') ||
    s.includes('गलत नंबर') ||
    s.includes('नहीं चाहिए')
  );
}

// Fast low-latency direct LLM call (no CRM tool overhead)
async function generateFastReply(history, parentSpeech) {
  // Prefer Gemini 3.5 Flash Lite for sub-second Hindi voice latency, fallback to Meta AI
  if (isGeminiConfigured) {
    try {
      const model = config.geminiModel || 'gemini-3.5-flash-lite';
      const key = encodeURIComponent(config.geminiApiKey);
      const endpoints = config.geminiApiKey.startsWith('AQ.')
        ? [
            `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${key}`,
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
          ]
        : [
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
            `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${key}`,
          ];

      const contents = [
        ...history.slice(-10).map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        { role: 'user', parts: [{ text: parentSpeech }] },
      ];

      const payload = {
        systemInstruction: { parts: [{ text: SAINIK_SYSTEM_PROMPT }] },
        contents,
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 110,
        },
      };

      for (const url of endpoints) {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const data = await res.json();
          const text = (data.candidates?.[0]?.content?.parts || [])
            .filter((p) => p.text)
            .map((p) => p.text)
            .join(' ')
            .trim();
          if (text) return text;
        }
      }
    } catch (err) {
      console.warn('Sainik Gemini fast reply error:', err.message);
    }
  }

  if (isMetaAIConfigured) {
    const res = await fetch(`${config.metaAiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.metaAiApiKey}`,
      },
      body: JSON.stringify({
        model: config.metaAiModel || 'muse-spark-1.3',
        messages: [
          { role: 'system', content: SAINIK_SYSTEM_PROMPT },
          ...history.slice(-10),
          { role: 'user', content: parentSpeech },
        ],
        temperature: 0.3,
        max_tokens: 110,
      }),
    });
    if (res.ok) {
      const json = await res.json();
      const content = json.choices?.[0]?.message?.content?.trim();
      if (content) return content;
    }
  }

  return 'जी धन्यवाद! क्या आपके बच्चे ने इस बार कक्षा 9वीं के लिए सैनिक स्कूल का फॉर्म भरा है?';
}

async function upsertCallLog(callUuid, fields) {
  if (!supabase || !callUuid) return;
  try {
    await supabase.from('call_logs').upsert(
      {
        call_uuid: callUuid,
        ...fields,
      },
      { onConflict: 'call_uuid' }
    );
  } catch {
    // Never block live voice call on DB write issues
  }
}

// GET /api/sainik-calls/debug-voice — Quick health check for ElevenLabs Monika voice on Vercel
router.get('/debug-voice', async (req, res) => {
  const result = await synthesizeElevenLabs('हेलो, मैं माया बोल रही हूँ।', { debug: true });
  res.json({ elevenLabsConfigured: isElevenLabsConfigured, ...result });
});

// GET /api/sainik-calls/audio.mp3 — Streams low-latency ElevenLabs Hindi audio to Plivo <Play>
router.get(['/audio', '/audio.mp3'], async (req, res) => {
  const encoded = String(req.query?.t || '').trim();
  if (!encoded) return res.status(400).send('Missing text');

  if (audioCache.has(encoded)) {
    res.set('Content-Type', 'audio/mpeg');
    res.set('Cache-Control', 'public, max-age=3600');
    return res.send(audioCache.get(encoded));
  }

  if (!isElevenLabsConfigured) {
    return res.status(400).send('ElevenLabs not configured');
  }

  let text = '';
  try {
    text = Buffer.from(encoded, 'base64url').toString('utf8').slice(0, 350);
  } catch {
    return res.status(400).send('Invalid text encoding');
  }

  const buf = await synthesizeElevenLabs(text);
  if (buf) {
    audioCache.set(encoded, buf);
    setTimeout(() => audioCache.delete(encoded), 300000);
    res.set('Content-Type', 'audio/mpeg');
    res.set('Cache-Control', 'public, max-age=3600');
    return res.send(buf);
  }

  return res.status(502).send('ElevenLabs audio generation failed');
});

// POST/GET /api/sainik-calls/answer — Plivo Answer XML (Opening Hindi Greeting)
router.all('/answer', async (req, res) => {
  const callUuid = req.body?.CallUUID || req.query?.CallUUID || `sainik-${Date.now()}`;
  const parentName = String(req.query?.parentName || '').trim();
  const toNumber = req.body?.To || req.query?.to || '';
  const fromNumber = req.body?.From || config.plivoPhoneNumber || '';

  const opening = parentName
    ? `हेलो ${parentName} जी, मैं माया बोल रही हूँ गोकुलदास सैनिक स्कूल, खरगोन से। क्या आपके बच्चे ने इस बार कक्षा 9वीं के लिए सैनिक स्कूल एग्जाम का फॉर्म भरा है?`
    : 'हेलो, मैं माया बोल रही हूँ गोकुलदास सैनिक स्कूल, खरगोन से। क्या आपके बच्चे ने इस बार कक्षा 9वीं के लिए सैनिक स्कूल एग्जाम का फॉर्म भरा है?';

  const initialHistory = [{ role: 'assistant', content: opening }];
  activeSainikSessions.set(callUuid, initialHistory);

  upsertCallLog(callUuid, {
    direction: 'Outbound',
    from_number: fromNumber,
    to_number: toNumber,
    client_name: parentName || 'Parent (Gokuldas Sainik School)',
    status: 'In Progress',
    transcript: initialHistory,
    summary: '[Gokuldas Sainik School] Call answered',
  });

  const respondUrl = `${getBaseUrl(req)}/api/sainik-calls/respond?callUuid=${encodeURIComponent(callUuid)}`;
  const openVoice = await voiceElement(req, opening);
  const useElevenLabs = openVoice.startsWith('<Play>');
  const noInputText = 'जी, शायद आवाज़ नहीं आ पा रही है। मैं बाद में दोबारा कॉल कर लूँगी। नमस्कार!';
  const noInputVoice = useElevenLabs
    ? directPlayElement(req, noInputText)
    : `<Speak voice="Polly.Aditi">${escapeXml(noInputText)}</Speak>`;

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <GetInput action="${escapeXml(respondUrl)}" method="POST" inputType="speech" speechEndTimeout="2" executionTimeout="20" language="en-IN" hints="${escapeXml(HINDI_HINTS)}" redirect="true">
    ${openVoice}
  </GetInput>
  ${noInputVoice}
</Response>`;

  res.set('Content-Type', 'application/xml');
  res.send(xml);
});

// POST /api/sainik-calls/respond — Conversational Turn Handler
router.post('/respond', async (req, res) => {
  const callUuid = req.query?.callUuid || req.body?.CallUUID || `sainik-${Date.now()}`;
  const speech = String(req.body?.Speech || req.query?.Speech || req.body?.speech || '').trim();
  const respondUrl = `${getBaseUrl(req)}/api/sainik-calls/respond?callUuid=${encodeURIComponent(callUuid)}`;

  if (!speech) {
    const retryVoice = await voiceElement(req, 'जी, आपकी आवाज़ साफ़ नहीं आई। क्या आप एक बार फिर बोल सकते हैं?');
    const byeText = 'धन्यवाद जी, नमस्कार!';
    const byeVoice = retryVoice.startsWith('<Play>')
      ? directPlayElement(req, byeText)
      : `<Speak voice="Polly.Aditi">${escapeXml(byeText)}</Speak>`;
    const retryXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <GetInput action="${escapeXml(respondUrl)}" method="POST" inputType="speech" speechEndTimeout="2" executionTimeout="20" language="en-IN" hints="${escapeXml(HINDI_HINTS)}" redirect="true">
    ${retryVoice}
  </GetInput>
  ${byeVoice}
</Response>`;
    res.set('Content-Type', 'application/xml');
    return res.send(retryXml);
  }

  // Load history from memory or Supabase fallback (important on Vercel serverless)
  let history = activeSainikSessions.get(callUuid);
  if (!history && supabase) {
    try {
      const { data } = await supabase
        .from('call_logs')
        .select('transcript')
        .eq('call_uuid', callUuid)
        .maybeSingle();
      if (Array.isArray(data?.transcript)) history = data.transcript;
    } catch {
      // ignore
    }
  }
  history = history || [];

  // Instant opt-out handling
  if (isHardOptOut(speech)) {
    const bye = 'जी बिल्कुल, आपका समय देने के लिए धन्यवाद। नमस्कार!';
    const updated = [...history, { role: 'user', content: speech }, { role: 'assistant', content: bye }];
    activeSainikSessions.delete(callUuid);
    await upsertCallLog(callUuid, {
      status: 'Completed',
      transcript: updated,
      summary: '[Gokuldas Sainik School] Parent opted out / not interested',
    });

    const byeVoice = await voiceElement(req, bye);
    const hangupXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  ${byeVoice}
  <Hangup/>
</Response>`;
    res.set('Content-Type', 'application/xml');
    return res.send(hangupXml);
  }

  try {
    const rawReply = await generateFastReply(history, speech);
    const shouldEnd = /\[END_CALL\]/i.test(rawReply);
    const spoken = cleanSpoken(rawReply);

    const updated = [
      ...history,
      { role: 'user', content: speech },
      { role: 'assistant', content: spoken },
    ].slice(-16);
    activeSainikSessions.set(callUuid, updated);

    await upsertCallLog(callUuid, {
      status: shouldEnd ? 'Completed' : 'In Progress',
      transcript: updated,
      summary: `[Gokuldas Sainik School] ${updated.length} turns — Last: ${speech.slice(0, 100)}`,
    });

    if (shouldEnd) {
      activeSainikSessions.delete(callUuid);
      const endVoice = await voiceElement(req, spoken);
      const endXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  ${endVoice}
  <Hangup/>
</Response>`;
      res.set('Content-Type', 'application/xml');
      return res.send(endXml);
    }

    const spokenVoice = await voiceElement(req, spoken);
    const timeoutText = 'आपका समय देने के लिए धन्यवाद जी। नमस्कार!';
    const timeoutVoice = spokenVoice.startsWith('<Play>')
      ? directPlayElement(req, timeoutText)
      : `<Speak voice="Polly.Aditi">${escapeXml(timeoutText)}</Speak>`;

    const nextXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <GetInput action="${escapeXml(respondUrl)}" method="POST" inputType="speech" speechEndTimeout="2" executionTimeout="20" language="en-IN" hints="${escapeXml(HINDI_HINTS)}" redirect="true">
    ${spokenVoice}
  </GetInput>
  ${timeoutVoice}
</Response>`;

    res.set('Content-Type', 'application/xml');
    res.send(nextXml);
  } catch (err) {
    console.error('Sainik respond error:', err.message);
    const errVoice = await voiceElement(
      req,
      'माफ़ कीजिए जी, नेटवर्क में थोड़ी दिक्कत है। हमारी टीम आपको थोड़ी देर में कॉल कर लेगी। नमस्कार!'
    );
    const errXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  ${errVoice}
  <Hangup/>
</Response>`;
    res.set('Content-Type', 'application/xml');
    res.send(errXml);
  }
});

// Helper to place one Plivo outbound call
async function placePlivoCall(req, to, parentName = '') {
  const authHeader =
    'Basic ' + Buffer.from(`${config.plivoAuthId}:${config.plivoAuthToken}`).toString('base64');
  const answerUrl = `${getBaseUrl(req)}/api/sainik-calls/answer${
    parentName ? `?parentName=${encodeURIComponent(parentName)}` : ''
  }`;

  const response = await fetch(
    `https://api.plivo.com/v1/Account/${encodeURIComponent(config.plivoAuthId)}/Call/`,
    {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.plivoPhoneNumber.replace(/\s+/g, ''),
        to: String(to).replace(/\s+/g, ''),
        answer_url: answerUrl,
        answer_method: 'POST',
      }),
    }
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Plivo call failed (${response.status})`);
  }

  const callUuid = Array.isArray(data.request_uuid)
    ? data.request_uuid[0]
    : data.request_uuid || `sainik-out-${Date.now()}`;

  await upsertCallLog(callUuid, {
    direction: 'Outbound',
    from_number: config.plivoPhoneNumber,
    to_number: String(to).trim(),
    client_name: parentName || 'Parent (Gokuldas Sainik School)',
    status: 'Ringing',
    summary: '[Gokuldas Sainik School] Outbound call initiated',
  });

  return data;
}

// POST /api/sainik-calls/outbound — Trigger single outbound call to a parent
router.post('/outbound', async (req, res) => {
  if (!isPlivoConfigured) {
    return res.status(400).json({ error: 'Plivo credentials are not configured in environment.' });
  }
  const to = String(req.body?.to || '').trim();
  const parentName = String(req.body?.parent_name || '').trim();
  if (!to) {
    return res.status(400).json({ error: 'Parent phone number (to) is required.' });
  }

  try {
    const call = await placePlivoCall(req, to, parentName);
    res.json({ ok: true, call });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/sainik-calls/bulk-outbound — Trigger outbound calls to up to 25 parents
router.post('/bulk-outbound', async (req, res) => {
  if (!isPlivoConfigured) {
    return res.status(400).json({ error: 'Plivo credentials are not configured in environment.' });
  }
  const contacts = Array.isArray(req.body?.contacts) ? req.body.contacts.slice(0, 25) : [];
  if (contacts.length === 0) {
    return res.status(400).json({ error: 'Provide at least one parent contact.' });
  }

  const results = [];
  for (const c of contacts) {
    const phone = String(c?.phone || c?.to || '').trim();
    const name = String(c?.name || c?.parent_name || '').trim();
    if (!phone) continue;
    try {
      const call = await placePlivoCall(req, phone, name);
      results.push({ phone, name, ok: true, request_uuid: call.request_uuid });
    } catch (err) {
      results.push({ phone, name, ok: false, error: err.message });
    }
    await new Promise((r) => setTimeout(r, 400));
  }

  res.json({ ok: true, total: results.length, results });
});

// GET /api/sainik-calls/logs — Fetch recent Gokuldas Sainik School call logs & transcripts
router.get('/logs', async (req, res) => {
  if (!supabase) return res.json({ items: [] });
  try {
    const { data, error } = await supabase
      .from('call_logs')
      .select('*')
      .ilike('summary', '%Gokuldas Sainik School%')
      .order('created_at', { ascending: false })
      .limit(40);
    if (error) throw error;
    res.json({ items: data || [] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
