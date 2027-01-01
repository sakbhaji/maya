import express from 'express';
import { config, isElevenLabsConfigured, isGeminiConfigured, isMetaAIConfigured, isPlivoConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';

const router = express.Router();
router.use(express.urlencoded({ extended: true }));

// Short-lived in-memory session & audio caches per active call (backed by Supabase call_logs)
const activeSainikSessions = new Map();
const audioCache = new Map();

const MONIKA_VOICE_ID = '1qEiC6qsybMkmnNdVMbK';
// Pre-made ElevenLabs female voices that work on Free API keys with eleven_flash_v2_5 Hindi
const FREE_TIER_FALLBACK_VOICES = [
  'EXAVITQu4vr4xnSDxMaL', // Sarah (warm, natural female)
  'cgSgspJ2msm6clMCkdW9', // Jessica (expressive female)
  'pFZP5JQG7iQjIQuC4Bku', // Lily
];

const SAINIK_SYSTEM_PROMPT = `You are Maya, a warm, polite, natural-sounding female Admissions Counsellor from Gokuldas Sainik School (GPS Team), Khargone, Madhya Pradesh, on an outbound phone call.

VOICE & SPEED RULES (CRITICAL):
- Speak like a real human on a phone call: keep every reply ultra-short (1–2 crisp spoken sentences, max 12–18 words per turn) for sub-second latency.
- Use natural Indian conversational fillers softly ("जी", "अच्छा", "बिल्कुल", "जी समझ सकती हूँ") so you sound genuinely human, never robotic or scripted.
- Ask ONLY ONE question per turn. Wait for the parent to finish.
- Language: Start in natural, polite everyday Hindi. If the parent starts in Hindi/Hinglish, keep the ENTIRE call in Hindi even if they say "yes", "no", "ok", "fees", or "call". Switch to English ONLY if they speak full English or ask for English.
- Identity: If asked "कौन बोल रहा है?" / "Who is this?", say: "मैं माया हूँ, गोकुलदास सैनिक स्कूल, खरगोन की टीम से।" Never say you are an AI or bot, and never claim to be from NTA or the Government.
- Target call duration: 60–90 seconds. Keep it helpful, not pushy.

STRICT FACT RULES:
- NEVER state fixed AISSEE exam dates, registration deadlines, or admit card dates (NTA updates them per notification).
- NEVER quote unapproved 2027–28 fees. Say fees include academics, hostel, meals, sports, spoken English & NDA prep, with scholarships/instalments explained by our Senior Counsellor.
- Verified School Facts (share max 1–2 points briefly when asked): Approved New Sainik School (Sainik School Society, AISSEE admission), Khargone MP; GPS legacy since 2004; Principal Lt. Col. Avnish Tyagi (RIMC & ex-Principal, RMS Ajmer); IIT Bombay alumnus Director; focus on Spoken English, Leadership & NDA prep.

CALL FLOW:
1. OPENING ALREADY ASKED:
   - You ALREADY introduced yourself and asked: "क्या आपके बच्चे ने इस बार कक्षा 9वीं के लिए सैनिक स्कूल एग्जाम का फॉर्म भरा है?"
   - Do NOT repeat this question if the parent answered. Directly respond to their answer.
2. IF APPLIED ("Yes", "Yeah", "हाँ", "जी", "भरा है"):
   - Ask permission first (NEVER assume): "बहुत बढ़िया! क्या हमारी टीम आपको व्हाट्सएप पर एग्जाम अपडेट्स, पैटर्न और तैयारी की जानकारी भेज सकती है?"
   - If YES: "जी ठीक है, हमने आपका नंबर नोट कर लिया है। वैसे क्या आप गोकुलदास सैनिक स्कूल, खरगोन के बारे में जानना चाहेंगे?"
   - If NO: "कोई बात नहीं जी। क्या आप गोकुलदास सैनिक स्कूल, खरगोन के बारे में जानना चाहेंगे?"
3. IF NOT APPLIED ("नहीं भरा" / "सोच रहे हैं" / "No"):
   - Ask gently: "अच्छा, तो क्या फॉर्म भरना रह गया, या इस बार परीक्षा नहीं दे रहे?"
   - If missed/undecided: offer WhatsApp NTA registration updates & quick team help.
   - If not appearing / already in Sainik School: wish well and close politely with end_call: true.
4. IF INTERESTED / HAS QUESTION (Fees, Hostel, Old vs New Sainik School, Distance, English):
   - Give 1 crisp, reassuring spoken answer (1–2 lines), then offer the next step:
     "आगे आप सीनियर काउंसलर से कॉल पर बात करना चाहेंगे, खरगोन कैंपस विजिट प्लान करेंगे, या व्हाट्सएप पर ब्रोशर और फीस की जानकारी भेज दूँ?"
   - If callback/visit confirmed: confirm time warmly and close with end_call: true.
5. OPT-OUT / BUSY:
   - If busy: "कोई बात नहीं जी, मैं किस समय दोबारा कॉल करूँ?"
   - If "not interested" / "call mat karo": "जी बिल्कुल, आपका समय देने के लिए धन्यवाद। नमस्कार!" with end_call: true.`;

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
  const preferredVoice = (process.env.SAINIK_ELEVENLABS_VOICE_ID || MONIKA_VOICE_ID).trim();
  if (!isElevenLabsConfigured) {
    return debug ? { ok: false, voiceId: preferredVoice, error: 'ELEVENLABS_API_KEY not configured' } : null;
  }

  const candidateVoices = Array.from(new Set([preferredVoice, ...FREE_TIER_FALLBACK_VOICES]));
  // Use eleven_flash_v2_5 first for ultra-fast (~400ms) Monika Hindi speech, fallback to eleven_multilingual_v2
  const models = Array.from(new Set(['eleven_flash_v2_5', config.elevenLabsModel || 'eleven_multilingual_v2']));
  let lastStatus = null;
  let lastError = null;
  let monikaNote = null;

  for (const voiceId of candidateVoices) {
    for (const modelId of models) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const ttsRes = await fetch(
          `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_64&optimize_streaming_latency=3`,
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
              voice_settings: {
                stability: 0.38,
                similarity_boost: 0.80,
                style: 0.35,
                use_speaker_boost: true,
              },
            }),
            signal: controller.signal,
          }
        );
        clearTimeout(timer);
        lastStatus = ttsRes.status;
        if (ttsRes.ok) {
          const buf = Buffer.from(await ttsRes.arrayBuffer());
          return debug
            ? {
                ok: true,
                voiceId,
                model: modelId,
                format: 'mp3_44100_64',
                status: ttsRes.status,
                audioBytes: buf.length,
                ...(monikaNote ? { monikaNote } : {}),
              }
            : buf;
        }
        const errBody = (await ttsRes.text()).slice(0, 300);
        lastError = errBody;
        if (ttsRes.status === 402 && voiceId === MONIKA_VOICE_ID) {
          monikaNote =
            'Monika returned 402 on this API key — check that Vercel ELEVENLABS_API_KEY is from your upgraded Starter account.';
          break;
        }
      } catch (err) {
        lastError = err.message;
      }
    }
  }
  return debug ? { ok: false, voiceId: preferredVoice, status: lastStatus, error: lastError, monikaNote } : null;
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

