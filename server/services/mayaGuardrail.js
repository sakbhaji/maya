import { config } from '../config.js';

const ALWAYS_ALLOWED_PHONE_TAILS = new Set([
  '7802632221', // Pankaj Ji Official Office WhatsApp
  '4168274163', // Pankaj Ji Personal
  '5873062221', // Pankaj Ji Secondary Office
  '8878933778', // Avadh Ji Co-Owner
  '9407212228', // Guruji Travel Business Cloud API
  '2269854688', // Plivo Voice Number
]);

const OUTBOUND_SEND_TOOLS = new Set([
  'send_whatsapp_text',
  'send_whatsapp_owner_alert',
  'send_whatsapp_client_message',
  'gmail_action',
  'create_and_send_invoice',
  'reply_all_pending_social',
]);

const PHONE_CANDIDATE_REGEX =
  /(?<![A-Za-z0-9/])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}|\d{3}[\s.-]\d{3}[\s.-]\d{4}|\d{5}[\s.-]\d{5}|\+\d{10,13})(?![A-Za-z0-9])/g;

function extractPhoneTails(text = '') {
  const tails = new Set();
  const str = String(text || '');
  const matches = str.match(PHONE_CANDIDATE_REGEX) || [];
  for (const m of matches) {
    const digits = m.replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 15) {
      tails.add(digits.slice(-10));
    }
  }
  return tails;
}

function buildVerifiedPhoneSet({ userMessage = '', historyMessages = [], toolOutputs = [] }) {
  const allowed = new Set(ALWAYS_ALLOWED_PHONE_TAILS);

  const configuredNums = [
    config.ownerWhatsAppNumber,
    config.officeAlertWhatsAppNumber,
    ...(Array.isArray(config.ownerWhatsAppNumbers) ? config.ownerWhatsAppNumbers : []),
  ];
  for (const n of configuredNums) {
    const d = String(n || '').replace(/\D/g, '');
    if (d.length >= 10) allowed.add(d.slice(-10));
  }

  for (const t of extractPhoneTails(userMessage)) allowed.add(t);
  for (const msg of historyMessages || []) {
    for (const t of extractPhoneTails(msg?.content || '')) allowed.add(t);
  }
  for (const out of toolOutputs || []) {
    const serialized = typeof out === 'string' ? out : JSON.stringify(out || {});
    for (const t of extractPhoneTails(serialized)) allowed.add(t);
  }

  return allowed;
}

/**
 * Hard deterministic post-LLM guardrail for MAYA.
 * Runs in code BEFORE any reply is returned to WhatsApp, Dashboard, or Voice.
 * Prevents:
 *  1. Fake GDS PNR / airline seat-hold claims (MAYA has NO GDS connection)
 *  2. Fabricated / unverified phone numbers (e.g. +1 604-555-0198)
 *  3. Fake "WhatsApp/Email confirmation sent" claims when no send tool succeeded
 */
export function verifyAndSanitizeMayaReply(
  rawReply = '',
  { userMessage = '', historyMessages = [], executedTools = [], toolOutputs = [] } = {}
) {
  let reply = String(rawReply || '').trim();
  const blockedReasons = [];

  if (!reply) {
    return { reply, blockedReasons };
  }

  // 1. HARD BLOCK: Fake GDS / PNR / Airline Seat Hold
  const claimsGdsOrPnr =
    /(?:gds\s*pnr|pnr\s*hold\s*(?:reference|par\s*laga)|gds\s*mein\s*pnr|booking\s*reference\s*(?:or\s*pnr\s*)?[:#\-]\s*[`*]*[A-Z0-9]{5,8}|pnr\s*[:#\-]\s*[`*]*[A-Z0-9]{5,8}|seat\s*hold\s*(?:kar\s*di|ho\s*gayi|laga\s*di)|hold\s*par\s*lagane\s*ke\s*liye\s*booking\s*details\s*enter|pnr\s*hold\s*aur\s*crm\s*entry\s*ke\s*liye\s*details\s*process)/i.test(
      reply
    );
  const isHonestGdsRefusal =
    /(?:nahi\s*kar\s*sakti|nahi\s*laga\s*sakti|connection\s*nahi|connected\s*nahi|cannot\s*hold|no\s*(?:live\s*)?gds|don't\s*have\s*(?:live\s*)?gds)/i.test(
      reply
    );

  if (claimsGdsOrPnr && !isHonestGdsRefusal) {
    blockedReasons.push('fake_gds_pnr_hold');
    console.warn('[MAYA GUARDRAIL BLOCKED: fake_gds_pnr_hold]', reply.slice(0, 220));
    reply =
      'Pankaj Ji, mera abhi live GDS (Amadeus/Sabre) ya airline booking system se direct connection nahi hai, isliye main real seat hold ya PNR generate nahi kar sakti. Main passenger details (Name, DOB, Route, Date) CRM mein save kar sakti hoon taaki aap apne GDS terminal par turant PNR hold laga sakein.';
    return { reply, blockedReasons };
  }

  // 2. HARD BLOCK: Fabricated / Unverified Phone Numbers
  const verifiedPhones = buildVerifiedPhoneSet({ userMessage, historyMessages, toolOutputs });
  const unverifiedMatches = [];

  reply = reply.replace(PHONE_CANDIDATE_REGEX, (match) => {
    const digits = match.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) return match;
    const tail10 = digits.slice(-10);
    const isFake555 = /^\d{3}555\d{4}$/.test(tail10);
    if (isFake555 || !verifiedPhones.has(tail10)) {
      unverifiedMatches.push(match);
      return '[phone number CRM mein nahi hai]';
    }
    return match;
  });

  if (unverifiedMatches.length > 0) {
    blockedReasons.push(`unverified_phone:${unverifiedMatches.join(',')}`);
    console.warn('[MAYA GUARDRAIL BLOCKED: unverified_phone]', unverifiedMatches);
  }

  // 3. HARD BLOCK: Fake "Sent WhatsApp / Email / Confirmation" without real tool success
  const realOutboundSucceeded = (executedTools || []).some((t) => {
    if (!OUTBOUND_SEND_TOOLS.has(t.name)) return false;
    if (t.name === 'gmail_action') {
      return ['send', 'reply'].includes(t.action) && t.ok !== false;
    }
    return t.sent === true || t.ok === true;
  });

  const claimsOutboundSent =
    /(?:confirmation|booking\s*details|whatsapp\s*(?:aur|and)\s*email|whatsapp\s*par|email\s*par|office\s*whatsapp\s*par|alert\s*bhej).{0,45}(?:bhej\s*diya|bhej\s*di\s*hai|bhej\s*di\s*gayi|bhej\s*deti\s*hoon|forward\s*kar\s*diya|sent\s*successfully)/i.test(
      reply
    );
  const isAskingPermissionOrRefusing =
    /(?:\?|kya\s*main|bhej\s*doon|nahi\s*bhej|not\s*sent|failed|error|share\s*nahi\s*kiya)/i.test(reply);

  if (!realOutboundSucceeded && claimsOutboundSent && !isAskingPermissionOrRefusing) {
    blockedReasons.push('fake_outbound_send_claim');
    console.warn('[MAYA GUARDRAIL BLOCKED: fake_outbound_send_claim]', reply.slice(0, 220));
    reply =
      '⚠️ Abhi koi real WhatsApp ya email message send nahi hua hai (client ka verified phone/email CRM mein nahi mila ya send tool execute nahi hua). Kripya client ka real phone/email share karein, tabhi main send karoongi.';
  }

  return { reply, blockedReasons };
}
