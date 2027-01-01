import crypto from 'crypto';
import { config, isGeminiConfigured, isMetaAIConfigured, isWhatsAppConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';

export const POSTER_STORE_SESSION_TITLE = '__MAYA_POSTER_STORE__';
let cachedPosterSessionId = null;
const memoryPosterFallback = new Map();

const META_MUSE_IMAGE_MODELS = [
  'muse-image-2.0',
  'muse-image-1.0',
];

const GEMINI_IMAGE_MODELS = [
  'gemini-3.1-flash-image',
  'gemini-2.5-flash-image',
  'gemini-nano-banana-3',
  'gemini-3-pro-image',
  'gemini-3.1-flash-lite-image',
];

const SUPPORTED_ASPECT_RATIOS = new Set(['1:1', '4:5', '3:4', '9:16', '16:9', '4:3']);

async function getPosterStoreSessionId() {
  if (!supabase) return null;
  if (cachedPosterSessionId) return cachedPosterSessionId;
  try {
    const { data: existing } = await supabase
      .from('chat_sessions')
      .select('id')
      .eq('title', POSTER_STORE_SESSION_TITLE)
      .limit(1);
    if (existing && existing[0]?.id) {
      cachedPosterSessionId = existing[0].id;
      return cachedPosterSessionId;
    }
    const { data: created, error } = await supabase
      .from('chat_sessions')
      .insert({ title: POSTER_STORE_SESSION_TITLE })
      .select('id')
      .single();
    if (!error && created?.id) {
      cachedPosterSessionId = created.id;
      return cachedPosterSessionId;
    }
  } catch {
    // fallback to in-memory store
  }
  return null;
}

export async function saveGeneratedPoster({
  base64Data,
  mimeType = 'image/png',
  topic = '',
  headline = '',
  aspectRatio = '4:5',
  modelUsed = '',
  caption = '',
}) {
  const posterId = `gtp_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
  const record = {
    posterId,
    ext,
    mimeType,
    topic,
    headline,
    aspectRatio,
    modelUsed,
    caption,
    createdAt: new Date().toISOString(),
    base64Data,
  };

  memoryPosterFallback.set(posterId, record);
  if (memoryPosterFallback.size > 20) {
    const oldestKey = memoryPosterFallback.keys().next().value;
    memoryPosterFallback.delete(oldestKey);
  }

  const sessionId = await getPosterStoreSessionId();
  let persistedInSupabase = false;
  if (supabase && sessionId) {
    try {
      const { error } = await supabase.from('chat_messages').insert({
        session_id: sessionId,
        role: 'assistant',
        content: JSON.stringify(record),
        actions_json: [{ posterId, topic, headline, mimeType, modelUsed, createdAt: record.createdAt }],
      });
      if (error) {
        console.warn('[PosterStudio] Supabase poster insert error:', error.message);
      } else {
        persistedInSupabase = true;
      }
    } catch (err) {
      console.warn('[PosterStudio] Supabase poster persist warning:', err.message);
    }
  }

  const rawBase = (config.publicBaseUrl || 'https://www.gurujitravel.online').replace(/\/+$/, '');
  const publicBase = /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(rawBase)
    ? 'https://www.gurujitravel.online'
    : rawBase;
  return {
    posterId,
    mimeType,
    ext,
    publicUrl: `${publicBase}/api/posters/${posterId}.${ext}`,
    sizeKb: Math.round((base64Data.length * 0.75) / 1024),
    persistedInSupabase,
  };
}

export async function getStoredPosterById(rawId) {
  const posterId = String(rawId || '').replace(/\.(png|jpe?g|webp)$/i, '').trim();
  if (!posterId) return null;

  if (memoryPosterFallback.has(posterId)) {
    return memoryPosterFallback.get(posterId);
  }

  const sessionId = await getPosterStoreSessionId();
  if (!supabase || !sessionId) return null;

  try {
    const { data } = await supabase
      .from('chat_messages')
      .select('content')
      .eq('session_id', sessionId)
      .ilike('content', `%"posterId":"${posterId}"%`)
      .order('created_at', { ascending: false })
      .limit(1);
    if (data && data[0]?.content) {
      const parsed = JSON.parse(data[0].content);
      memoryPosterFallback.set(posterId, parsed);
      return parsed;
    }
  } catch (err) {
    console.warn('[PosterStudio] Fetch poster error:', err.message);
  }
  return null;
}

export async function listStoredPosters(limit = 12) {
  const sessionId = await getPosterStoreSessionId();
  if (!supabase || !sessionId) {
    return Array.from(memoryPosterFallback.values())
      .slice(-limit)
      .reverse()
      .map(({ base64Data, ...meta }) => ({
        ...meta,
        publicUrl: `${(config.publicBaseUrl || 'https://www.gurujitravel.online').replace(/\/+$/, '')}/api/posters/${meta.posterId}.${meta.ext || 'png'}`,
      }));
  }
  try {
    const { data } = await supabase
      .from('chat_messages')
      .select('actions_json, created_at')
      .eq('session_id', sessionId)
      .order('created_at', { ascending: false })
      .limit(limit);
    const publicBase = (config.publicBaseUrl || 'https://www.gurujitravel.online').replace(/\/+$/, '');
    return (data || [])
      .map((row) => (Array.isArray(row.actions_json) ? row.actions_json[0] : null))
      .filter((m) => m && m.posterId)
      .map((m) => ({
        ...m,
        publicUrl: `${publicBase}/api/posters/${m.posterId}.${String(m.mimeType || '').includes('jpeg') ? 'jpg' : 'png'}`,
      }));
  } catch {
    return [];
  }
}

export function buildArtDirectedPosterPrompt({
  topic,
  occasion = '',
  headline = '',
  subheadline = '',
  ctaText = '',
  aspectRatio = '4:5',
  stylePreset = 'luxury-editorial',
  trendNotes = '',
  customPrompt = '',
}) {
  if (customPrompt && customPrompt.trim().length > 40) {
    return customPrompt.trim();
  }

  const safeHeadline = (headline || topic || 'GURUJI TRAVEL').trim();
  const safeSub = (subheadline || 'Your Trusted Canada–India Travel Partner').trim();
  const safeCta = (ctaText || '+1 780-263-2221  •  @gurujiinternationaltravel').trim();

  const styleDirections = {
    'luxury-editorial':
      'Authentic 2027 Condé Nast Traveler / Kinfolk editorial magazine photography poster. Shot on 35mm medium-format film aesthetic: real-world warm golden-hour photography (such as a serene airplane window seat overlooking sunlit golden clouds or iconic warm architectural skyline), natural subtle film grain, subtle dark editorial gradient at bottom for razor-sharp typography legibility, generous negative space. STRICTLY NO cheesy AI clipart, NO cartoon fireworks, NO neon globes.',
    'festive-warm':
      'Modern 2027 upscale editorial festive poster. Full-bleed candid warm golden-hour photography (warm glowing lanterns, sunlit heritage travel architecture, or serene dawn view above golden clouds), natural film grain, warm ivory editorial typography, ultra-clean composition. STRICTLY NO cliché cartoon fireworks + airplane silhouettes.',
    'minimal-modern':
      'Contemporary 2027 Swiss-editorial Instagram travel poster. Warm matte ivory (#FAF7F2) canvas with a sleek clean-bordered high-resolution travel photograph in the center, bold high-contrast midnight navy serif headline, ultra-clean minimal layout.',
    'bold-promo':
      'High-converting 2027 luxury airline campaign poster (Emirates / Qatar Airways editorial campaign style). Crisp real-world destination or wing-view photography at sunset, clean minimal typography overlay, clear visual focal point, zero clutter.',
  };

  const chosenStyle = styleDirections[stylePreset] || styleDirections['luxury-editorial'];

  return [
    `Create an authentic, scroll-stopping 2027 Instagram travel agency poster (${aspectRatio} aspect ratio) for "GURUJI TRAVEL" (Canada's trusted India-Canada & international travel agency).`,
    `Occasion / Campaign: ${occasion || topic}.`,
    `Visual Direction: ${chosenStyle}`,
    trendNotes ? `2027 Trend Direction: ${trendNotes}` : '',
    `Typography & Exact Text Layout (render all text sharply with perfect spelling, zero extra gibberish text):`,
    `- Subtle minimal brand mark at top in small tracked uppercase warm ivory: "GURUJI TRAVEL"`,
    `- Main hero headline in refined high-contrast editorial serif (clean, modern, never garish): "${safeHeadline}"`,
    `- Short subheadline in light clean sans-serif: "${safeSub}"`,
    `- Minimal sleek footer line at the very bottom: "${safeCta}"`,
    `Strict quality rules: Must look like a real luxury travel campaign photographed by a human creative studio, NOT generic AI art. Avoid cliché airplane-with-fireworks clipart, neon glows, or busy icons. Crisp contrast, balanced negative space, no watermarks.`,
  ]
    .filter(Boolean)
    .join('\n');
}

async function generateWithMetaMuseImage(prompt, aspectRatio = '4:5') {
  if (!isMetaAIConfigured) {
    return { ok: false, error: 'META_AI_API_KEY is not configured.', authError: false };
  }
  const sizeMap = {
    '1:1': '1024x1024',
    '4:5': '1024x1280',
    '3:4': '1024x1365',
    '9:16': '1024x1792',
    '16:9': '1792x1024',
    '4:3': '1365x1024',
  };
  const base = (config.metaAiBaseUrl || 'https://api.meta.ai/v1').replace(/\/+$/, '');
  const errors = [];
  let authError = false;

  for (const model of META_MUSE_IMAGE_MODELS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 40000);
    try {
      const res = await fetch(`${base}/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.metaAiApiKey}`,
        },
        body: JSON.stringify({
          model,
          prompt,
          size: sizeMap[aspectRatio] || '1024x1280',
          response_format: 'b64_json',
        }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.data?.[0]?.b64_json) {
        return {
          ok: true,
          base64Data: data.data[0].b64_json,
          mimeType: 'image/png',
          modelUsed: `meta/${model}`,
        };
      }
      if (res.ok && data?.data?.[0]?.url) {
        const imgRes = await fetch(data.data[0].url);
        if (imgRes.ok) {
          const buf = Buffer.from(await imgRes.arrayBuffer());
          return {
            ok: true,
            base64Data: buf.toString('base64'),
            mimeType: imgRes.headers.get('content-type') || 'image/png',
            modelUsed: `meta/${model}`,
          };
        }
      }
      const msg = data?.error?.message || `HTTP ${res.status}`;
      if (res.status === 401 || res.status === 403) authError = true;
      errors.push(`${model} (${res.status}): ${msg.slice(0, 120)}`);
      if (res.status === 401) break;
    } catch (err) {
      errors.push(`${model}: ${err.message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, authError, error: errors.join(' | ').slice(0, 350) };
}

async function generateWithGeminiImage(prompt, aspectRatio = '4:5') {
  if (!isGeminiConfigured) {
    return { ok: false, error: 'GEMINI_API_KEY is not configured.', quotaExceeded: false };
  }
  const key = encodeURIComponent(config.geminiApiKey);
  const errors = [];
  let quotaCount = 0;

  for (const model of GEMINI_IMAGE_MODELS) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseModalities: ['IMAGE', 'TEXT'],
            imageConfig: { aspectRatio },
          },
        }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const imgPart = parts.find((p) => p.inlineData?.data);
        if (imgPart?.inlineData?.data) {
          return {
            ok: true,
            base64Data: imgPart.inlineData.data,
            mimeType: imgPart.inlineData.mimeType || 'image/png',
            modelUsed: model,
          };
        }
        errors.push(`${model}: no image returned`);
      } else {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        if (res.status === 429) quotaCount += 1;
        errors.push(`${model} (${res.status}): ${msg.slice(0, 120)}`);
      }
    } catch (err) {
      errors.push(`${model}: ${err.message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    quotaExceeded: quotaCount > 0,
    error: errors.join(' | ').slice(0, 350),
  };
}

async function generateWithOpenAIImage(prompt, aspectRatio = '4:5') {
  const openAiKey = (process.env.OPENAI_API_KEY || '').trim();
  if (!openAiKey) return { ok: false, error: 'OPENAI_API_KEY not configured' };

  const sizeMap = {
    '1:1': '1024x1024',
    '4:5': '1024x1536',
    '3:4': '1024x1536',
    '9:16': '1024x1536',
    '16:9': '1536x1024',
    '4:3': '1536x1024',
  };
  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${openAiKey}`,
    },
    body: JSON.stringify({
      model: 'gpt-image-1',
      prompt,
      size: sizeMap[aspectRatio] || '1024x1536',
      quality: 'high',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data?.data?.[0]?.b64_json) {
    return {
      ok: true,
      base64Data: data.data[0].b64_json,
      mimeType: 'image/png',
      modelUsed: 'openai/gpt-image-1',
    };
  }
  return { ok: false, error: data?.error?.message || `OpenAI HTTP ${res.status}` };
}

const VALID_WA_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

export function detectImageMimeFromBuffer(buffer, fallbackMime = 'image/png') {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;
  // PNG: 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  const normalized = String(fallbackMime || '').toLowerCase().split(';')[0].trim();
  if (VALID_WA_IMAGE_MIMES.has(normalized)) {
    return normalized === 'image/jpg' ? 'image/jpeg' : normalized;
  }
  return null;
}

/**
 * Upload raw image bytes directly to Meta WhatsApp Cloud API (/media) and return a Meta media_id.
 * Prevents exposing private asset URLs or access tokens to external hosts.
 */
export async function uploadWhatsAppMediaBytes({
  buffer,
  mimeType = 'image/png',
  filename = 'poster.png',
  fetchFn = fetch,
} = {}) {
  if (!isWhatsAppConfigured) {
    return { ok: false, error: 'WhatsApp Cloud API not configured', httpStatus: 503 };
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { ok: false, error: 'Asset resolved to empty image bytes.', httpStatus: 400 };
  }
  const detectedMime = detectImageMimeFromBuffer(buffer, mimeType);
  if (!detectedMime) {
    return { ok: false, error: 'Asset bytes are not a valid PNG, JPEG, or WebP image.', httpStatus: 400 };
  }
  const ext = detectedMime === 'image/jpeg' ? 'jpg' : detectedMime === 'image/webp' ? 'webp' : 'png';
  const safeFilename = String(filename || `poster.${ext}`).replace(/[^a-zA-Z0-9._-]/g, '_');

  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', detectedMime);
  form.append('file', new Blob([buffer], { type: detectedMime }), safeFilename);

  const version = config.metaGraphApiVersion || 'v27.0';
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappPhoneNumberId)}/media`;

  const res = await fetchFn(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.whatsappToken}`,
    },
    body: form,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.id) {
    return {
      ok: false,
      error: data?.error?.message || `WhatsApp media upload failed (HTTP ${res.status})`,
      errorCode: data?.error?.code || null,
      httpStatus: res.status,
    };
  }

  return {
    ok: true,
    mediaId: String(data.id),
    mimeType: detectedMime,
    sizeBytes: buffer.length,
  };
}

/**
 * Send a WhatsApp image message using an uploaded Meta media_id (never exposes private asset URLs).
 */
export async function sendWhatsAppMediaById({
  toPhone,
  mediaId,
  caption = '',
  fetchFn = fetch,
} = {}) {
  if (!isWhatsAppConfigured) {
    return { sent: false, reason: 'WhatsApp Cloud API not configured', httpStatus: 503 };
  }
  const cleanTo = String(toPhone || '').replace(/[^\d]/g, '');
  if (!cleanTo || cleanTo.length < 10) {
    return { sent: false, reason: 'Invalid destination phone number', httpStatus: 400 };
  }
  if (!mediaId) {
    return { sent: false, reason: 'Valid Meta media_id is required', httpStatus: 400 };
  }

  const version = config.metaGraphApiVersion || 'v27.0';
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`;
  const imagePayload = { id: String(mediaId) };
  const cleanCaption = String(caption || '').trim().slice(0, 1024);
  if (cleanCaption) imagePayload.caption = cleanCaption;

  const res = await fetchFn(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.whatsappToken}`,
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: cleanTo,
      type: 'image',
      image: imagePayload,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      sent: false,
      reason: data?.error?.message || `HTTP ${res.status}`,
      errorCode: data?.error?.code || null,
      httpStatus: res.status,
    };
  }
  return {
    sent: true,
    toPhone: `+${cleanTo}`,
    messageId: data?.messages?.[0]?.id || null,
    mediaId: String(mediaId),
    deliveryStatus: 'sent',
  };
}

/**
 * Send an approved WhatsApp Media Template (image header via media_id or public https link + body params).
 * Required when sending outside the 24-hour customer service window.
 */
export async function sendWhatsAppMediaTemplate({
  toPhone,
  templateName,
  languageCode = 'en_US',
  mediaId = '',
  imageUrl = '',
  bodyParams = [],
  fetchFn = fetch,
} = {}) {
  if (!isWhatsAppConfigured) {
    return { sent: false, reason: 'WhatsApp Cloud API not configured', httpStatus: 503 };
  }
  const cleanTo = String(toPhone || '').replace(/[^\d]/g, '');
  if (!cleanTo || cleanTo.length < 10) {
    return { sent: false, reason: 'Invalid destination phone number', httpStatus: 400 };
  }
  const cleanTemplate = String(templateName || '').trim();
  if (!cleanTemplate) {
    return { sent: false, reason: 'Approved template_name is required', httpStatus: 400 };
  }

  const components = [];
  if (mediaId || imageUrl) {
    components.push({
      type: 'header',
      parameters: [
        {
          type: 'image',
          image: mediaId ? { id: String(mediaId) } : { link: String(imageUrl) },
        },
      ],
    });
  }
  if (Array.isArray(bodyParams) && bodyParams.length > 0) {
    components.push({
      type: 'body',
      parameters: bodyParams.map((val) => ({
        type: 'text',
        text: String(val ?? '').trim().slice(0, 1000) || '-',
      })),
    });
  }

  const version = config.metaGraphApiVersion || 'v27.0';
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`;
  const res = await fetchFn(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.whatsappToken}`,
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: cleanTo,
      type: 'template',
      template: {
        name: cleanTemplate,
        language: { code: String(languageCode || 'en_US').trim() },
        ...(components.length > 0 ? { components } : {}),
      },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      sent: false,
      reason: data?.error?.message || `HTTP ${res.status}`,
      errorCode: data?.error?.code || null,
      httpStatus: res.status,
    };
  }
  return {
    sent: true,
    toPhone: `+${cleanTo}`,
    messageId: data?.messages?.[0]?.id || null,
    mediaId: mediaId || null,
    templateName: cleanTemplate,
    deliveryStatus: 'sent',
  };
}

export async function sendWhatsAppImagePreview({ toPhone, imageUrl, caption = '', fetchFn = fetch }) {
  if (!isWhatsAppConfigured) {
    return { sent: false, reason: 'WhatsApp Cloud API not configured', httpStatus: 503 };
  }
  const cleanTo = String(toPhone || config.officeAlertWhatsAppNumber || '+17802632221').replace(/[^\d]/g, '');
  if (!cleanTo || cleanTo.length < 10) {
    return { sent: false, reason: 'Invalid destination phone number', httpStatus: 400 };
  }
  const res = await fetchFn(
    `https://graph.facebook.com/${config.metaGraphApiVersion}/${config.whatsappPhoneNumberId}/messages`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.whatsappToken}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: cleanTo,
        type: 'image',
        image: {
          link: imageUrl,
          caption: caption.slice(0, 1024),
        },
      }),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      sent: false,
      reason: data?.error?.message || `HTTP ${res.status}`,
      errorCode: data?.error?.code || null,
      httpStatus: res.status,
    };
  }
  return {
    sent: true,
    toPhone: `+${cleanTo}`,
    messageId: data?.messages?.[0]?.id || null,
    deliveryStatus: 'sent',
  };
}

