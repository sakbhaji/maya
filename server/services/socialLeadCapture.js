import { config, isWhatsAppConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { listMemories } from './mayaMemory.js';

const GRAPH_TIMEOUT_MS = 9000;

// Own agency numbers that must NEVER be captured as customer phone numbers
const AGENCY_OWN_DIGITS = new Set(
  [
    '4168274163',
    '7802632221',
    '5873062221',
    '8878933778',
    String(config.customerWhatsAppNumber || '').replace(/\D/g, '').slice(-10),
  ].filter((d) => d.length === 10)
);

// Canadian & major North American area codes for 10-digit normalization (+1 vs +91)
const NANP_AREA_CODES = new Set([
  // Ontario
  '416', '647', '437', '905', '289', '365', '519', '226', '548', '613', '343', '705', '249', '807', '683',
  // British Columbia
  '604', '778', '236', '672', '250',
  // Alberta
  '403', '587', '825', '780', '368',
  // Manitoba & Saskatchewan
  '204', '431', '306', '639',
  // Quebec
  '514', '438', '450', '579', '418', '581', '819', '873', '354', '367',
  // Atlantic & Territories
  '902', '782', '506', '709', '867',
  // Common US gateways
  '212', '312', '408', '415', '650', '201', '732', '609', '215', '313', '248', '469', '214', '713', '281', '206', '425',
]);

const MONTHS_RE =
  /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b/i;

const KNOWN_CITIES = [
  'Toronto', 'YYZ', 'Calgary', 'YYC', 'Vancouver', 'YVR', 'Edmonton', 'YEG',
  'Montreal', 'YUL', 'Winnipeg', 'Ottawa', 'Brampton', 'Surrey', 'Mississauga',
  'Delhi', 'DEL', 'New Delhi', 'Mumbai', 'BOM', 'Amritsar', 'ATQ', 'Chandigarh',
  'Ahmedabad', 'AMD', 'Hyderabad', 'Bangalore', 'Bengaluru', 'Chennai', 'Kolkata',
  'Jalandhar', 'Ludhiana', 'Dalhousie', 'Goa', 'Jaipur', 'Kochi', 'India', 'Canada',
  'Dubai', 'Istanbul', 'Baghdad', 'Cairo', 'London', 'Doha', 'Abu Dhabi',
];

function isSelfActorLocal(actorId, username = '') {
  const idStr = String(actorId || '').trim();
  const userLower = String(username || '').trim().toLowerCase();
  const ownIds = new Set(
    [config.metaFacebookPageId, config.metaInstagramAccountId, config.metaSystemUserId]
      .map((x) => String(x || '').trim())
      .filter(Boolean)
  );
  if (idStr && ownIds.has(idStr)) return true;
  if (userLower && config.metaInstagramUsername && userLower === config.metaInstagramUsername.toLowerCase()) {
    return true;
  }
  if (userLower.includes('guruji international travel') || userLower === 'guruji travel') {
    return true;
  }
  return false;
}

/**
 * Extract and normalize the first valid customer phone/WhatsApp number from text.
 * Supports Indian (+91) and Canadian/US (+1) formats, ignoring agency numbers.
 */
export function extractPhoneNumber(text) {
  const raw = String(text || '');
  if (!raw) return null;

  const matches = raw.match(/(?:\+?\d[\d\s\-().]{8,16}\d)/g);
  if (!matches) return null;

  const lower = raw.toLowerCase();

  for (const m of matches) {
    let digits = m.replace(/\D/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);

    if (digits.length < 10 || digits.length > 13) continue;
    const local10 = digits.slice(-10);

    // Ignore agency's own phone numbers or repeating junk like 0000000000
    if (AGENCY_OWN_DIGITS.has(local10)) continue;
    if (/^(\d)\1{9}$/.test(local10)) continue;

    let formatted = '';
    let fullDigits = '';
    let country = 'CA';

    if (digits.length === 11 && digits.startsWith('1')) {
      fullDigits = digits;
      formatted = `+${digits}`;
      country = 'CA';
    } else if (digits.length === 12 && digits.startsWith('91')) {
      fullDigits = digits;
      formatted = `+${digits}`;
      country = 'IN';
    } else if (digits.length === 10) {
      const area = digits.slice(0, 3);
      const explicitIndia = /\b(india|\+91|ind)\b/i.test(lower);
      if (NANP_AREA_CODES.has(area) && !explicitIndia) {
        fullDigits = `1${digits}`;
        formatted = `+1${digits}`;
        country = 'CA';
      } else if (/^[6-9]\d{9}$/.test(digits)) {
        fullDigits = `91${digits}`;
        formatted = `+91${digits}`;
        country = 'IN';
      } else {
        fullDigits = `1${digits}`;
        formatted = `+1${digits}`;
        country = 'CA';
      }
    } else {
      fullDigits = digits;
      formatted = `+${digits}`;
      country = digits.startsWith('91') ? 'IN' : 'INTL';
    }

    return { formatted, digits: fullDigits, local10, country };
  }

  return null;
}

/**
 * Deterministically extract travel intent, route/destination, and month (0 AI tokens).
 */
export function extractTravelDetails(text) {
  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();

  let serviceInterest = 'Flight';
  if (/\b(visa|visitor\s*visa|super\s*visa|pr|permit|immigration)\b/i.test(lower)) {
    serviceInterest = 'Visa';
  } else if (/\b(package|tour|holiday|vacation|honeymoon|itinerary|cruise)\b/i.test(lower)) {
    serviceInterest = 'Holiday Package';
  } else if (/\b(hotel|resort|stay|accommodation)\b/i.test(lower)) {
    serviceInterest = 'Hotel';
  }

  // Try explicit "CityA to CityB" pattern first
  let route = '';
  const routeMatch = raw.match(
    /\b([A-Za-z]{3,16}(?:\s+[A-Za-z]{3,12})?)\s+(?:to|->|–|-)\s+([A-Za-z]{3,16}(?:\s+[A-Za-z]{3,12})?)\b/i
  );
  if (routeMatch) {
    const left = routeMatch[1].trim();
    const right = routeMatch[2].trim();
    const hasKnownCity = KNOWN_CITIES.some(
      (c) => left.toLowerCase().includes(c.toLowerCase()) || right.toLowerCase().includes(c.toLowerCase())
    );
    if (hasKnownCity) {
      route = `${left} to ${right}`.slice(0, 80);
    }
  }

  if (!route) {
    const foundCities = [];
    for (const city of KNOWN_CITIES) {
      const re = new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (re.test(raw)) {
        if (!foundCities.some((c) => c.toLowerCase() === city.toLowerCase())) {
          foundCities.push(city);
        }
      }
      if (foundCities.length >= 2) break;
    }
    if (foundCities.length >= 2) {
      route = `${foundCities[0]} to ${foundCities[1]}`;
    } else if (foundCities.length === 1) {
      route = foundCities[0];
    }
  }

  const monthMatch = raw.match(MONTHS_RE);
  const travelMonth = monthMatch ? monthMatch[1].slice(0, 1).toUpperCase() + monthMatch[1].slice(1).toLowerCase() : '';

  return {
    serviceInterest,
    route,
    travelMonth,
  };
}

const CITY_TO_IATA = {
  toronto: 'YYZ', yyz: 'YYZ', vancouver: 'YVR', yvr: 'YVR',
  edmonton: 'YEG', yeg: 'YEG', calgary: 'YYC', yyc: 'YYC',
  'prince george': 'YXS', yxs: 'YXS', montreal: 'YUL', yul: 'YUL',
  winnipeg: 'YWG', ottawa: 'YOW', brampton: 'YYZ', surrey: 'YVR', mississauga: 'YYZ',
  delhi: 'DEL', 'new delhi': 'DEL', del: 'DEL', amritsar: 'ATQ', punjab: 'ATQ', atq: 'ATQ',
  mumbai: 'BOM', bom: 'BOM', chandigarh: 'IXC', ixc: 'IXC', ahmedabad: 'AMD', amd: 'AMD',
  hyderabad: 'HYD', bangalore: 'BLR', bengaluru: 'BLR', chennai: 'MAA', kolkata: 'CCU',
  jaipur: 'JAI', kochi: 'COK', goa: 'GOI', dubai: 'DXB', doha: 'DOH', 'abu dhabi': 'AUH',
  istanbul: 'IST', london: 'LHR', cairo: 'CAI',
};

export function formatRouteWithIata(routeText = '') {
  const raw = String(routeText || '').trim();
  if (!raw) return 'Route pending';
  const parts = raw
    .split(/\s*(?:->|→|–|-|\bto\b)\s*/i)
    .map((p) => p.replace(/\b(from|price|flight|flights|round\s*trip|one\s*way)\b/gi, '').trim())
    .filter(Boolean);
  const mapCode = (p) => {
    const clean = p.toLowerCase().trim();
    if (CITY_TO_IATA[clean]) return CITY_TO_IATA[clean];
    for (const [city, code] of Object.entries(CITY_TO_IATA)) {
      const re = new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (re.test(clean)) return code;
    }
    return p.toUpperCase().slice(0, 12);
  };
  if (parts.length >= 2) return `${mapCode(parts[0])} → ${mapCode(parts[1])}`;
  const lower = raw.toLowerCase();
  if (CITY_TO_IATA[lower]) return CITY_TO_IATA[lower];
  for (const [city, code] of Object.entries(CITY_TO_IATA)) {
    const re = new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (re.test(lower)) return code;
  }
  return raw;
}

export function buildWhatsAppHelloMessage({ clientName = '', route = '', serviceInterest = 'Flight' } = {}) {
  const firstName = String(clientName || '').trim().split(/\s+/)[0] || 'there';
  const topicPart = route
    ? ` regarding ${formatRouteWithIata(route)}`
    : serviceInterest && serviceInterest !== 'Flight'
    ? ` regarding ${serviceInterest}`
    : ' regarding your travel enquiry';
  return `Hello ${firstName}! 😊 Thank you for contacting Guruji International Travels${topicPart}. Please share your travel dates and passenger count, and our team will share the best available fares with you right away! ✈️`;
}

export function buildWhatsAppClickLink(phoneDigits, message) {
  const digits = String(phoneDigits || '').replace(/\D/g, '');
  if (!digits) return '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(String(message || ''))}`;
}

async function fetchWithTimeout(fetchFn, url, options, timeoutMs = GRAPH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function getGraphJson(endpointPath, accessToken, fetchFn = fetch) {
  const version = config.metaGraphApiVersion || 'v27.0';
  const url = `https://graph.facebook.com/${version}/${endpointPath.replace(/^\/+/, '')}`;
  const res = await fetchWithTimeout(
    fetchFn,
    url,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    },
    GRAPH_TIMEOUT_MS
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Graph API HTTP ${res.status}`);
  }
  return data;
}

/**
 * Send a warm Hello/Hi message on WhatsApp via Meta Cloud API when connected,
 * or return a 1-click wa.me greeting link when WhatsApp Cloud API is not yet linked.
 */
export async function sendWhatsAppHello({
  clientName = '',
  phone = '',
  route = '',
  serviceInterest = 'Flight',
  fetchFn = fetch,
} = {}) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits || digits.length < 10) {
    return { sent: false, status: 'no_phone', waUrl: '', message: '' };
  }

  const message = buildWhatsAppHelloMessage({ clientName, route, serviceInterest });
  const waUrl = buildWhatsAppClickLink(digits, message);

  // Deduplicate: check if we already sent an outbound WhatsApp message to this number
  if (supabase) {
    try {
      const local10 = digits.slice(-10);
      const { data: existingMsgs } = await supabase
        .from('whatsapp_messages')
        .select('id')
        .eq('direction', 'Outbound')
        .ilike('phone_number', `%${local10}%`)
        .limit(1);
      if (existingMsgs && existingMsgs.length > 0) {
        return {
          sent: false,
          status: 'already_greeted',
          waUrl,
          message,
        };
      }
    } catch {
      // ignore if whatsapp_messages schema differs
    }
  }

  if (!isWhatsAppConfigured) {
    return {
      sent: false,
      status: 'ready_link',
      reason: 'WhatsApp Cloud API pending Coexistence setup — 1-click greeting link ready',
      waUrl,
      message,
    };
  }

  try {
    const version = config.metaGraphApiVersion || 'v27.0';
    const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`;
    const res = await fetchWithTimeout(
      fetchFn,
      url,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.whatsappToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: digits,
          type: 'template',
          template: {
            name: config.clientThankYouTemplateName || 'enquiry_thank_you',
            language: { code: 'en_US' },
            components: [
              {
                type: 'body',
                parameters: [
                  { type: 'text', text: String(clientName || 'there').trim().split(/\s+/)[0] || 'there' },
                  { type: 'text', text: route ? formatRouteWithIata(route) : serviceInterest || 'your travel enquiry' },
                ],
              },
            ],
          },
        }),
      },
      GRAPH_TIMEOUT_MS
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        sent: false,
        status: 'api_error',
        reason: data?.error?.message || `WhatsApp HTTP ${res.status}`,
        waUrl,
        message,
      };
    }

    const messageId = data?.messages?.[0]?.id || null;

    if (supabase) {
      try {
        await supabase.from('whatsapp_messages').insert({
          wa_message_id: messageId,
          phone_number: `+${digits}`,
          client_name: clientName || null,
          direction: 'Outbound',
          message_text: message,
          replied_by_maya: true,
          delivery_status: 'Sent',
        });
      } catch {
        // non-blocking
      }
    }

    return { sent: true, status: 'sent', messageId, waUrl, message };
  } catch (err) {
    return {
      sent: false,
      status: 'api_error',
      reason: err.message,
      waUrl,
      message,
    };
  }
}

