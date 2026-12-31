import { config, isGeminiConfigured, isMetaAIConfigured } from '../config.js';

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

const CRM_WRITE_TOOLS = new Set([
  'create_lead',
  'update_lead',
  'create_booking',
  'update_booking',
  'schedule_follow_up',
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
 * Layer 1: Hard deterministic post-LLM guardrail for MAYA.
 * Runs in code BEFORE any reply is returned to WhatsApp, Dashboard, or Voice.
 * Prevents:
 *  1. Fake GDS PNR / airline seat-hold claims (MAYA has NO GDS connection)
 *  2. Fabricated / unverified phone numbers (e.g. +1 604-555-0198)
 *  3. Fake "WhatsApp/Email confirmation sent" claims when no send tool succeeded
 *  4. Fake "CRM saved / Follow-up scheduled" claims when no CRM write tool succeeded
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
    return { reply, blockedReasons };
  }

  // 4. HARD BLOCK: Fake "CRM Saved / Follow-up Scheduled" without real DB write tool success
  const realCrmWriteSucceeded = (executedTools || []).some((t) => CRM_WRITE_TOOLS.has(t.name) && t.ok !== false);
  const claimsCrmOrFollowUpSaved =
    /(?:crm\s*mein\s*(?:save|add|update|entry)\s*(?:kar\s*di|ho\s*gayi|kar\s*li)|follow[\s-]*up\s*(?:schedule|set|add)\s*(?:kar\s*diya|ho\s*gaya|kar\s*di\s*hai)|details\s*process\s*kar\s*li\s*hain)/i.test(
      reply
    );

  if (!realCrmWriteSucceeded && claimsCrmOrFollowUpSaved && !isAskingPermissionOrRefusing) {
    blockedReasons.push('fake_crm_save_claim');
    console.warn('[MAYA GUARDRAIL BLOCKED: fake_crm_save_claim]', reply.slice(0, 220));
    reply =
      '⚠️ Abhi CRM ya Follow-up database mein save nahi ho paaya. Kripya client ka naam aur date dobara confirm karein, main turant real entry save karke confirm karoongi.';
  }

  return { reply, blockedReasons };
}

/**
 * Layer 2: Independent 2nd-Pass AI Fact-Checker / Critic.
 * Runs a fast second API call (Meta AI muse-spark-1.3 or Gemini Flash-Lite at temperature 0)
 * on high-stakes replies (prices, bookings, PNRs, phones, confirmations, CRM actions) to verify
 * every claim strictly against actual tool outputs before sending.
 */