export async function generateMarketingPoster({
  topic,
  occasion = '',
  headline = '',
  subheadline = '',
  ctaText = '',
  aspectRatio = '4:5',
  stylePreset = 'luxury-editorial',
  trendNotes = '',
  customPrompt = '',
  instagramCaption = '',
  sendPreviewToWhatsApp = false,
  previewToPhone = '',
}) {
  const safeRatio = SUPPORTED_ASPECT_RATIOS.has(aspectRatio) ? aspectRatio : '4:5';
  const prompt = buildArtDirectedPosterPrompt({
    topic,
    occasion,
    headline,
    subheadline,
    ctaText,
    aspectRatio: safeRatio,
    stylePreset,
    trendNotes,
    customPrompt,
  });

  // Priority 1: Meta Model API — Muse Image 2.0 / 1.0 (clean lettering, zero watermark, built-in search)
  // Priority 2: Google Gemini / Nano Banana Image
  // Priority 3: OpenAI gpt-image-1 (optional)
  const providerErrors = [];
  let gen = { ok: false };

  if (isMetaAIConfigured) {
    gen = await generateWithMetaMuseImage(prompt, safeRatio);
    if (!gen.ok) providerErrors.push(`Meta Muse: ${gen.error}`);
  }
  if (!gen.ok && isGeminiConfigured) {
    gen = await generateWithGeminiImage(prompt, safeRatio);
    if (!gen.ok) providerErrors.push(`Gemini Image: ${gen.error}`);
  }
  if (!gen.ok && process.env.OPENAI_API_KEY) {
    gen = await generateWithOpenAIImage(prompt, safeRatio);
    if (!gen.ok) providerErrors.push(`OpenAI Image: ${gen.error}`);
  }

  if (!gen.ok) {
    return {
      ok: false,
      needsBilling: Boolean(gen.quotaExceeded),
      needsValidKey: providerErrors.some((e) => e.includes('401') || e.includes('Unauthorized')),
      error: providerErrors.join(' || ').slice(0, 450),
      message:
        'Poster image generation failed across configured providers. Update META_AI_API_KEY (for Meta Muse Image 2.0/1.0) OR enable billing on Google AI Studio for GEMINI_API_KEY to unlock live watermark-free poster generation.',
      artDirectedPrompt: prompt,
      suggestedCaption: instagramCaption || null,
      aspectRatio: safeRatio,
    };
  }

  const saved = await saveGeneratedPoster({
    base64Data: gen.base64Data,
    mimeType: gen.mimeType,
    topic: topic || occasion,
    headline: headline || topic,
    aspectRatio: safeRatio,
    modelUsed: gen.modelUsed,
    caption: instagramCaption,
  });

  let whatsappPreview = null;
  if (sendPreviewToWhatsApp) {
    const previewCaptionBlock = instagramCaption
      ? `\n\nProposed Instagram Caption & Hashtags:\n${instagramCaption}`
      : '';
    whatsappPreview = await sendWhatsAppImagePreview({
      toPhone: previewToPhone || config.officeAlertWhatsAppNumber,
      imageUrl: saved.publicUrl,
      caption: `Poster Approval Needed (${saved.posterId})\n${headline || topic}${previewCaptionBlock}\n\nApprove karein toh main isse @${config.metaInstagramUsername} par publish kar doon?`,
    });
  }

  return {
    ok: true,
    posterId: saved.posterId,
    publicUrl: saved.publicUrl,
    mimeType: saved.mimeType,
    sizeKb: saved.sizeKb,
    persistedInSupabase: saved.persistedInSupabase,
    aspectRatio: safeRatio,
    modelUsed: gen.modelUsed,
    instagramAccount: `@${config.metaInstagramUsername}`,
    whatsappPreview,
    caption: instagramCaption || '',
    note: 'MANDATORY APPROVAL GATE: Always display the public HTTPS preview URL AND the full proposed Instagram caption + hashtags directly in your reply (and check whatsappPreview.sent before claiming WhatsApp delivery). NEVER call publish_instagram_post until the client explicitly approves all three.',
  };
}

