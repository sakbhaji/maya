import { config, isPlivoConfigured } from '../config.js';

/**
 * Trigger a real outbound MAYA AI phone call via Plivo REST API.
 * Used by POST /api/calls/outbound, Owner WhatsApp ("CALL ME"), and MAYA AI tool `call_owner_phone`.
 */
export async function initiateOutboundPlivoCall({ toPhone = '', baseUrl = '' } = {}) {
  if (!isPlivoConfigured) {
    return {
      ok: false,
      error: 'Plivo credentials (PLIVO_AUTH_ID, PLIVO_AUTH_TOKEN, PLIVO_PHONE_NUMBER) are not configured on the live server yet.',
    };
  }
  const cleanTo = String(toPhone || '').replace(/\s+/g, '').trim();
  if (!cleanTo || cleanTo.replace(/\D/g, '').length < 10) {
    return { ok: false, error: 'Valid destination phone number with country code is required.' };
  }

  const effectiveBase = String(baseUrl || config.publicBaseUrl || 'https://www.gurujitravel.online').replace(/\/+$/, '');
  const answerUrl = `${effectiveBase}/api/calls/answer?to=${encodeURIComponent(cleanTo)}`;

  try {
    const authHeader =
      'Basic ' + Buffer.from(`${config.plivoAuthId}:${config.plivoAuthToken}`).toString('base64');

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
          to: cleanTo,
          answer_url: answerUrl,
          answer_method: 'POST',
        }),
      }
    );

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: data?.error || `Plivo call request failed (HTTP ${response.status})`,
      };
    }

    return {
      ok: true,
      from: config.plivoPhoneNumber,
      to: cleanTo,
      requestUuid: data?.request_uuid || null,
      message: data?.message || 'Call initiated',
      call: data,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