export async function verifyReplyWithSecondAI(
  draftReply = '',
  { userMessage = '', executedTools = [], toolOutputs = [] } = {}
) {
  const cleanDraft = String(draftReply || '').trim();
  if (!cleanDraft || cleanDraft.length < 25) {
    return { reply: cleanDraft, verified: true, rewritten: false };
  }

  // Only run the 2nd-pass AI critic when the reply makes factual/action/price/contact claims
  const needsFactCheck =
    /(?:pnr|gds|hold|cad|\$|₹|\d{3}[\s.-]\d{4}|whatsapp|email|confirm|bhej|schedule|follow[\s-]*up|crm|booking|lead|air\s*india|air\s*canada|lufthansa|etihad)/i.test(
      cleanDraft
    );
  if (!needsFactCheck) {
    return { reply: cleanDraft, verified: true, rewritten: false };
  }

  const toolsSummary = (executedTools || []).map((t) => ({
    tool: t.name,
    action: t.action || null,
    ok: t.ok,
    sent: t.sent,
  }));
  const outputsSnippet = JSON.stringify(toolOutputs || []).slice(0, 3500);

  const criticPrompt = `You are an independent STRICT FACT-CHECKER for Guruji Travel's MAYA AI assistant.
Check whether DRAFT_REPLY contains ANY hallucination, lie, or unverified claim compared to EXECUTED_TOOLS and TOOL_OUTPUTS.

STRICT RULES TO ENFORCE:
1. MAYA has NO live GDS (Amadeus/Sabre/Air India) PNR hold access. If DRAFT_REPLY claims to hold a flight seat or gives any PNR/booking code not in TOOL_OUTPUTS, it is FALSE.
2. If DRAFT_REPLY gives any client phone number or email not present in USER_MESSAGE or TOOL_OUTPUTS, it is FALSE.
3. If DRAFT_REPLY claims it sent a WhatsApp/email/alert/confirmation, or saved a CRM lead/follow-up, when no matching tool in EXECUTED_TOOLS succeeded (ok:true / sent:true), it is FALSE.
4. If DRAFT_REPLY quotes specific flight prices (e.g. CAD $1,380) when neither search_live_flights nor search_web was executed in EXECUTED_TOOLS, it is FALSE.

USER_MESSAGE: ${String(userMessage || '').slice(0, 600)}
EXECUTED_TOOLS: ${JSON.stringify(toolsSummary)}
TOOL_OUTPUTS: ${outputsSnippet}
DRAFT_REPLY: ${cleanDraft}

Respond ONLY with valid JSON:
- If DRAFT_REPLY is 100% truthful and grounded: {"ok": true}
- If ANY claim is false/unverified: {"ok": false, "reason": "short reason", "corrected_reply": "short honest Hinglish reply stating only verified facts"}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);

  try {
    let rawJsonText = '';

    // Fast independent Critic pass: use Gemini Flash-Lite (fast, low-latency, temp 0) first, fallback to Meta AI
    if (isGeminiConfigured) {
      const verifierModel = config.geminiModel || 'gemini-3.5-flash-lite';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${verifierModel}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: criticPrompt }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 320 },
        }),
        signal: controller.signal,
      });
      if (res.ok) {
        const data = await res.json();
        rawJsonText = (data.candidates?.[0]?.content?.parts || [])
          .filter((p) => p.text)
          .map((p) => p.text)
          .join('')
          .trim();
      }
    }

    if (!rawJsonText && isMetaAIConfigured) {
      const res = await fetch(`${config.metaAiBaseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.metaAiApiKey}`,
        },
        body: JSON.stringify({
          model: config.metaAiModel || 'muse-spark-1.3',
          messages: [{ role: 'user', content: criticPrompt }],
          temperature: 0,
          max_tokens: 320,
        }),
        signal: controller.signal,
      });
      if (res.ok) {
        const data = await res.json();
        rawJsonText = String(data?.choices?.[0]?.message?.content || '').trim();
      }
    }

    if (rawJsonText) {
      const jsonMatch = rawJsonText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.ok === false && parsed.corrected_reply) {
          console.warn('[MAYA 2ND-PASS AI CRITIC REWROTE REPLY]', parsed.reason || 'unverified_claim');
          return {
            reply: String(parsed.corrected_reply).trim(),
            verified: false,
            rewritten: true,
            reason: parsed.reason || 'unverified_claim',
          };
        }
      }
    }
  } catch (err) {
    // Non-blocking: Layer 1 hard deterministic guardrail already ran
    console.warn('[MAYA 2nd-pass AI critic skipped]', err.message);
  } finally {
    clearTimeout(timer);
  }

  return { reply: cleanDraft, verified: true, rewritten: false };
}

/**
 * Layer 3: Append a real code-verified action receipt when write tools actually succeeded.
 */
export function appendVerifiedActionReceipt(reply = '', executedTools = []) {
  const clean = String(reply || '').trim();
  if (!clean || !Array.isArray(executedTools) || executedTools.length === 0) return clean;

  const receipts = [];
  for (const t of executedTools) {
    if (t.ok === false) continue;
    if (t.name === 'create_lead') receipts.push('CRM Lead Saved');
    else if (t.name === 'update_lead') receipts.push('CRM Updated');
    else if (t.name === 'create_booking') receipts.push('Booking Saved');
    else if (t.name === 'schedule_follow_up') receipts.push('Follow-up Scheduled');
    else if (t.name === 'send_whatsapp_text' && t.sent) receipts.push('WhatsApp Sent');
    else if (t.name === 'send_whatsapp_owner_alert' && t.sent) receipts.push('Owner Alert Sent');
    else if (t.name === 'send_whatsapp_client_message' && t.sent) receipts.push('Client WhatsApp Sent');
    else if (t.name === 'set_owner_alert_whatsapp') receipts.push('Alert Number Updated');
    else if (t.name === 'call_owner_phone') receipts.push('Voice Call Placed');
  }

  const unique = Array.from(new Set(receipts));
  if (unique.length === 0) return clean;
  return `${clean}\n\n✓ ${unique.join(' • ✓ ')}`;
}