/**
 * Upsert a Facebook/Instagram customer enquiry into Supabase `leads`,
 * schedule a deduplicated follow-up in `follow_ups`,
 * and send/prepare a WhatsApp Hello greeting if a phone number was provided.
 */
/**
 * Resolve the live destination WhatsApp number for new lead alerts:
 * 1) Latest `owner_alert_whatsapp:` config saved in Supabase `maya_memory` (`scope: 'system_config'`)
 * 2) `config.officeAlertWhatsAppNumber` (defaults to Pankaj Ji's Official Office WhatsApp +1 780-263-2221)
 * 3) Fallback `config.ownerWhatsAppNumber`
 */
export async function getActiveOwnerAlertNumber() {
  try {
    const rows = await listMemories({ scope: 'system_config', limit: 10 });
    for (const r of rows || []) {
      const m = String(r?.text || '').match(/owner_alert_whatsapp\s*[:=]\s*(\+?\d[\d\s\-()]{8,18}\d)/i);
      if (m && m[1]) {
        const digits = m[1].replace(/\D/g, '');
        if (digits.length >= 10) return `+${digits}`;
      }
    }
  } catch {
    // fall back to static config
  }
  return config.officeAlertWhatsAppNumber || config.ownerWhatsAppNumber || '+15873062221';
}

