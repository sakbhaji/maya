import express from 'express';
import { config, isDeepgramConfigured, isElevenLabsConfigured } from '../config.js';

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

// POST /api/voice/transcribe — Speech-to-Text via Deepgram (English, Hindi, Hinglish, Punjabi)
router.post(
  '/transcribe',
  express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '15mb' }),
  async (req, res) => {
    try {
      if (!isDeepgramConfigured) {
        return res.status(400).json({ error: 'DEEPGRAM_API_KEY is not configured in .env yet.' });
      }
      if (!req.body || !req.body.length) {
        return res.status(400).json({ error: 'No audio received.' });
      }

      const contentType = req.headers['content-type'] || 'audio/webm';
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

      res.json({ transcript });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// POST /api/voice/speak — Text-to-Speech via ElevenLabs (Multilingual v2 for Hindi/Hinglish/English)
router.post('/speak', async (req, res) => {
  try {
    if (!isElevenLabsConfigured) {
      return res.status(400).json({ error: 'ELEVENLABS_API_KEY is not configured in .env yet.' });
    }

    const cleaned = cleanTextForSpeech(req.body?.text);
    if (!cleaned) {
      return res.status(400).json({ error: 'Text is required for speech.' });
    }

    const voiceId = config.elevenLabsVoiceId || 'EXAVITQu4vr4xnSDxMaL';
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
        model_id: config.elevenLabsModel || 'eleven_multilingual_v2',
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