// Download Plivo recorded audio turn (SSRF-safe host allowlist before optional Basic Auth)
function isAllowedPlivoRecordingUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'plivo.com' ||
      host.endsWith('.plivo.com') ||
      host === 's3.amazonaws.com' ||
      /^s3[.-][a-z0-9-]+\.amazonaws\.com$/i.test(host)
    );
  } catch {
    return false;
  }
}

async function downloadPlivoRecording(recordUrl) {
  if (!isAllowedPlivoRecordingUrl(recordUrl)) {
    throw new Error('Disallowed recording URL host or protocol');
  }
  let res = await fetch(recordUrl);
  if (!res.ok && isPlivoConfigured) {
    const authHeader =
      'Basic ' + Buffer.from(`${config.plivoAuthId}:${config.plivoAuthToken}`).toString('base64');
    res = await fetch(recordUrl, { headers: { Authorization: authHeader } });
  }
  if (!res.ok) {
    throw new Error(`Recording fetch failed (${res.status})`);
  }
  const contentType = (res.headers.get('content-type') || 'audio/mpeg').split(';')[0].trim();
  const buf = Buffer.from(await res.arrayBuffer());
  return { buf, mimeType: contentType || 'audio/mpeg' };
}

// Single-pass Google Gemini native audio STT + Maya Hindi reply (fastest & highest accuracy for Indian Hindi/Hinglish!)
async function understandAudioAndReply(history, audioBuf, mimeType) {
  if (!isGeminiConfigured) {
    return {
      heard: '',
      reply: 'जी धन्यवाद! क्या आपके बच्चे ने इस बार कक्षा 9वीं के लिए सैनिक स्कूल का फॉर्म भरा है?',
      end_call: false,
      debugError: 'GEMINI_API_KEY not configured',
    };
  }

  const candidateModels = Array.from(
    new Set([config.geminiModel, 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-4-neon'].filter(Boolean))
  );
  const key = encodeURIComponent(config.geminiApiKey);

  const historyText = history
    .slice(-8)
    .map((m) => `${m.role === 'assistant' ? 'Maya' : 'Parent'}: ${m.content}`)
    .join('\n');

  const prompt = `Conversation so far:\n${historyText}\n\nListen carefully to the parent's latest audio reply (Hindi, Hinglish, or English — including short replies like "Yes", "Haan", "Ji", "No", "Nahi", "Bhara hai").
Return ONLY a valid JSON object (no markdown fences):
{"heard": "exact words the parent spoke (or empty string if pure silence/noise)", "reply": "Maya's next natural 1-2 sentence spoken Hindi reply (max 18 words)", "end_call": false}
If the parent was silent (heard is empty), set reply to "जी, आपकी आवाज़ साफ़ नहीं आई। क्या आपके बच्चे ने इस बार सैनिक स्कूल का फॉर्म भरा है?" and end_call to false.`;

  const payload = {
    systemInstruction: { parts: [{ text: SAINIK_SYSTEM_PROMPT }] },
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: mimeType || 'audio/mpeg',
              data: audioBuf.toString('base64'),
            },
          },
          { text: prompt },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.25,
      maxOutputTokens: 200,
      responseMimeType: 'application/json',
    },
  };

  let lastErr = '';
  for (const model of candidateModels) {
    const endpoints = config.geminiApiKey.startsWith('AQ.')
      ? [
          `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${key}`,
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
        ]
      : [
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
          `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${key}`,
        ];

    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const data = await res.json();
          const raw = (data.candidates?.[0]?.content?.parts || [])
            .filter((p) => p.text)
            .map((p) => p.text)
            .join(' ')
            .trim();
          if (raw) {
            try {
              const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, '').trim());
              return {
                heard: String(parsed.heard || '').trim(),
                reply: cleanSpoken(parsed.reply || ''),
                end_call: Boolean(parsed.end_call),
                modelUsed: model,
              };
            } catch {
              return {
                heard: '(audio)',
                reply: cleanSpoken(raw),
                end_call: /\[END_CALL\]/i.test(raw),
                modelUsed: model,
              };
            }
          }
        } else {
          lastErr = `${model} -> HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`;
        }
      } catch (err) {
        lastErr = `${model} -> ${err.message}`;
      }
    }
  }

  console.warn('All Gemini audio models failed:', lastErr);
  return {
    heard: '',
    reply: 'जी, आपकी आवाज़ साफ़ नहीं आई। क्या आप एक बार फिर बोल सकते हैं?',
    end_call: false,
    debugError: lastErr,
  };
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