export async function publishInstagramPost({
  posterId = '',
  imageUrl = '',
  caption = '',
  approvedByClient = false,
}) {
  if (approvedByClient !== true) {
    throw new Error('Explicit owner approval (approved_by_client: true) is required before publishing to Instagram.');
  }

  const igAccountId = config.metaInstagramAccountId;
  const token = config.metaSystemUserToken || config.metaPageAccessToken || config.instagramAccessToken;
  if (!igAccountId || !token) {
    throw new Error('Meta Instagram Account ID or Access Token is not configured.');
  }

  let resolvedUrl = String(imageUrl || '').trim();
  if (!resolvedUrl && posterId) {
    const poster = await getStoredPosterById(posterId);
    if (!poster) throw new Error(`Poster ${posterId} not found.`);
    const publicBase = (config.publicBaseUrl || 'https://www.gurujitravel.online').replace(/\/+$/, '');
    resolvedUrl = `${publicBase}/api/posters/${poster.posterId}.${poster.ext || 'png'}`;
    if (!caption && poster.caption) caption = poster.caption;
  }

  if (!resolvedUrl || !resolvedUrl.startsWith('https://')) {
    throw new Error('Instagram publishing requires a publicly accessible HTTPS image_url.');
  }

  // Step 1: Create IG Media Container
  const createRes = await fetch(
    `https://graph.facebook.com/${config.metaGraphApiVersion}/${igAccountId}/media`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image_url: resolvedUrl,
        caption: String(caption || '').slice(0, 2200),
        access_token: token,
      }),
    }
  );
  const createData = await createRes.json().catch(() => ({}));
  if (!createRes.ok || !createData?.id) {
    throw new Error(`Instagram container creation failed: ${createData?.error?.message || createRes.status}`);
  }

  const creationId = createData.id;

  // Step 2: Brief status check (Meta processes image containers in 2-6s)
  for (let i = 0; i < 6; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const statusRes = await fetch(
      `https://graph.facebook.com/${config.metaGraphApiVersion}/${creationId}?fields=status_code&access_token=${encodeURIComponent(token)}`
    );
    const statusData = await statusRes.json().catch(() => ({}));
    if (statusData?.status_code === 'FINISHED') break;
    if (statusData?.status_code === 'ERROR') {
      throw new Error('Instagram media processing failed (status_code=ERROR).');
    }
  }

  // Step 3: Publish Container
  const pubRes = await fetch(
    `https://graph.facebook.com/${config.metaGraphApiVersion}/${igAccountId}/media_publish`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        creation_id: creationId,
        access_token: token,
      }),
    }
  );
  const pubData = await pubRes.json().catch(() => ({}));
  if (!pubRes.ok || !pubData?.id) {
    throw new Error(`Instagram publish failed: ${pubData?.error?.message || pubRes.status}`);
  }

  // Optional permalink lookup
  let permalink = `https://www.instagram.com/${config.metaInstagramUsername}/`;
  try {
    const permRes = await fetch(
      `https://graph.facebook.com/${config.metaGraphApiVersion}/${pubData.id}?fields=permalink&access_token=${encodeURIComponent(token)}`
    );
    const permData = await permRes.json().catch(() => ({}));
    if (permData?.permalink) permalink = permData.permalink;
  } catch {
    // non-blocking
  }

  return {
    ok: true,
    published: true,
    instagramMediaId: pubData.id,
    account: `@${config.metaInstagramUsername}`,
    permalink,
    imageUrl: resolvedUrl,
  };
}
