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
  geminiAgentModel: (process.env.GEMINI_AGENT_MODEL || 'gemini-2.5-flash').trim(),
  geminiAgentFallbackModels: (
    process.env.GEMINI_AGENT_FALLBACK_MODELS ||
    'gemini-3.8-flash,gemini-3.5-flash-lite,gemini-helium,gemini-4-hydrogen'
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
  deepgramApiKey: (process.env.DEEPGRAM_API_KEY || '').trim(),
  elevenLabsApiKey: (process.env.ELEVENLABS_API_KEY || '').trim(),
  elevenLabsVoiceId: (process.env.ELEVENLABS_VOICE_ID || '1qEiC6qsybMkmnNdVMbK').trim(),
  elevenLabsModel: (process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2').trim(),
  composioApiKey: (process.env.COMPOSIO_API_KEY || '').trim(),
  plivoAuthId: (process.env.PLIVO_AUTH_ID || '').trim(),
  plivoAuthToken: (process.env.PLIVO_AUTH_TOKEN || '').trim(),
  plivoPhoneNumber: (process.env.PLIVO_PHONE_NUMBER || '').trim(),
  publicBaseUrl: (() => {
    const raw = (process.env.PUBLIC_BASE_URL || '').trim();
    const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(raw);
    if (raw && !(process.env.VERCEL && isLocalhost)) {
      return raw.replace(/\/+$/, '');
    }
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
      return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`.replace(/\/+$/, '');
    }
    if (process.env.VERCEL_URL) {
      return `https://${process.env.VERCEL_URL}`.replace(/\/+$/, '');
    }
    if (process.env.VERCEL) {
      return 'https://www.gurujitravel.online';
    }
    return 'http://localhost:3000';
  })(),
  whatsappToken: (process.env.WHATSAPP_TOKEN || '').trim(),
  whatsappPhoneNumberId: (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
  whatsappWabaId: (process.env.WHATSAPP_WABA_ID || '2149795855659256').trim(),
  whatsappVerifyToken: (process.env.WHATSAPP_VERIFY_TOKEN || 'maya_guruji_verify_2026').trim(),
  ownerWhatsAppNumber: (process.env.OWNER_WHATSAPP_NUMBER || '+14168274163').trim(),
  officeAlertWhatsAppNumber: (
    process.env.OFFICE_ALERT_WHATSAPP_NUMBER ||
    process.env.OWNER_ALERT_WHATSAPP_NUMBER ||
    '+15873062221'
  ).trim(),
  ownerWhatsAppNumbers: Array.from(
    new Set(
      [
        process.env.OWNER_WHATSAPP_NUMBER || '+14168274163',
        process.env.OFFICE_ALERT_WHATSAPP_NUMBER || '+15873062221',
        '+17802632221',
        '+15873062221',
        '+918878933778',
        ...String(process.env.OWNER_WHATSAPP_NUMBERS || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ]
        .map((s) => String(s || '').trim())
        .filter(Boolean)
    )
  ),
  ownerAlertTemplateName: (process.env.OWNER_ALERT_TEMPLATE_NAME || 'new_travel_enquiry_alert').trim(),
  ownerAlertTemplateLanguage: (process.env.OWNER_ALERT_TEMPLATE_LANGUAGE || 'en').trim(),
  clientThankYouTemplateName: (process.env.CLIENT_THANK_YOU_TEMPLATE_NAME || 'enquiry_thank_you').trim(),
  metaVerifyToken: (process.env.META_VERIFY_TOKEN || 'GurujiTravel_AvadhBajaj_7296').trim(),
  metaAppSecret: (process.env.META_APP_SECRET || '').trim(),
  metaPageAccessToken: (process.env.META_PAGE_ACCESS_TOKEN || '').trim(),
  metaSystemUserToken: (process.env.META_SYSTEM_USER_TOKEN || '').trim(),
  instagramAccessToken: (process.env.INSTAGRAM_ACCESS_TOKEN || '').trim(),
  metaGraphApiVersion: (process.env.META_GRAPH_API_VERSION || 'v27.0').trim(),
  metaAppId: (process.env.META_APP_ID || '1205982875325059').trim(),
  metaBusinessPortfolioId: (process.env.META_BUSINESS_PORTFOLIO_ID || '272367115400192').trim(),
  metaFacebookPageId: (process.env.META_FACEBOOK_PAGE_ID || '129675603558422').trim(),
  metaInstagramAccountId: (process.env.META_INSTAGRAM_ACCOUNT_ID || '17841461350577803').trim(),
  metaInstagramUsername: (process.env.META_INSTAGRAM_USERNAME || 'gurujiinternationaltravel').trim(),
  metaAdAccountId: (process.env.META_AD_ACCOUNT_ID || 'act_9568449809871484').trim(),
  metaSystemUserId: (process.env.META_SYSTEM_USER_ID || '122107894005574383').trim(),
  metaInstagramConfigId: (process.env.META_INSTAGRAM_CONFIG_ID || '1195968639583292').trim(),
  customerWhatsAppNumber: (process.env.CUSTOMER_WHATSAPP_NUMBER || '+14168274163').trim(),
  customerWhatsAppDisplay: (process.env.CUSTOMER_WHATSAPP_DISPLAY || '+1 (416) 827-4163').trim(),
  agencyName: process.env.AGENCY_NAME || 'Guruji Travel',
  agencyCurrency: process.env.AGENCY_CURRENCY || 'CAD',
  agencyCountry: process.env.AGENCY_COUNTRY || 'Canada',
  triggerSecretKey: (process.env.TRIGGER_SECRET_KEY || '').trim(),
  triggerProjectRef: (process.env.TRIGGER_PROJECT_REF || 'proj_znaedkisasrilkjdoktw').trim(),
  triggerWorkflowsEnabled: String(process.env.TRIGGER_WORKFLOWS_ENABLED || '').toLowerCase() === 'true',
  googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
  googleClientSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
  googleRedirectUri: (process.env.GOOGLE_REDIRECT_URI || '').trim(),
  googleTokenEncryptionKey: (process.env.GOOGLE_TOKEN_ENCRYPTION_KEY || '').trim(),
  googleAdsDeveloperToken: (process.env.GOOGLE_ADS_DEVELOPER_TOKEN || '').trim(),
  googleAdsCustomerId: (process.env.GOOGLE_ADS_CUSTOMER_ID || '').replace(/-/g, '').trim(),
  ga4PropertyId: (process.env.GA4_PROPERTY_ID || '').trim(),
  manychatApiKey: (process.env.MANYCHAT_API_KEY || '').trim(),
  serpapiApiKey: (process.env.SERPAPI_API_KEY || '').trim(),
  flightCacheSeconds: Math.max(60, Number(process.env.FLIGHT_CACHE_SECONDS) || 900),
  autoPauseAds: String(process.env.AUTO_PAUSE_ADS || '').toLowerCase() === 'true',
  adDailyAccountLimit: Number(process.env.AD_DAILY_ACCOUNT_LIMIT) || 100,
  adMinSpend: Number(process.env.AD_MIN_SPEND) || 100,
  adMinClicks: Number(process.env.AD_MIN_CLICKS) || 100,
  adMinAgeHours: Number(process.env.AD_MIN_AGE_HOURS) || 72,
  adMaxCostPerBooking: Number(process.env.AD_MAX_COST_PER_BOOKING) || 80,
  adCooldownHours: Number(process.env.AD_COOLDOWN_HOURS) || 24,
  githubToken: (process.env.GITHUB_TOKEN || '').trim(),
  githubRepo: (process.env.GITHUB_REPO || 'sakbhaji/maya').trim(),
  githubBaseBranch: (process.env.GITHUB_BASE_BRANCH || 'main').trim(),
  vercelToken: (process.env.VERCEL_TOKEN || '').trim(),
  vercelProjectId: (process.env.VERCEL_PROJECT_ID || '').trim(),
  vercelTeamId: (process.env.VERCEL_TEAM_ID || '').trim(),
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

export const isTriggerConfigured = Boolean(
  config.triggerSecretKey && !config.triggerSecretKey.includes('your-trigger')
);

export const isGoogleOAuthConfigured = Boolean(
  config.googleClientId && config.googleClientSecret
);

export const isManyChatConfigured = Boolean(
  config.manychatApiKey && !config.manychatApiKey.includes('your-manychat')
);

export const isSerpApiConfigured = Boolean(
  config.serpapiApiKey && !config.serpapiApiKey.includes('your-serpapi')
);

export const isGitHubConfigured = Boolean(
  config.githubToken && !config.githubToken.includes('your-github')
);

export const isVercelConfigured = Boolean(
  config.vercelToken && config.vercelProjectId && !config.vercelToken.includes('your-vercel')
);