// GET /api/sainik-calls/debug-voice — Health check for ElevenLabs Monika voice + Gemini brain on Vercel
router.get('/debug-voice', async (req, res) => {
  const t0 = Date.now();
  const voiceResult = await synthesizeElevenLabs('हेलो, मैं माया बोल रही हूँ।', { debug: true });
  const voiceMs = Date.now() - t0;

  let brain = { configured: isGeminiConfigured, ok: false };
  if (isGeminiConfigured) {
    const t1 = Date.now();
    const key = encodeURIComponent(config.geminiApiKey);
    for (const model of ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-4-neon']) {
      const url = config.geminiApiKey.startsWith('AQ.')
        ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${key}`
        : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
      try {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'Say OK in 1 word' }] }],
          }),
        });
        if (r.ok) {
          brain = { configured: true, ok: true, model, ms: Date.now() - t1 };
          break;
        }
        brain = { configured: true, ok: false, model, status: r.status, error: (await r.text()).slice(0, 160) };
      } catch (e) {
        brain = { configured: true, ok: false, model, error: e.message };
      }
    }
  }
  res.json({ elevenLabsConfigured: isElevenLabsConfigured, voiceMs, ...voiceResult, brain });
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

// POST/GET /api/sainik-calls/answer — Plivo Answer XML (Opening Hindi Greeting + Record for Gemini Native Audio STT)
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

  // Use Plivo <Record> with 2s silence detection -> sends MP3 to Google Gemini native audio STT+LLM!
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  ${openVoice}
  <Record action="${escapeXml(respondUrl)}" method="POST" fileFormat="mp3" timeout="2" maxLength="12" playBeep="false" finishOnKey="none" redirect="true" />
  ${noInputVoice}
</Response>`;

  res.set('Content-Type', 'application/xml');
  res.send(xml);
});

// POST /api/sainik-calls/respond — Receives Plivo <Record> MP3 URL -> Google Gemini Native Audio STT + Reply
router.post('/respond', async (req, res) => {
  const callUuid = req.query?.callUuid || req.body?.CallUUID || `sainik-${Date.now()}`;
  const recordUrl = String(req.body?.RecordUrl || req.query?.RecordUrl || '').trim();
  const durationSec = Number(req.body?.RecordingDuration || 0);
  const respondUrl = `${getBaseUrl(req)}/api/sainik-calls/respond?callUuid=${encodeURIComponent(callUuid)}`;

  // Load conversation history from memory or Supabase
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

  if (!recordUrl) {
    const retryVoice = await voiceElement(req, 'जी, आपकी आवाज़ साफ़ नहीं आई। क्या आप एक बार फिर बोल सकते हैं?');
    const byeText = 'धन्यवाद जी, नमस्कार!';
    const byeVoice = retryVoice.startsWith('<Play>')
      ? directPlayElement(req, byeText)
      : `<Speak voice="Polly.Aditi">${escapeXml(byeText)}</Speak>`;
    const retryXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  ${retryVoice}
  <Record action="${escapeXml(respondUrl)}" method="POST" fileFormat="mp3" timeout="2" maxLength="12" playBeep="false" finishOnKey="none" redirect="true" />
  ${byeVoice}
</Response>`;
    res.set('Content-Type', 'application/xml');
    return res.send(retryXml);
  }

  try {
    const { buf, mimeType } = await downloadPlivoRecording(recordUrl);
    const turn = await understandAudioAndReply(history, buf, mimeType);
    const heard = turn.heard;
    const spoken = turn.reply || 'जी, क्या आप एक बार फिर बोल सकते हैं?';
    const shouldEnd = turn.end_call || isHardOptOut(heard);

    const updated = [
      ...history,
      { role: 'user', content: heard || `(silence ${durationSec}s)` },
      { role: 'assistant', content: spoken },
    ].slice(-16);
    activeSainikSessions.set(callUuid, updated);

    await upsertCallLog(callUuid, {
      status: shouldEnd ? 'Completed' : 'In Progress',
      transcript: updated,
      summary: `[Gokuldas Sainik School] ${updated.length} turns — Last: ${(heard || 'silence').slice(0, 100)}`,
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
  ${spokenVoice}
  <Record action="${escapeXml(respondUrl)}" method="POST" fileFormat="mp3" timeout="2" maxLength="12" playBeep="false" finishOnKey="none" redirect="true" />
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

const ELEVENLABS_SAINIK_AGENT_ID = (
  process.env.ELEVENLABS_SAINIK_AGENT_ID || 'agent_5501m9tv5xgve6nrcgmx4j8ardvt'
).trim();
const ELEVENLABS_SAINIK_PHONE_ID = (
  process.env.ELEVENLABS_SAINIK_PHONE_ID || 'phnum_7601m9txhf7vegktkqdqgkpghsvq'
).trim();

function normalizeIndianE164(raw) {
  const digits = String(raw || '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits;
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return digits.startsWith('+') ? digits : `+${digits}`;
}

// Primary: Place real-time ElevenAgents outbound call over Plivo SIP Trunk
async function placeElevenAgentsCall(to, parentName = '') {
  const toNumber = normalizeIndianE164(to);
  const body = {
    agent_id: ELEVENLABS_SAINIK_AGENT_ID,
    agent_phone_number_id: ELEVENLABS_SAINIK_PHONE_ID,
    to_number: toNumber,
    async: true,
    ...(parentName
      ? {
          conversation_initiation_client_data: {
            dynamic_variables: { parent_name: parentName },
          },
        }
      : {}),
  };

  const response = await fetch('https://api.elevenlabs.io/v1/convai/sip-trunk/outbound-call', {
    method: 'POST',
    headers: {
      'xi-api-key': config.elevenLabsApiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) {
    throw new Error(data.detail?.message || data.message || data.error || `ElevenAgents SIP call failed (${response.status})`);
  }

  const callUuid = data.conversation_id || data.sip_call_id || `el-sainik-${Date.now()}`;
  await upsertCallLog(callUuid, {
    direction: 'Outbound',
    from_number: config.plivoPhoneNumber || '+912269854688',
    to_number: toNumber,
    client_name: parentName || 'Parent (Gokuldas Sainik School)',
    status: 'Ringing',
    summary: `[Gokuldas Sainik School] ElevenAgents real-time call dispatched (${data.sip_call_id || callUuid})`,
  });

  return {
    provider: 'elevenagents_sip',
    request_uuid: callUuid,
    conversation_id: data.conversation_id || null,
    sip_call_id: data.sip_call_id || null,
    message: data.message || 'Outbound call dispatched via ElevenAgents',
  };
}

// Fallback: Place one Plivo XML outbound call if ElevenLabs API key is absent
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

async function dispatchSainikOutbound(req, to, parentName = '') {
  if (isElevenLabsConfigured && ELEVENLABS_SAINIK_AGENT_ID && ELEVENLABS_SAINIK_PHONE_ID) {
    return placeElevenAgentsCall(to, parentName);
  }
  if (isPlivoConfigured) {
    return placePlivoCall(req, to, parentName);
  }
  throw new Error('Neither ElevenLabs Agents nor Plivo credentials are configured in environment.');
}

// POST /api/sainik-calls/outbound — Trigger single real-time outbound call to a parent
router.post('/outbound', async (req, res) => {
  const to = String(req.body?.to || '').trim();
  const parentName = String(req.body?.parent_name || '').trim();
  if (!to) {
    return res.status(400).json({ error: 'Parent phone number (to) is required.' });
  }

  try {
    const call = await dispatchSainikOutbound(req, to, parentName);
    res.json({ ok: true, call });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/sainik-calls/bulk-outbound — Trigger real-time outbound calls to up to 25 parents
router.post('/bulk-outbound', async (req, res) => {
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
      const call = await dispatchSainikOutbound(req, phone, name);
      results.push({ phone, name, ok: true, request_uuid: call.request_uuid, conversation_id: call.conversation_id });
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
