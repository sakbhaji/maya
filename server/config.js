import dotenv from 'dotenv';

dotenv.config();

export const config = {
  port: Number(process.env.PORT) || 3000,
  supabaseUrl: (process.env.SUPABASE_URL || '').trim(),
  supabaseKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '').trim(),
  metaAiApiKey: (process.env.META_AI_API_KEY || '').trim(),
  metaAiBaseUrl: (process.env.META_AI_BASE_URL || 'https://api.meta.ai/v1').replace(/\/+$/, ''),
  metaAiModel: (process.env.META_AI_MODEL || 'muse-spark-1.3').trim(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
  deepgramApiKey: (process.env.DEEPGRAM_API_KEY || '').trim(),
  elevenLabsApiKey: (process.env.ELEVENLABS_API_KEY || '').trim(),
  elevenLabsVoiceId: (process.env.ELEVENLABS_VOICE_ID || '1qEiC6qsybMkmnNdVMbK').trim(),
  elevenLabsModel: (process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2').trim(),
  composioApiKey: (process.env.COMPOSIO_API_KEY || '').trim(),
  plivoAuthId: (process.env.PLIVO_AUTH_ID || '').trim(),
  plivoAuthToken: (process.env.PLIVO_AUTH_TOKEN || '').trim(),
  plivoPhoneNumber: (process.env.PLIVO_PHONE_NUMBER || '').trim(),
  publicBaseUrl: (
    process.env.PUBLIC_BASE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : 'http://localhost:3000')
  ).replace(/\/+$/, ''),
  whatsappToken: (process.env.WHATSAPP_TOKEN || '').trim(),
  whatsappPhoneNumberId: (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
  whatsappVerifyToken: (process.env.WHATSAPP_VERIFY_TOKEN || 'maya_guruji_verify_2026').trim(),
  metaVerifyToken: (process.env.META_VERIFY_TOKEN || 'GurujiTravel_AvadhBajaj_7296').trim(),
  metaAppSecret: (process.env.META_APP_SECRET || '').trim(),
  agencyName: process.env.AGENCY_NAME || 'Guruji Travel',
  agencyCurrency: process.env.AGENCY_CURRENCY || 'CAD',
  agencyCountry: process.env.AGENCY_COUNTRY || 'Canada',
};

export const isSupabaseConfigured = Boolean(
  config.supabaseUrl &&
    config.supabaseKey &&
    !config.supabaseUrl.includes('your-project-id') &&
    !config.supabaseKey.includes('your-supabase')
);

export const isMetaAIConfigured = Boolean(
  config.metaAiApiKey && !config.metaAiApiKey.includes('your-meta-ai')
);

export const isGeminiConfigured = Boolean(
  config.geminiApiKey && !config.geminiApiKey.includes('your-gemini')
);

export const isDeepgramConfigured = Boolean(
  config.deepgramApiKey && !config.deepgramApiKey.includes('your-deepgram')
);

export const isElevenLabsConfigured = Boolean(
  config.elevenLabsApiKey && !config.elevenLabsApiKey.includes('your-elevenlabs')
);

export const isComposioConfigured = Boolean(
  config.composioApiKey && !config.composioApiKey.includes('your-composio')
);

export const isPlivoConfigured = Boolean(
  config.plivoAuthId &&
    config.plivoAuthToken &&
    !config.plivoAuthId.includes('your-plivo')
);

export const isWhatsAppConfigured = Boolean(
  config.whatsappToken &&
    config.whatsappPhoneNumberId &&
    !config.whatsappToken.includes('your-whatsapp')
);