/**
 * Send a free-form WhatsApp text message (works inside 24h active session window).
 */
export async function sendWhatsAppDirectText({
  toPhone = '',
  message = '',
  clientName = '',
  leadId = null,
  fetchFn = fetch,
} = {}) {
  const resolvedTarget = String(toPhone || '').trim() || (await getActiveOwnerAlertNumber());
  const digits = resolvedTarget.replace(/\D/g, '');
  const cleanMsg = String(message || '').trim().slice(0, 4000);
  if (!isWhatsAppConfigured || !digits || digits.length < 10 || !cleanMsg) {
    return { sent: false, status: 'invalid_or_not_configured', toPhone: resolvedTarget || null };
  }

  try {
    const version = config.metaGraphApiVersion || 'v27.0';
    const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`;
    const res = await fetchWithTimeout(
      fetchFn,
      url,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.whatsappToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: digits,
          type: 'text',
          text: { body: cleanMsg },
        }),
      },
      GRAPH_TIMEOUT_MS
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        sent: false,
        status: 'api_error',
        toPhone: `+${digits}`,
        reason: data?.error?.message || `WhatsApp text HTTP ${res.status}`,
      };
    }

    const messageId = data?.messages?.[0]?.id || null;
    if (supabase) {
      try {
        await supabase.from('whatsapp_messages').insert({
          wa_message_id: messageId,
          phone_number: `+${digits}`,
          client_name: clientName || null,
          lead_id: leadId,
          direction: 'Outbound',
          message_text: cleanMsg,
          replied_by_maya: true,
          delivery_status: 'Sent',
        });
      } catch {
        // non-blocking
      }
    }

    return { sent: true, status: 'sent', messageId, toPhone: `+${digits}` };
  } catch (err) {
    return { sent: false, status: 'api_error', toPhone: `+${digits}`, reason: err.message };
  }
}

/**
 * Sanitize any value for Meta WhatsApp Cloud API template body parameters.
 * Meta rejects newlines, tabs, or 4+ consecutive spaces inside template params.
 */
function sanitizeTemplateParam(value, maxLen = 120) {
  const cleaned = String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned) return '-';
  return cleaned.slice(0, maxLen);
}

/**
 * Render the exact body text displayed by Meta for the approved `new_travel_enquiry_alert` (`en`) template
 * so the CRM Inbox matches what Pankaj Ji receives on WhatsApp.
 */
function renderOwnerAlertTemplateBody({
  templateName = 'new_travel_enquiry_alert',
  language = 'en',
  client = '-',
  channel = '-',
  route = '-',
  dates = '-',
  travellers = '-',
  contact = '-',
  notes = '-',
} = {}) {
  if (templateName === 'new_travel_enquiry_alert' && language === 'en') {
    return [
      'New Travel Enquiry Received',
      '',
      `Client: ${client}`,
      `Channel: ${channel}`,
      `Route: ${route}`,
      `Dates: ${dates}`,
      `Travellers: ${travellers}`,
      `Contact: ${contact}`,
      `Notes: ${notes}`,
      '',
      'Please review and share the best available quote so the team can follow up.',
    ].join('\n');
  }
  return [
    `[Template: ${templateName} (${language})]`,
    `Client: ${client}`,
    `Channel: ${channel}`,
    `Route: ${route}`,
    `Dates: ${dates}`,
    `Travellers: ${travellers}`,
    `Contact: ${contact}`,
    `Notes: ${notes}`,
  ].join('\n');
}

/**
 * Send an automated WhatsApp template alert to Office/Owner WhatsApp
 * (defaults to Pankaj Ji's Office WhatsApp +1 587-306-2221, or dynamic override in Supabase).
 * Strictly uses `new_travel_enquiry_alert` with language `en` (English, ID 2618006078676782).
 */
export async function sendOwnerLeadAlert({
  leadId = null,
  clientName = '',
  channel = '',
  route = '',
  travelMonth = '',
  travellers = 'TBD',
  phone = '',
  notes = '',
  toPhone = '',
  templateName: templateNameOverride = '',
  language: languageOverride = '',
  useIataRoute = true,
  forceSend = false,
  fetchFn = fetch,
} = {}) {
  const resolvedTarget = String(toPhone || '').trim() || (await getActiveOwnerAlertNumber());
  const ownerDigits = resolvedTarget.replace(/\D/g, '');
  const templateName = String(
    templateNameOverride || config.ownerAlertTemplateName || 'new_travel_enquiry_alert'
  ).trim();
  // Always pin `new_travel_enquiry_alert` to `en` (English, Meta ID 2618006078676782)
  // unless the caller explicitly overrides language, so stale `en_US` env vars never send the wrong variant.
  const resolvedLang =
    String(languageOverride || '').trim() ||
    (templateName === 'new_travel_enquiry_alert'
      ? 'en'
      : config.ownerAlertTemplateLanguage || 'en');

  if (!isWhatsAppConfigured || !ownerDigits || ownerDigits.length < 10) {
    console.warn('[Owner Alert Skipped]', {
      configured: isWhatsAppConfigured,
      toPhone: resolvedTarget || null,
      clientName,
      templateName,
      language: resolvedLang,
    });
    return {
      sent: false,
      status: 'skipped_not_configured',
      toPhone: resolvedTarget || null,
      template: templateName,
      language: resolvedLang,
    };
  }

  const routeParam = useIataRoute
    ? sanitizeTemplateParam(formatRouteWithIata(route), 120)
    : sanitizeTemplateParam(route || 'Travel Enquiry', 120);
  const clientParam = sanitizeTemplateParam(clientName || 'New Client', 80);
  const channelParam = sanitizeTemplateParam(channel || 'WhatsApp', 40);
  const datesParam = sanitizeTemplateParam(travelMonth || 'Flexible / TBD', 60);
  const travellersParam = sanitizeTemplateParam(travellers || 'TBD', 40);
  const contactParam = sanitizeTemplateParam(phone || 'No phone shared yet (DM reply)', 60);
  const notesParam = sanitizeTemplateParam(notes || 'Please check best available fares', 180);

  const params = [
    clientParam,
    channelParam,
    routeParam,
    datesParam,
    travellersParam,
    contactParam,
    notesParam,
  ];

  // Avoid duplicate automatic owner alerts for the same customer within 24h
  // while keeping alert logs isolated from customer threads (`lead_id: null`).
  if (!forceSend && supabase) {
    try {
      const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const customerTail10 = String(phone || '').replace(/\D/g, '').slice(-10);
      let query = supabase
        .from('whatsapp_messages')
        .select('id, message_text')
        .eq('direction', 'Outbound')
        .neq('delivery_status', 'Failed')
        .ilike('phone_number', `%${ownerDigits.slice(-10)}%`)
        .or('message_text.ilike.%[Owner Alert%,message_text.ilike.%New Travel Enquiry Received%')
        .gte('created_at', sinceIso);
      if (customerTail10.length === 10) {
        query = query.ilike('message_text', `%${customerTail10}%`);
      } else if (clientParam && clientParam !== '-') {
        query = query.ilike('message_text', `%${clientParam}%`);
      } else if (leadId) {
        query = query.eq('lead_id', leadId);
      }
      const { data: prev } = await query.limit(1);
      if (prev && prev.length > 0) {
        return {
          sent: false,
          status: 'already_alerted',
          toPhone: `+${ownerDigits}`,
          template: templateName,
          language: resolvedLang,
        };
      }
    } catch {
      // non-blocking
    }
  }

  const logFailedAlert = async (reason, errorCode = null) => {
    console.error('[Owner Alert Failed]', {
      toPhone: `+${ownerDigits}`,
      template: templateName,
      language: resolvedLang,
      clientName: clientParam,
      channel: channelParam,
      errorCode,
      reason,
    });
    if (supabase) {
      try {
        await supabase.from('whatsapp_messages').insert({
          wa_message_id: null,
          phone_number: `+${ownerDigits}`,
          client_name: 'Pankaj Ji (Office Alert)',
          lead_id: null,
          direction: 'Outbound',
          message_text: `[Owner Alert FAILED | ${templateName} (${resolvedLang})] ${clientParam} | ${channelParam} | ${routeParam} | Error: ${sanitizeTemplateParam(reason, 240)}`,
          replied_by_maya: true,
          delivery_status: 'Failed',
        });
      } catch {
        // non-blocking
      }
    }
  };

  try {
    const version = config.metaGraphApiVersion || 'v27.0';
    const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`;

    const res = await fetchWithTimeout(
      fetchFn,
      url,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.whatsappToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: ownerDigits,
          type: 'template',
          template: {
            name: templateName,
            language: { code: resolvedLang },
            components: [
              {
                type: 'body',
                parameters: params.map((text) => ({ type: 'text', text })),
              },
            ],
          },
        }),
      },
      GRAPH_TIMEOUT_MS
    );
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const reason = data?.error?.message || `Owner alert HTTP ${res.status}`;
      const errorCode = data?.error?.code || null;
      await logFailedAlert(reason, errorCode);
      return {
        sent: false,
        status: 'api_error',
        toPhone: `+${ownerDigits}`,
        template: templateName,
        language: resolvedLang,
        errorCode,
        reason,
      };
    }

    const messageId = data?.messages?.[0]?.id || null;
    const messageStatus = data?.messages?.[0]?.message_status || 'accepted';
    const renderedTemplateBody = renderOwnerAlertTemplateBody({
      templateName,
      language: resolvedLang,
      client: clientParam,
      channel: channelParam,
      route: routeParam,
      dates: datesParam,
      travellers: travellersParam,
      contact: contactParam,
      notes: notesParam,
    });
    if (supabase) {
      try {
        await supabase.from('whatsapp_messages').insert({
          wa_message_id: messageId,
          phone_number: `+${ownerDigits}`,
          client_name: 'Pankaj Ji (Office Alerts)',
          lead_id: null,
          direction: 'Outbound',
          message_text: renderedTemplateBody,
          replied_by_maya: true,
          delivery_status: 'Sent',
        });
      } catch {
        // non-blocking
      }
    }

    return {
      sent: true,
      status: messageStatus,
      messageId,
      toPhone: `+${ownerDigits}`,
      template: templateName,
      language: resolvedLang,
      iataRoute: routeParam,
    };
  } catch (err) {
    await logFailedAlert(err.message);
    return {
      sent: false,
      status: 'api_error',
      toPhone: `+${ownerDigits}`,
      template: templateName,
      language: resolvedLang,
      reason: err.message,
    };
  }
}

