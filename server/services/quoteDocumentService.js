import crypto from 'crypto';
import { config } from '../config.js';

function getQuoteSigningSecret() {
  const secret = String(
    process.env.QUOTE_SHARE_SECRET ||
      process.env.DASHBOARD_AUTH_SECRET ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.CRON_SECRET ||
      ''
  ).trim();
  if (!secret) {
    throw new Error('QUOTE_SHARE_SECRET, DASHBOARD_AUTH_SECRET, SUPABASE_SERVICE_ROLE_KEY, or CRON_SECRET is required to sign quote links.');
  }
  return secret;
}

export function signQuoteAccessToken(quoteId) {
  const id = String(quoteId || '').trim();
  if (!id) throw new Error('quoteId is required');
  return crypto
    .createHmac('sha256', getQuoteSigningSecret())
    .update(`quote-share:${id}`)
    .digest('hex');
}

export function verifyQuoteAccessToken(quoteId, sig) {
  const id = String(quoteId || '').trim();
  const raw = String(sig || '').trim();
  if (!id || !/^[0-9a-f]{64}$/i.test(raw)) return false;
  try {
    const expected = signQuoteAccessToken(id);
    const a = Buffer.from(raw, 'hex');
    const b = Buffer.from(expected, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function buildQuoteShareUrls(quote, requestOrigin = '') {
  const id = String(quote?.id || '').trim();
  const sig = signQuoteAccessToken(id);
  const configuredBase = String(config.publicBaseUrl || 'https://www.gurujitravel.online').replace(/\/+$/, '');
  const origin = String(requestOrigin || '').replace(/\/+$/, '');
  // Always use canonical HTTPS domain unless caller is explicitly running on local dev
  const base =
    origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
      ? origin
      : /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(configuredBase)
        ? 'https://www.gurujitravel.online'
        : configuredBase;

  const encodedId = encodeURIComponent(id);
  return {
    sig,
    shareUrl: `${base}/api/quotes/${encodedId}/public?sig=${sig}`,
    pdfUrl: `${base}/api/quotes/${encodedId}/pdf?sig=${sig}`,
    acceptUrl: `${base}/api/quotes/${encodedId}/public-accept?sig=${sig}`,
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

function pdfEscape(str) {
  return String(str || '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function getSafeClientOptions(quote) {
  const opts = Array.isArray(quote?.options_json) ? quote.options_json : [];
  const pax = Math.max(1, Number(quote?.passengers || 1));
  const defaultCurrency = String(quote?.currency || 'CAD').toUpperCase();
  // Strictly strip netFare & margin — never expose agency cost/profit to clients
  return opts.map((o, idx) => {
    const sellPrice = Number(o?.sellPrice || 0);
    return {
      index: idx,
      airline: String(o?.airline || `Option ${idx + 1}`).trim(),
      flightNumber: String(o?.flightNumber || '').trim(),
      stopsLabel: String(o?.stopsLabel || 'Check stops').trim(),
      duration: String(o?.duration || '').trim(),
      baggage: String(o?.baggage || 'Confirm baggage').trim(),
      currency: String(o?.currency || defaultCurrency).toUpperCase(),
      sellPrice,
      totalPrice: Number((sellPrice * pax).toFixed(2)),
      notes: String(o?.notes || '').trim(),
    };
  });
}

/**
 * Pure-Node zero-dependency PDF 1.4 generator for Guruji Travel client flight/service quotes.
 * Branded in Midnight Navy (#0B1D3A), Champagne Gold (#C8A24A), and Warm Ivory (#FAF7F2).
 */
export function buildQuotePdfBuffer(quote) {
  const agencyName = config.agencyName || 'Guruji Travel';
  const waDisplay = config.customerWhatsAppDisplay || '+1 587-306-2221';
  const pax = Math.max(1, Number(quote?.passengers || 1));
  const currency = String(quote?.currency || 'CAD').toUpperCase();
  const options = getSafeClientOptions(quote);
  const lowestPrice = options.length ? Math.min(...options.map((o) => o.sellPrice)) : null;

  const cmds = [];
  const text = (x, y, size, str, bold = false, rgb = '0.07 0.11 0.18') => {
    cmds.push(`${rgb} rg BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td (${pdfEscape(str)}) Tj ET`);
  };
  const rect = (x, y, w, h, rgb) => {
    cmds.push(`${rgb} rg ${x} ${y} ${w} ${h} re f`);
  };
  const strokeRect = (x, y, w, h, rgb = '0.84 0.80 0.72', lw = 0.8) => {
    cmds.push(`${rgb} RG ${lw} w ${x} ${y} ${w} ${h} re S`);
  };
  const line = (x1, y1, x2, y2, rgb = '0.84 0.80 0.72', lw = 0.8) => {
    cmds.push(`${rgb} RG ${lw} w ${x1} ${y1} m ${x2} ${y2} l S`);
  };

  // Warm Ivory Page Canvas
  rect(0, 0, 612, 792, '0.98 0.97 0.95');

  // Midnight Navy Header Banner + Champagne Gold Accent Strip
  rect(0, 706, 612, 86, '0.04 0.11 0.23');
  rect(0, 702, 612, 4, '0.78 0.64 0.29');
  text(40, 756, 22, agencyName.toUpperCase(), true, '1 1 1');
  text(40, 736, 9.5, `Canada's Trusted Travel & Visa Experts  |  WhatsApp: ${waDisplay}`, false, '0.89 0.82 0.65');
  text(448, 756, 17, 'TRAVEL QUOTE', true, '0.78 0.64 0.29');
  text(448, 736, 10, `Ref: ${quote?.quote_ref || 'DRAFT'}`, false, '1 1 1');

  // Prepared For & Trip Summary Card
  rect(40, 612, 532, 74, '1 1 1');
  strokeRect(40, 612, 532, 74, '0.87 0.83 0.75', 0.9);
  text(54, 668, 8.5, 'PREPARED FOR', true, '0.62 0.48 0.18');
  text(54, 650, 14, String(quote?.client_name || 'Valued Traveller').slice(0, 40), true, '0.04 0.11 0.23');
  if (quote?.phone) {
    text(54, 632, 9.5, `Phone: ${quote.phone}`, false, '0.32 0.36 0.42');
  }
  text(54, 619, 9, `Status: ${quote?.status || 'Draft'}${quote?.valid_until ? `  |  Valid until: ${String(quote.valid_until).slice(0, 10)}` : ''}`, false, '0.40 0.44 0.50');

  const route = [quote?.origin_city, quote?.destination].filter(Boolean).join(' -> ') || 'Custom Itinerary';
  const dates = quote?.travel_date
    ? `${quote.travel_date}${quote.return_date ? ` to ${quote.return_date}` : ' (One Way)'}`
    : 'Flexible / TBD';
  text(315, 668, 8.5, 'TRIP SUMMARY', true, '0.62 0.48 0.18');
  text(315, 651, 11.5, route.slice(0, 38), true, '0.04 0.11 0.23');
  text(315, 634, 9.5, `Dates: ${dates.slice(0, 38)}`, false, '0.26 0.30 0.36');
  text(315, 620, 9.5, `Service: ${quote?.service_type || 'Flight'}  |  Travellers: ${pax}`, false, '0.26 0.30 0.36');

  // Section Heading
  text(40, 588, 10.5, `COMPARED OPTIONS (${options.length})`, true, '0.04 0.11 0.23');
  line(40, 582, 572, 582, '0.78 0.64 0.29', 1.2);

  // Option Cards
  let yTop = 568;
  if (options.length === 0) {
    rect(40, yTop - 52, 532, 52, '1 1 1');
    strokeRect(40, yTop - 52, 532, 52);
    text(56, yTop - 30, 10, 'Live GDS options are being prepared by our team. Check back shortly or WhatsApp us.', false, '0.35 0.40 0.46');
    yTop -= 68;
  } else {
    for (const opt of options.slice(0, 6)) {
      const cardH = 68;
      const isLowest = lowestPrice !== null && opt.sellPrice === lowestPrice && options.length > 1;
      const isSelected = quote?.selected_option_index === opt.index && quote?.status === 'Accepted';
      const yBottom = yTop - cardH;
      if (yBottom < 105) break;

      rect(40, yBottom, 532, cardH, isSelected ? '0.93 0.98 0.95' : '1 1 1');
      strokeRect(40, yBottom, 532, cardH, isSelected ? '0.16 0.62 0.39' : isLowest ? '0.78 0.64 0.29' : '0.86 0.83 0.76', isSelected || isLowest ? 1.4 : 0.8);
      if (isSelected || isLowest) {
        rect(40, yBottom, 5, cardH, isSelected ? '0.16 0.62 0.39' : '0.78 0.64 0.29');
      }

      const labelTag = isSelected ? '  [SELECTED]' : isLowest ? '  [BEST VALUE]' : '';
      const heading = `Option ${opt.index + 1}: ${opt.airline}${opt.flightNumber ? ` (${opt.flightNumber})` : ''}${labelTag}`;
      text(56, yTop - 21, 11.5, heading.slice(0, 56), true, '0.04 0.11 0.23');

      const detail = [opt.stopsLabel, opt.duration, opt.baggage].filter(Boolean).join('  |  ');
      text(56, yTop - 38, 9.2, detail.slice(0, 66), false, '0.28 0.33 0.40');
      if (opt.notes) {
        text(56, yTop - 54, 8.5, `Note: ${opt.notes.slice(0, 68)}`, false, '0.45 0.49 0.55');
      }

      // Right-aligned price column
      text(438, yTop - 24, 14, `${opt.currency} $${opt.sellPrice.toFixed(2)}`, true, '0.04 0.11 0.23');
      text(438, yTop - 38, 8.5, 'per traveller', false, '0.42 0.46 0.52');
      if (pax > 1) {
        text(438, yTop - 53, 9, `Total (${pax} pax): $${opt.totalPrice.toFixed(2)}`, true, '0.62 0.48 0.18');
      }

      yTop = yBottom - 10;
    }
  }

  // Notes (only client-facing if not internal auto-draft text)
  const rawNotes = String(quote?.notes || '').trim();
  if (rawNotes && !rawNotes.startsWith('Auto-created from completed WhatsApp enquiry flow') && yTop > 130) {
    text(40, yTop - 10, 9, 'ADDITIONAL NOTES', true, '0.62 0.48 0.18');
    text(40, yTop - 24, 9, rawNotes.replace(/\s+/g, ' ').slice(0, 96), false, '0.30 0.35 0.42');
  }

  // Footer
  line(40, 74, 572, 74, '0.78 0.64 0.29', 0.8);
  text(40, 57, 8.3, 'Fares and seat availability are live and subject to airline inventory until ticketed.', false, '0.38 0.42 0.48');
  text(40, 44, 8.3, `To lock your option or ask questions, WhatsApp ${waDisplay}  |  https://www.gurujitravel.online`, true, '0.04 0.11 0.23');

  const streamContent = cmds.join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
    `6 0 obj << /Length ${Buffer.byteLength(streamContent, 'utf8')} >> stream\n${streamContent}\nendstream endobj`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj + '\n';
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf, 'utf8');
}

/**
 * Branded, mobile-friendly public HTML comparison page with 1-click "Hold This Option" and PDF download.
 */
export function renderQuotePublicHtml(quote, { pdfUrl, acceptUrl, acceptedBanner = false, errorBanner = '' } = {}) {
  const agencyName = config.agencyName || 'Guruji Travel';
  const waDisplay = config.customerWhatsAppDisplay || '+1 587-306-2221';
  const waDigits = waDisplay.replace(/\D/g, '') || '15873062221';
  const pax = Math.max(1, Number(quote?.passengers || 1));
  const options = getSafeClientOptions(quote);
  const lowestPrice = options.length ? Math.min(...options.map((o) => o.sellPrice)) : null;
  const isAccepted = quote?.status === 'Accepted';
  const route = [quote?.origin_city, quote?.destination].filter(Boolean).join(' → ') || 'Custom Itinerary';
  const dates = quote?.travel_date
    ? `${quote.travel_date}${quote.return_date ? ` → ${quote.return_date}` : ' (One Way)'}`
    : 'Flexible / TBD';

  const cardsHtml = options.length === 0
    ? `<div class="empty-card">Our travel specialists are finalizing your live GDS options. Message us anytime on WhatsApp for an instant update.</div>`
    : options.map((opt) => {
        const isLowest = lowestPrice !== null && opt.sellPrice === lowestPrice && options.length > 1;
        const isChosen = isAccepted && quote?.selected_option_index === opt.index;
        const waText = encodeURIComponent(
          `Namaste Guruji Travel! Regarding quote ${quote.quote_ref}, I have a question about Option ${opt.index + 1} (${opt.airline} - ${opt.currency} $${opt.sellPrice.toFixed(2)}/pax).`
        );
        return `
          <div class="option-card ${isChosen ? 'chosen' : isLowest ? 'best' : ''}">
            <div class="option-head">
              <div>
                <div class="option-eyebrow">
                  Option ${opt.index + 1}
                  ${isChosen ? '<span class="pill pill-green">Selected</span>' : isLowest ? '<span class="pill pill-gold">Best Value</span>' : ''}
                </div>
                <h2 class="airline">${escapeHtml(opt.airline)}${opt.flightNumber ? ` <span class="flight-no">${escapeHtml(opt.flightNumber)}</span>` : ''}</h2>
              </div>
              <div class="price-box">
                <div class="price">${escapeHtml(opt.currency)} $${opt.sellPrice.toFixed(2)}</div>
                <div class="per-pax">per traveller</div>
                ${pax > 1 ? `<div class="total">Total (${pax}): $${opt.totalPrice.toFixed(2)}</div>` : ''}
              </div>
            </div>
            <div class="meta-row">
              <span>${escapeHtml(opt.stopsLabel)}</span>
              ${opt.duration ? `<span>• ${escapeHtml(opt.duration)}</span>` : ''}
              ${opt.baggage ? `<span>• ${escapeHtml(opt.baggage)}</span>` : ''}
            </div>
            ${opt.notes ? `<p class="opt-note">${escapeHtml(opt.notes)}</p>` : ''}
            <div class="actions">
              ${
                isChosen
                  ? `<div class="chosen-banner">Seat hold requested — our team has been alerted!</div>`
                  : isAccepted
                    ? `<div class="muted-note">Another option was selected for this quote.</div>`
                    : `<form method="POST" action="${escapeHtml(acceptUrl)}">
                         <input type="hidden" name="optionIndex" value="${opt.index}" />
                         <button type="submit" class="btn-primary">Hold Option ${opt.index + 1}</button>
                       </form>`
              }
              <a class="btn-secondary" href="https://wa.me/${waDigits}?text=${waText}" target="_blank" rel="noopener">Ask on WhatsApp</a>
            </div>
          </div>`;
      }).join('\n');

  const rawNotes = String(quote?.notes || '').trim();
  const publicNotes = rawNotes && !rawNotes.startsWith('Auto-created from completed WhatsApp enquiry flow') ? rawNotes : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(agencyName)} Quote ${escapeHtml(quote?.quote_ref || '')}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #FAF7F2; color: #0B1D3A; line-height: 1.5; }
    .hero { background: #0B1D3A; color: #fff; border-bottom: 4px solid #C8A24A; padding: 28px 20px; }
    .wrap { max-width: 920px; margin: 0 auto; }
    .hero-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 16px; }
    .brand { font-size: 22px; font-weight: 800; letter-spacing: 0.04em; }
    .tagline { font-size: 13px; color: #E6D3A3; margin-top: 2px; }
    .ref-badge { background: rgba(200,162,74,0.18); border: 1px solid #C8A24A; color: #F5E6BF; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; }
    .summary { background: #fff; border: 1px solid #E5DCCB; border-radius: 16px; padding: 20px; margin-top: -14px; display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 14px; box-shadow: 0 8px 24px rgba(11,29,58,0.06); }
    .label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #9C7829; }
    .val { font-size: 15px; font-weight: 600; margin-top: 2px; color: #0B1D3A; }
    .toolbar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin: 22px 0 12px; }
    .section-title { font-size: 14px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; }
    .banner-ok { background: #E9F7EF; border: 1px solid #2E9B63; color: #165B38; border-radius: 12px; padding: 14px 16px; margin-top: 18px; font-size: 14px; font-weight: 600; }
    .banner-err { background: #FDECEA; border: 1px solid #D9534F; color: #8A1F1D; border-radius: 12px; padding: 14px 16px; margin-top: 18px; font-size: 14px; }
    .option-card { background: #fff; border: 1px solid #E5DCCB; border-radius: 16px; padding: 20px; margin-bottom: 14px; box-shadow: 0 4px 16px rgba(11,29,58,0.04); }
    .option-card.best { border: 2px solid #C8A24A; }
    .option-card.chosen { border: 2px solid #2E9B63; background: #F4FBF7; }
    .option-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; align-items: flex-start; }
    .option-eyebrow { font-size: 12px; font-weight: 700; color: #5B6779; display: flex; align-items: center; gap: 8px; }
    .pill { font-size: 10.5px; padding: 2px 8px; border-radius: 999px; text-transform: uppercase; letter-spacing: 0.04em; }
    .pill-gold { background: #FBF3DE; color: #8A6819; border: 1px solid #C8A24A; }
    .pill-green { background: #E3F5EB; color: #165B38; border: 1px solid #2E9B63; }
    .airline { margin: 4px 0 0; font-size: 20px; color: #0B1D3A; }
    .flight-no { font-size: 14px; font-weight: 500; color: #5B6779; }
    .price-box { text-align: right; }
    .price { font-size: 24px; font-weight: 800; color: #0B1D3A; }
    .per-pax { font-size: 12px; color: #5B6779; }
    .total { font-size: 13px; font-weight: 700; color: #9C7829; margin-top: 2px; }
    .meta-row { margin-top: 12px; display: flex; flex-wrap: wrap; gap: 8px; font-size: 13.5px; color: #334155; }
    .opt-note { margin: 10px 0 0; font-size: 13px; color: #475569; background: #FAF7F2; padding: 8px 12px; border-radius: 8px; }
    .actions { margin-top: 16px; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .btn-primary { background: #0B1D3A; color: #fff; border: none; border-radius: 10px; padding: 11px 18px; font-size: 13.5px; font-weight: 700; cursor: pointer; text-decoration: none; display: inline-block; }
    .btn-primary:hover { background: #14305B; }
    .btn-secondary { background: #fff; color: #0B1D3A; border: 1px solid #C8A24A; border-radius: 10px; padding: 10px 16px; font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none; display: inline-block; }
    .btn-secondary:hover { background: #FBF3DE; }
    .chosen-banner { font-size: 13.5px; font-weight: 700; color: #165B38; }
    .muted-note { font-size: 12.5px; color: #64748B; }
    .empty-card { background: #fff; border: 1px solid #E5DCCB; border-radius: 14px; padding: 24px; text-align: center; color: #475569; }
    .notes-box { background: #fff; border: 1px solid #E5DCCB; border-radius: 12px; padding: 14px 16px; font-size: 13.5px; color: #334155; margin-top: 14px; }
    footer { text-align: center; padding: 26px 16px 36px; font-size: 12.5px; color: #5B6779; }
    @media (max-width: 600px) { .price-box { text-align: left; } }
  </style>
</head>
<body>
  <header class="hero">
    <div class="wrap hero-top">
      <div>
        <div class="brand">${escapeHtml(agencyName.toUpperCase())}</div>
        <div class="tagline">Canada's Trusted India-Canada Travel &amp; Visa Experts • WhatsApp ${escapeHtml(waDisplay)}</div>
      </div>
      <div class="ref-badge">Quote ${escapeHtml(quote?.quote_ref || '')}</div>
    </div>
  </header>

  <main class="wrap" style="padding: 0 16px;">
    <section class="summary">
      <div><div class="label">Prepared For</div><div class="val">${escapeHtml(quote?.client_name || 'Valued Client')}</div></div>
      <div><div class="label">Route</div><div class="val">${escapeHtml(route)}</div></div>
      <div><div class="label">Dates</div><div class="val">${escapeHtml(dates)}</div></div>
      <div><div class="label">Travellers</div><div class="val">${pax} • ${escapeHtml(quote?.service_type || 'Flight')}</div></div>
    </section>

    ${acceptedBanner || isAccepted ? `<div class="banner-ok">Thank you! Option ${(Number(quote?.selected_option_index ?? 0)) + 1} is locked in as your preferred choice. Our team has been notified on WhatsApp to confirm seat availability &amp; next steps.</div>` : ''}
    ${errorBanner ? `<div class="banner-err">${escapeHtml(errorBanner)}</div>` : ''}

    <div class="toolbar">
      <div class="section-title">Compared Options (${options.length})</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <a class="btn-secondary" href="${escapeHtml(pdfUrl)}" target="_blank" rel="noopener">Download PDF</a>
        <a class="btn-secondary" href="https://wa.me/${waDigits}" target="_blank" rel="noopener">WhatsApp Desk</a>
      </div>
    </div>

    ${cardsHtml}

    ${publicNotes ? `<div class="notes-box"><div class="label" style="margin-bottom:4px;">Notes</div>${escapeHtml(publicNotes)}</div>` : ''}
  </main>

  <footer>
    Fares are live and subject to airline seat availability until ticketed.${quote?.valid_until ? ` Valid until ${escapeHtml(String(quote.valid_until).slice(0, 10))}.` : ''}<br/>
    © ${new Date().getFullYear()} ${escapeHtml(agencyName)} • <a href="https://www.gurujitravel.online" style="color:#0B1D3A;">www.gurujitravel.online</a>
  </footer>
</body>
</html>`;
}
