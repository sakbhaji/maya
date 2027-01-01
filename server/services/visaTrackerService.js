import crypto from 'crypto';
import { config } from '../config.js';

const TRACKER_STEPS = [
  'Docs Pending',
  'Docs Collected',
  'Biometrics Scheduled',
  'Medical Scheduled',
  'Submitted',
  'Approved',
  'Passport Stamped',
];

function getVisaSigningSecret() {
  const secret = String(
    process.env.QUOTE_SHARE_SECRET ||
      process.env.DASHBOARD_AUTH_SECRET ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.CRON_SECRET ||
      ''
  ).trim();
  if (!secret) {
    throw new Error('QUOTE_SHARE_SECRET, DASHBOARD_AUTH_SECRET, SUPABASE_SERVICE_ROLE_KEY, or CRON_SECRET is required to sign visa tracker links.');
  }
  return secret;
}

export function signVisaAccessToken(visaId) {
  const id = String(visaId || '').trim();
  if (!id) throw new Error('visaId is required');
  return crypto
    .createHmac('sha256', getVisaSigningSecret())
    .update(`visa-tracker:${id}`)
    .digest('hex');
}

export function verifyVisaAccessToken(visaId, sig) {
  const id = String(visaId || '').trim();
  const raw = String(sig || '').trim();
  if (!id || !/^[0-9a-f]{64}$/i.test(raw)) return false;
  try {
    const expected = signVisaAccessToken(id);
    const a = Buffer.from(raw, 'hex');
    const b = Buffer.from(expected, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function buildVisaTrackerUrl(visa, requestOrigin = '') {
  const id = String(visa?.id || '').trim();
  const sig = signVisaAccessToken(id);
  const configuredBase = String(config.publicBaseUrl || 'https://www.gurujitravel.online').replace(/\/+$/, '');
  const origin = String(requestOrigin || '').replace(/\/+$/, '');
  const base =
    origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
      ? origin
      : /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(configuredBase)
        ? 'https://www.gurujitravel.online'
        : configuredBase;

  return {
    sig,
    trackerUrl: `${base}/api/visas/${encodeURIComponent(id)}/public?sig=${sig}`,
  };
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Branded, mobile-friendly public Visa Application Status Tracker & Document Checklist.
 * Strictly strips internal notes, phone, email, and foreign keys before rendering.
 */
export function renderVisaTrackerHtml(visa) {
  const agencyName = config.agencyName || 'Guruji Travel';
  const waDisplay = config.customerWhatsAppDisplay || '+1 587-306-2221';
  const waDigits = waDisplay.replace(/\D/g, '') || '15873062221';

  const stage = String(visa?.stage || 'Docs Pending');
  const isRefused = stage === 'Refused';
  const stepIdx = TRACKER_STEPS.indexOf(stage);
  const list = Array.isArray(visa?.checklist_json) ? visa.checklist_json : [];
  const doneCount = list.filter((i) => Boolean(i?.done)).length;
  const pct = list.length > 0 ? Math.round((doneCount / list.length) * 100) : 0;

  const fee = Math.max(0, Number(visa?.fee_cad || 0));
  const paid = Math.max(0, Number(visa?.amount_paid_cad || 0));
  const balance = Math.max(0, Number((fee - paid).toFixed(2)));

  const waText = encodeURIComponent(
    `Namaste Guruji Travel! Sharing an update / document for my ${visa?.visa_type || 'visa'} application (${visa?.visa_ref || ''}).`
  );

  const stepsHtml = TRACKER_STEPS.map((label, idx) => {
    const completed = !isRefused && stepIdx >= 0 && idx < stepIdx;
    const current = !isRefused && idx === stepIdx;
    const cls = current ? 'step current' : completed ? 'step done' : 'step';
    return `
      <div class="${cls}">
        <div class="dot">${completed ? '✓' : idx + 1}</div>
        <div class="step-label">${escapeHtml(label)}</div>
      </div>`;
  }).join('');

  const checklistHtml =
    list.length === 0
      ? `<div class="muted">Checklist is being prepared by your visa specialist.</div>`
      : list
          .map((item) => {
            const done = Boolean(item?.done);
            return `
              <div class="doc-row ${done ? 'doc-done' : 'doc-pending'}">
                <span class="doc-icon">${done ? '✓' : '○'}</span>
                <span class="doc-text">${escapeHtml(item?.label || 'Document')}</span>
                <span class="doc-pill">${done ? 'Received' : 'Pending'}</span>
              </div>`;
          })
          .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(agencyName)} Visa Tracker ${escapeHtml(visa?.visa_ref || '')}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #FAF7F2; color: #0B1D3A; line-height: 1.5; }
    .hero { background: #0B1D3A; color: #fff; border-bottom: 4px solid #C8A24A; padding: 28px 20px; }
    .wrap { max-width: 880px; margin: 0 auto; }
    .hero-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 14px; }
    .brand { font-size: 21px; font-weight: 800; letter-spacing: 0.04em; }
    .tagline { font-size: 13px; color: #E6D3A3; margin-top: 2px; }
    .ref-badge { background: rgba(200,162,74,0.18); border: 1px solid #C8A24A; color: #F5E6BF; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; }
    .card { background: #fff; border: 1px solid #E5DCCB; border-radius: 16px; padding: 20px; margin-bottom: 16px; box-shadow: 0 6px 20px rgba(11,29,58,0.05); }
    .summary { margin-top: -14px; display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 14px; }
    .label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #9C7829; }
    .val { font-size: 15px; font-weight: 600; margin-top: 2px; color: #0B1D3A; }
    .stage-pill { display: inline-block; margin-top: 3px; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: ${isRefused ? '#FDECEA' : '#E9F7EF'}; color: ${isRefused ? '#8A1F1D' : '#165B38'}; border: 1px solid ${isRefused ? '#D9534F' : '#2E9B63'}; }
    h2 { font-size: 13.5px; text-transform: uppercase; letter-spacing: 0.05em; margin: 0 0 14px; color: #0B1D3A; }
    .steps { display: grid; grid-template-columns: repeat(auto-fit, minmax(105px, 1fr)); gap: 8px; }
    .step { text-align: center; padding: 10px 6px; border-radius: 12px; background: #FAF7F2; border: 1px solid #E5DCCB; opacity: 0.65; }
    .step.done { opacity: 1; background: #F4FBF7; border-color: #2E9B63; }
    .step.current { opacity: 1; background: #FBF3DE; border: 2px solid #C8A24A; }
    .dot { width: 24px; height: 24px; margin: 0 auto 6px; border-radius: 999px; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; background: #E5DCCB; color: #0B1D3A; }
    .step.done .dot { background: #2E9B63; color: #fff; }
    .step.current .dot { background: #0B1D3A; color: #F5E6BF; }
    .step-label { font-size: 11px; font-weight: 600; }
    .progress-wrap { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
    .progress-bar { flex: 1; height: 8px; background: #EFE9DC; border-radius: 999px; overflow: hidden; }
    .progress-fill { height: 100%; width: ${pct}%; background: #2E9B63; }
    .doc-row { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 10px; margin-bottom: 8px; font-size: 13.5px; border: 1px solid #E5DCCB; }
    .doc-done { background: #F4FBF7; border-color: #A7DEC0; }
    .doc-pending { background: #fff; }
    .doc-icon { width: 18px; text-align: center; font-weight: 800; color: #2E9B63; }
    .doc-pending .doc-icon { color: #9C7829; }
    .doc-text { flex: 1; }
    .doc-pill { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: #FBF3DE; color: #8A6819; }
    .doc-done .doc-pill { background: #E3F5EB; color: #165B38; }
    .dates-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
    .mini { background: #FAF7F2; border: 1px solid #E5DCCB; border-radius: 10px; padding: 12px; }
    .btn { display: inline-block; background: #0B1D3A; color: #fff; padding: 12px 18px; border-radius: 10px; text-decoration: none; font-size: 13.5px; font-weight: 700; }
    .btn:hover { background: #14305B; }
    .muted { color: #5B6779; font-size: 13px; }
    footer { text-align: center; padding: 20px 16px 36px; font-size: 12.5px; color: #5B6779; }
  </style>
</head>
<body>
  <header class="hero">
    <div class="wrap hero-top">
      <div>
        <div class="brand">${escapeHtml(agencyName.toUpperCase())}</div>
        <div class="tagline">Live Visa Application Status Tracker • WhatsApp ${escapeHtml(waDisplay)}</div>
      </div>
      <div class="ref-badge">Case ${escapeHtml(visa?.visa_ref || '')}</div>
    </div>
  </header>

  <main class="wrap" style="padding: 0 16px;">
    <section class="card summary">
      <div><div class="label">Applicant</div><div class="val">${escapeHtml(visa?.client_name || 'Applicant')}</div></div>
      <div><div class="label">Visa Category</div><div class="val">${escapeHtml(visa?.visa_type || 'Visa')}</div></div>
      <div><div class="label">Route</div><div class="val">${escapeHtml(visa?.applying_from || 'India')} → ${escapeHtml(visa?.destination_country || 'Canada')}</div></div>
      <div><div class="label">Current Stage</div><div><span class="stage-pill">${escapeHtml(stage)}</span></div></div>
    </section>

    <section class="card">
      <h2>Application Progress</h2>
      ${isRefused ? `<div class="muted" style="color:#8A1F1D;font-weight:600;">This application has a decision recorded as Refused. Please message our desk on WhatsApp to review next steps.</div>` : `<div class="steps">${stepsHtml}</div>`}
    </section>

    <section class="card">
      <h2>Key Dates &amp; Fee Summary</h2>
      <div class="dates-grid">
        <div class="mini">
          <div class="label">Upcoming Appointment</div>
          <div class="val">${visa?.appointment_date ? `${escapeHtml(visa.appointment_date)}` : 'Not scheduled yet'}</div>
          ${visa?.appointment_type ? `<div class="muted">${escapeHtml(visa.appointment_type)}</div>` : ''}
        </div>
        <div class="mini">
          <div class="label">Submission Date</div>
          <div class="val">${visa?.submission_date ? escapeHtml(visa.submission_date) : 'Pending'}</div>
        </div>
        ${fee > 0 ? `<div class="mini">
          <div class="label">Fee Balance (CAD)</div>
          <div class="val">${balance > 0 ? `$${balance.toFixed(2)} due` : 'Paid in full'}</div>
          <div class="muted">Paid $${paid.toFixed(2)} of $${fee.toFixed(2)}</div>
        </div>` : ''}
      </div>
    </section>

    <section class="card">
      <h2>Document Checklist</h2>
      <div class="progress-wrap">
        <div class="progress-bar"><div class="progress-fill"></div></div>
        <div class="muted" style="font-weight:700;">${doneCount}/${list.length} (${pct}%)</div>
      </div>
      ${checklistHtml}
      <div style="margin-top:16px;">
        <a class="btn" href="https://wa.me/${waDigits}?text=${waText}" target="_blank" rel="noopener">Send Document / Ask on WhatsApp</a>
      </div>
    </section>
  </main>

  <footer>
    Keep this link private — it shows your live application checklist &amp; milestones.<br/>
    © ${new Date().getFullYear()} ${escapeHtml(agencyName)} • <a href="https://www.gurujitravel.online" style="color:#0B1D3A;">www.gurujitravel.online</a>
  </footer>
</body>
</html>`;
}