export async function captureSocialEnquiryLead({
  clientName = '',
  senderId = '',
  platform = 'facebook',
  channel = 'fb_dm',
  text = '',
  replyText = '',
  eventId = '',
  createdAt = '',
  autoSendWhatsApp = true,
  notifyOwner = undefined,
  fetchFn = fetch,
} = {}) {
  const cleanName = String(clientName || '').trim();
  const cleanSenderId = String(senderId || '').trim();
  const cleanText = String(text || '').trim();
  const cleanReply = String(replyText || '').trim();

  if (!supabase) {
    return { saved: false, reason: 'Supabase not configured' };
  }
  if (!cleanName && !cleanText) {
    return { saved: false, reason: 'Empty enquiry' };
  }
  if (isSelfActorLocal(cleanSenderId, cleanName)) {
    return { saved: false, reason: 'Self actor ignored' };
  }

  const phoneInfo = extractPhoneNumber(cleanText);
  const details = extractTravelDetails(cleanText);
  const source = String(platform).toLowerCase().includes('insta') ? 'Instagram' : 'Facebook';
  const isNumericOnlyName = /^\d{6,}$/.test(cleanName);
  const friendlyName = !isNumericOnlyName && cleanName ? cleanName : '';
  const displayName =
    friendlyName ||
    (phoneInfo ? `Social Lead (${phoneInfo.formatted})` : cleanSenderId ? `${source} User (${cleanSenderId.slice(-6)})` : 'Social Enquiry');

  const channelLabelMap = {
    fb_dm: 'FB DM',
    ig_dm: 'IG DM',
    fb_comment: 'FB Comment',
    fb_ad_comment: 'FB Ad Comment',
    ig_comment: 'IG Comment',
    ig_ad_comment: 'IG Ad Comment',
  };
  const channelLabel = channelLabelMap[channel] || channel;
  const isoStamp = createdAt && !Number.isNaN(Date.parse(createdAt))
    ? new Date(createdAt).toISOString()
    : new Date().toISOString();
  const sidTag = cleanSenderId ? `[sid:${cleanSenderId}] ` : '';
  const snippet = cleanText.replace(/\s+/g, ' ').slice(0, 320);
  const noteLine = `[${isoStamp}] [${channelLabel}] ${sidTag}${snippet}`;
  const replyLine = cleanReply
    ? `[${new Date(Date.parse(isoStamp) + 1000).toISOString()}] [MAYA ${channelLabel}] ${cleanReply.replace(/\s+/g, ' ').slice(0, 420)}`
    : '';

  let existingLead = null;

  // 1. Deduplicate by phone (last 10 digits) first
  if (phoneInfo?.local10) {
    try {
      const { data } = await supabase
        .from('leads')
        .select('*')
        .ilike('phone', `%${phoneInfo.local10}`)
        .limit(1);
      if (data && data.length > 0) existingLead = data[0];
    } catch {
      // continue
    }
  }

  // 2. Deduplicate by Meta senderId tag in notes (keeps multi-turn DM threads on one lead card)
  if (!existingLead && cleanSenderId) {
    try {
      const { data } = await supabase
        .from('leads')
        .select('*')
        .eq('source', source)
        .ilike('notes', `%[sid:${cleanSenderId}]%`)
        .limit(1);
      if (data && data.length > 0) existingLead = data[0];
    } catch {
      // continue
    }
  }

  // 3. Otherwise deduplicate by client_name + source
  if (!existingLead && cleanName) {
    try {
      const { data } = await supabase
        .from('leads')
        .select('*')
        .ilike('client_name', cleanName)
        .eq('source', source)
        .limit(1);
      if (data && data.length > 0) existingLead = data[0];
    } catch {
      // continue
    }
  }

  let lead = null;
  let action = 'unchanged';

  if (existingLead) {
    const updates = {};
    if (
      friendlyName &&
      (!existingLead.client_name ||
        /^\d{6,}$/.test(String(existingLead.client_name).trim()) ||
        /^(Social Enquiry|Social Lead|Facebook User|Instagram User)/i.test(String(existingLead.client_name).trim()))
    ) {
      updates.client_name = friendlyName;
    }
    if (phoneInfo && !existingLead.phone) {
      updates.phone = phoneInfo.formatted;
    }
    if (details.route && !existingLead.route_or_destination) {
      updates.route_or_destination = details.route;
    }
    if (details.travelMonth && !existingLead.travel_month) {
      updates.travel_month = details.travelMonth;
    }
    if (details.serviceInterest && existingLead.service_interest === 'Flight' && details.serviceInterest !== 'Flight') {
      updates.service_interest = details.serviceInterest;
    }
    if ((phoneInfo || details.route) && existingLead.temperature !== 'Hot') {
      updates.temperature = 'Hot';
    }
    let nextNotes = String(existingLead.notes || '');
    const isDm = channel === 'fb_dm' || channel === 'ig_dm';
    if (snippet && (isDm || !nextNotes.includes(snippet.slice(0, 60)))) {
      nextNotes = nextNotes ? `${nextNotes}\n${noteLine}` : noteLine;
    }
    if (replyLine && (isDm || !nextNotes.includes(cleanReply.slice(0, 60)))) {
      nextNotes = nextNotes ? `${nextNotes}\n${replyLine}` : replyLine;
    }
    if (nextNotes !== String(existingLead.notes || '')) {
      updates.notes = nextNotes;
    }

    if (Object.keys(updates).length > 0) {
      try {
        const { data } = await supabase
          .from('leads')
          .update(updates)
          .eq('id', existingLead.id)
          .select('*')
          .single();
        lead = data || { ...existingLead, ...updates };
        action = 'updated';
      } catch {
        lead = existingLead;
      }
    } else {
      lead = existingLead;
    }
  } else {
    try {
      const initialNotes = [noteLine, replyLine].filter(Boolean).join('\n');
      const payload = {
        client_name: displayName,
        phone: phoneInfo ? phoneInfo.formatted : null,
        email: null,
        source,
        service_interest: details.serviceInterest || 'Flight',
        route_or_destination: details.route || null,
        travel_month: details.travelMonth || null,
        budget_cad: null,
        temperature: phoneInfo || details.route ? 'Hot' : 'Warm',
        status: 'New',
        notes: initialNotes,
      };
      const { data, error } = await supabase.from('leads').insert(payload).select('*').single();
      if (error) throw error;
      lead = data;
      action = 'created';
    } catch (err) {
      return { saved: false, reason: err.message };
    }
  }

  const effectivePhone = lead?.phone || phoneInfo?.formatted || '';
  const effectiveRoute = lead?.route_or_destination || details.route || '';

  // 3. Auto WhatsApp Hello if customer provided a WhatsApp/phone number
  let whatsappResult = null;
  if (effectivePhone && autoSendWhatsApp) {
    whatsappResult = await sendWhatsAppHello({
      clientName: displayName,
      phone: effectivePhone,
      route: effectiveRoute,
      serviceInterest: lead?.service_interest || details.serviceInterest,
      fetchFn,
    });
  }

  // 3b. Auto Office/Owner Alert (defaults to +1 587-306-2221) via approved `new_travel_enquiry_alert` (en) template
  let ownerAlertResult = null;
  const allowOwnerAlert = notifyOwner !== undefined ? Boolean(notifyOwner) : Boolean(autoSendWhatsApp);
  const hasQualifiedIntent = Boolean(
    effectiveRoute ||
      effectivePhone ||
      details.travelMonth ||
      (details.serviceInterest && details.serviceInterest !== 'Flight')
  );
  const shouldAlertOwner =
    allowOwnerAlert &&
    isWhatsAppConfigured &&
    Boolean(config.officeAlertWhatsAppNumber || config.ownerWhatsAppNumber) &&
    hasQualifiedIntent &&
    (action === 'created' || Boolean(phoneInfo && !existingLead?.phone) || Boolean(notifyOwner));
  if (shouldAlertOwner) {
    ownerAlertResult = await sendOwnerLeadAlert({
      leadId: lead?.id || null,
      clientName: displayName,
      channel: channelLabel,
      route: effectiveRoute || details.serviceInterest || 'Travel Enquiry',
      travelMonth: lead?.travel_month || details.travelMonth || '',
      phone: effectivePhone,
      notes: snippet,
      templateName: 'new_travel_enquiry_alert',
      language: 'en',
      useIataRoute: !details.serviceInterest || details.serviceInterest === 'Flight',
      forceSend: false,
      fetchFn,
    });
  }

  // 4. Create deduplicated Pending Follow-up in `follow_ups`
  let followUpCreated = false;
  if (lead?.id) {
    try {
      const { data: existingFu } = await supabase
        .from('follow_ups')
        .select('id, status')
        .eq('lead_id', lead.id)
        .in('status', ['scheduled', 'Pending', 'Sent'])
        .limit(1);

      if (!existingFu || existingFu.length === 0) {
        const helloText =
          whatsappResult?.message ||
          buildWhatsAppHelloMessage({
            clientName: displayName,
            route: effectiveRoute,
            serviceInterest: lead?.service_interest || details.serviceInterest,
          });
        const waLinkNote =
          whatsappResult?.waUrl && !whatsappResult?.sent
            ? `\nWhatsApp 1-click: ${whatsappResult.waUrl}`
            : whatsappResult?.sent
            ? `\n(WhatsApp Hello already sent — follow up if no reply)`
            : '';

        const scheduledFor = new Date(
          Date.now() + (effectivePhone ? 2 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000)
        ).toISOString();

        const draftMsg = `${helloText}${waLinkNote}`;
        const { error: fuErr } = await supabase.from('follow_ups').insert({
          client_name: displayName,
          phone: effectivePhone || null,
          channel: effectivePhone ? 'WhatsApp' : 'Call',
          due_date: scheduledFor.slice(0, 10),
          next_action: helloText.slice(0, 240),
          scheduled_for: scheduledFor,
          message_draft: draftMsg,
          lead_id: lead.id,
          status: 'scheduled',
        });
        if (!fuErr) followUpCreated = true;
      }
    } catch {
      // non-blocking
    }
  }

  return {
    saved: true,
    action,
    leadId: lead?.id || null,
    clientName: displayName,
    source,
    channel,
    phone: effectivePhone || null,
    route: effectiveRoute || null,
    followUpCreated,
    whatsapp: whatsappResult,
    ownerAlert: ownerAlertResult,
    eventId: eventId || null,
    createdAt: createdAt || null,
  };
}

