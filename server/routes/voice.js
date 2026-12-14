import express from 'express';
import {
  config,
  isDeepgramConfigured,
  isElevenLabsConfigured,
  isGeminiConfigured,
} from '../config.js';

const router = express.Router();

function cleanTextForSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
}

// Fast native multimodal audio transcription via Google Gemini (Hindi, Hinglish, Punjabi, English)
async function transcribeWithGemini(audioBuffer, rawMimeType) {
  const mimeType = String(rawMimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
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

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: 'Transcribe this audio accurately in the exact language spoken (Hindi, Hinglish, Punjabi, or English). Output ONLY the clean transcript text with no commentary or quotes.',
          },
          {
            inlineData: {
              mimeType,
              data: audioBuffer.toString('base64'),
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 256,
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
  return null;
}

// POST /api/voice/transcribe — Google Gemini Native Audio STT (Primary) + Deepgram Fallback
router.post(
  '/transcribe',
  express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '15mb' }),
  async (req, res) => {
    try {
      if (!req.body || !req.body.length) {
        return res.status(400).json({ error: 'No audio received.' });
      }

      const contentType = req.headers['content-type'] || 'audio/webm';

      // 1. Primary: Google Gemini fast native audio transcription
      if (isGeminiConfigured) {
        try {
          const transcript = await transcribeWithGemini(req.body, contentType);
          if (transcript) {
            return res.json({ transcript, provider: 'google-gemini' });
          }
        } catch (err) {
          console.warn('Gemini audio transcription fallback to Deepgram:', err.message);
        }
      }

      // 2. Fallback: Deepgram STT
      if (!isDeepgramConfigured) {
        return res.status(400).json({
          error: 'GEMINI_API_KEY or DEEPGRAM_API_KEY is required for voice transcription.',
        });
      }

      const dgUrl =
        'https://api.deepgram.com/v1/listen?model=nova-2&smart_format=true&detect_language=true';

      const response = await fetch(dgUrl, {
        method: 'POST',
        headers: {
          Authorization: `Token ${config.deepgramApiKey}`,
          'Content-Type': contentType,
        },
        body: req.body,
      });

      if (!response.ok) {
        const errText = await response.text();
        return res.status(response.status).json({
          error: `Deepgram error (${response.status}): ${errText.slice(0, 220)}`,
        });
      }

      const data = await response.json();
      const transcript =
        data?.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() || '';

      res.json({ transcript, provider: 'deepgram' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// POST /api/voice/speak — Low-latency Text-to-Speech via ElevenLabs
router.post('/speak', async (req, res) => {
  try {
    if (!isElevenLabsConfigured) {
      return res.status(400).json({ error: 'ELEVENLABS_API_KEY is not configured in .env yet.' });
    }

    const cleaned = cleanTextForSpeech(req.body?.text);
    if (!cleaned) {
      return res.status(400).json({ error: 'Text is required for speech.' });
    }

    const voiceId = config.elevenLabsVoiceId || '1qEiC6qsybMkmnNdVMbK';
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'xi-api-key': config.elevenLabsApiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text: cleaned,
        model_id: 'eleven_flash_v2_5',
        voice_settings: {
          stability: 0.45,
          similarity_boost: 0.78,
          style: 0.25,
          use_speaker_boost: true,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(response.status).json({
        error: `ElevenLabs error (${response.status}): ${errText.slice(0, 220)}`,
      });
    }

    const arrayBuffer = await response.arrayBuffer();
    res.setHeader('Content-Type', 'audio/mpeg');
    res.send(Buffer.from(arrayBuffer));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