/**
 * Full CRM Sync: scans Facebook Messenger threads, Instagram DM threads,
 * Facebook organic + Ad dark post comments, and Instagram comments.
 * Captures every customer enquiry + phone number into `leads`, schedules `follow_ups`,
 * and sends/prepares WhatsApp Hello messages for everyone who shared a phone number.
 */
export async function syncSocialLeadsToCrm(
  { maxThreads = 35, sendWhatsApp = true } = {},
  deps = {}
) {
  const fetchFn = deps.fetchFn || fetch;
  const limit = Math.max(5, Math.min(50, Number(maxThreads) || 35));

  const pageToken = config.metaPageAccessToken;
  const igToken = config.instagramAccessToken || pageToken;
  const adToken = config.metaSystemUserToken || pageToken;
  const pageId = String(config.metaFacebookPageId || '').trim();
  const igAccountId = String(config.metaInstagramAccountId || '').trim();
  const adAccountId = String(config.metaAdAccountId || '').trim();

  const candidates = [];
  const errors = [];

  // 1. Facebook Messenger conversations (scans last 20 messages per thread to catch shared phone numbers)
  if (pageToken && pageId) {
    try {
      const convs = await getGraphJson(
        `${encodeURIComponent(pageId)}/conversations?platform=messenger&fields=id,updated_time,participants,messages.limit(20){id,from,message,created_time}&limit=${limit}`,
        pageToken,
        fetchFn
      );
      for (const conv of convs.data || []) {
        const msgs = (conv.messages?.data || []).filter(
          (m) => m.message && !isSelfActorLocal(m.from?.id, m.from?.name || '')
        );
        if (msgs.length === 0) continue;
        const customer = msgs[0].from || (conv.participants?.data || []).find((p) => !isSelfActorLocal(p.id, p.name));
        const combinedText = msgs
          .slice()
          .reverse()
          .map((m) => String(m.message || '').trim())
          .filter(Boolean)
          .join(' | ');
        candidates.push({
          clientName: customer?.name || '',
          platform: 'facebook',
          channel: 'fb_dm',
          text: combinedText,
          eventId: msgs[0].id || conv.id,
          createdAt: msgs[0].created_time || conv.updated_time || '',
        });
      }
    } catch (err) {
      errors.push(`fb_dm: ${err.message}`);
    }
  }

  // 2. Instagram DM conversations (scans last 20 messages per thread)
  if (igToken && (pageId || igAccountId)) {
    try {
      let convs = null;
      try {
        convs = await getGraphJson(
          `${encodeURIComponent(pageId || igAccountId)}/conversations?platform=instagram&fields=id,updated_time,participants,messages.limit(20){id,from,message,created_time}&limit=${limit}`,
          pageToken || igToken,
          fetchFn
        );
      } catch {
        convs = await getGraphJson(
          `${encodeURIComponent(igAccountId)}/conversations?platform=instagram&fields=id,updated_time,participants,messages.limit(20){id,from,message,created_time}&limit=${limit}`,
          igToken,
          fetchFn
        );
      }
      for (const conv of convs?.data || []) {
        const msgs = (conv.messages?.data || []).filter(
          (m) => m.message && !isSelfActorLocal(m.from?.id, m.from?.username || m.from?.name || '')
        );
        if (msgs.length === 0) continue;
        const customer = msgs[0].from || {};
        const combinedText = msgs
          .slice()
          .reverse()
          .map((m) => String(m.message || '').trim())
          .filter(Boolean)
          .join(' | ');
        candidates.push({
          clientName: customer.username || customer.name || '',
          platform: 'instagram',
          channel: 'ig_dm',
          text: combinedText,
          eventId: msgs[0].id || conv.id,
          createdAt: msgs[0].created_time || conv.updated_time || '',
        });
      }
    } catch (err) {
      errors.push(`ig_dm: ${err.message}`);
    }
  }

  // 3. Facebook Organic + Active Ad Dark Post Comments
  if (pageToken && pageId) {
    const seenComments = new Set();
    const pushFbComment = (c, isAd) => {
      const cid = String(c.id || '').trim();
      const text = String(c.message || '').trim();
      if (!cid || !text || seenComments.has(cid)) return;
      seenComments.add(cid);
      if (isSelfActorLocal(c.from?.id, c.from?.name || '')) return;
      candidates.push({
        clientName: c.from?.name || '',
        platform: 'facebook',
        channel: isAd ? 'fb_ad_comment' : 'fb_comment',
        text,
        eventId: cid,
        createdAt: c.created_time || '',
      });
    };

    try {
      const posts = await getGraphJson(
        `${encodeURIComponent(pageId)}/posts?fields=id,comments.limit(50){id,from,message,created_time}&limit=15`,
        pageToken,
        fetchFn
      );
      for (const post of posts.data || []) {
        for (const c of post.comments?.data || []) pushFbComment(c, false);
      }
    } catch (err) {
      errors.push(`fb_comment: ${err.message}`);
    }

    if (adToken && adAccountId) {
      try {
        const adsRes = await getGraphJson(
          `${encodeURIComponent(adAccountId)}/ads?fields=id,creative{effective_object_story_id}&limit=25`,
          adToken,
          fetchFn
        );
        const storyIds = Array.from(
          new Set(
            (adsRes.data || [])
              .map((a) => String(a.creative?.effective_object_story_id || '').trim())
              .filter(Boolean)
          )
        );
        for (const storyId of storyIds) {
          try {
            const cmtsRes = await getGraphJson(
              `${encodeURIComponent(storyId)}/comments?fields=id,from,message,created_time&order=reverse_chronological&limit=50`,
              pageToken,
              fetchFn
            );
            for (const c of cmtsRes.data || []) pushFbComment(c, true);
          } catch (storyErr) {
            errors.push(`fb_ad_comment(${storyId}): ${storyErr.message}`);
          }
        }
      } catch (adErr) {
        errors.push(`fb_ad_stories: ${adErr.message}`);
      }
    }
  }

  // 4. Instagram Media Comments
  if (igToken && igAccountId) {
    try {
      const media = await getGraphJson(
        `${encodeURIComponent(igAccountId)}/media?fields=id,comments.limit(50){id,username,text,timestamp}&limit=15`,
        igToken,
        fetchFn
      );
      for (const m of media.data || []) {
        for (const c of m.comments?.data || []) {
          const cid = String(c.id || '').trim();
          const username = String(c.username || '').trim();
          const text = String(c.text || '').trim();
          if (!cid || !text || isSelfActorLocal('', username)) continue;
          candidates.push({
            clientName: username,
            platform: 'instagram',
            channel: 'ig_comment',
            text,
            eventId: cid,
            createdAt: c.timestamp || '',
          });
        }
      }
    } catch (err) {
      errors.push(`ig_comment: ${err.message}`);
    }
  }

  // Process every candidate into CRM
  let leadsCreated = 0;
  let leadsUpdated = 0;
  let phonesFound = 0;
  let followUpsCreated = 0;
  let whatsappSent = 0;
  const whatsappReadyLinks = [];
  const seenPhoneLinks = new Set();

  for (const item of candidates) {
    const res = await captureSocialEnquiryLead({
      ...item,
      autoSendWhatsApp: sendWhatsApp,
      fetchFn,
    });
    if (!res.saved) continue;
    if (res.action === 'created') leadsCreated += 1;
    if (res.action === 'updated') leadsUpdated += 1;
    if (res.followUpCreated) followUpsCreated += 1;
    if (res.phone) {
      phonesFound += 1;
      if (res.whatsapp?.sent) {
        whatsappSent += 1;
      } else if (res.whatsapp?.waUrl && !seenPhoneLinks.has(res.phone)) {
        seenPhoneLinks.add(res.phone);
        whatsappReadyLinks.push({
          clientName: res.clientName,
          phone: res.phone,
          route: res.route || '',
          source: res.source,
          waUrl: res.whatsapp.waUrl,
          status: res.whatsapp.status,
        });
      }
    }
  }

  return {
    scanned: candidates.length,
    leadsCreated,
    leadsUpdated,
    phonesFound,
    followUpsCreated,
    whatsappConfigured: isWhatsAppConfigured,
    whatsappSent,
    whatsappReadyLinks,
    errors,
  };
}
