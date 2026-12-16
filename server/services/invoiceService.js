import crypto from 'crypto';
import { config, isWhatsAppConfigured } from '../config.js';
import { supabase } from '../supabaseClient.js';
import { executeGmailAction } from './googleWorkspace.js';

// In-memory fallback so PDF downloads work even before invoices SQL table is run
const memoryInvoices = new Map();

function pdfEscape(str) {
  return String(str || '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Pure-Node zero-dependency PDF 1.4 generator for Guruji Travel basic (or custom-labeled) invoices.
 * Works identically on Vercel Serverless & local Node without external fonts or native binaries.
 */
export function buildInvoicePdfBuffer(invoice) {
  const agencyName = invoice.agencyName || config.agencyName || 'Guruji Travel';
  const currency = invoice.currency || config.agencyCurrency || 'CAD';
  const items = Array.isArray(invoice.items_json) ? invoice.items_json : [];

  const cmds = [];
  const text = (x, y, size, str, bold = false, rgb = '0.1 0.12 0.14') => {
    cmds.push(`${rgb} rg BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td (${pdfEscape(str)}) Tj ET`);
  };
  const rect = (x, y, w, h, rgb) => {
    cmds.push(`${rgb} rg ${x} ${y} ${w} ${h} re f`);
  };
  const line = (x1, y1, x2, y2, rgb = '0.85 0.87 0.89') => {
    cmds.push(`${rgb} RG 0.8 w ${x1} ${y1} m ${x2} ${y2} l S`);
  };

  // Top Header Banner (Deep Emerald)
  rect(0, 710, 612, 82, '0.03 0.22 0.14');
  text(42, 756, 22, agencyName.toUpperCase(), true, '1 1 1');
  text(42, 735, 10, `Canada Travel & Visa Services  |  WhatsApp: ${config.customerWhatsAppDisplay}`, false, '0.75 0.94 0.82');
  text(455, 756, 20, 'INVOICE', true, '0.68 0.96 0.56');
  text(455, 737, 10, `#${invoice.invoice_number}`, false, '1 1 1');

  // Invoice Meta & Bill To
  text(42, 680, 10, 'BILL TO', true, '0.03 0.35 0.22');
  text(42, 663, 13, invoice.client_name || 'Valued Client', true);
  let billY = 647;
  if (invoice.client_email) {
    text(42, billY, 10, `Email: ${invoice.client_email}`, false, '0.32 0.36 0.4');
    billY -= 14;
  }
  if (invoice.client_phone) {
    text(42, billY, 10, `Phone: ${invoice.client_phone}`, false, '0.32 0.36 0.4');
  }

  const issueDate = invoice.created_at
    ? new Date(invoice.created_at).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  text(390, 680, 10, 'INVOICE DETAILS', true, '0.03 0.35 0.22');
  text(390, 663, 10, `Issue Date:  ${issueDate}`);
  text(390, 648, 10, `Due Date:    ${invoice.due_date || issueDate}`);
  text(390, 633, 10, `Currency:    ${currency}`);
  text(390, 618, 10, `Status:      ${invoice.status || 'Issued'}`);

  // Table Header
  const tableTop = 582;
  rect(42, tableTop, 528, 24, '0.94 0.96 0.95');
  text(52, tableTop + 8, 9.5, 'DESCRIPTION', true, '0.12 0.18 0.15');
  text(355, tableTop + 8, 9.5, 'QTY', true, '0.12 0.18 0.15');
  text(410, tableTop + 8, 9.5, 'RATE', true, '0.12 0.18 0.15');
  text(490, tableTop + 8, 9.5, 'AMOUNT', true, '0.12 0.18 0.15');

  let rowY = tableTop - 22;
  for (const item of items.slice(0, 12)) {
    const desc = String(item.description || 'Travel Service').slice(0, 56);
    const qty = Number(item.quantity || 1);
    const rate = Number(item.unit_price ?? item.amount ?? 0);
    const amt = Number(item.amount ?? qty * rate);
    text(52, rowY, 10, desc);
    text(358, rowY, 10, String(qty));
    text(410, rowY, 10, `${currency} ${rate.toFixed(2)}`);
    text(490, rowY, 10, `${currency} ${amt.toFixed(2)}`, true);
    line(42, rowY - 8, 570, rowY - 8);
    rowY -= 26;
  }

  // Totals Box
  const totY = Math.max(rowY - 12, 180);
  text(390, totY, 10, 'Subtotal:', false, '0.32 0.36 0.4');
  text(490, totY, 10, `${currency} ${Number(invoice.subtotal || 0).toFixed(2)}`);
  text(390, totY - 18, 10, `Tax (${Number(invoice.tax_rate || 0)}%):`, false, '0.32 0.36 0.4');
  text(490, totY - 18, 10, `${currency} ${Number(invoice.tax_amount || 0).toFixed(2)}`);

  rect(382, totY - 52, 188, 26, '0.03 0.22 0.14');
  text(392, totY - 43, 11, 'TOTAL DUE:', true, '1 1 1');
  text(484, totY - 43, 11, `${currency} ${Number(invoice.total_amount || 0).toFixed(2)}`, true, '0.68 0.96 0.56');

  // Notes & Footer
  if (invoice.notes) {
    text(42, totY - 82, 9.5, 'NOTES / PAYMENT INSTRUCTIONS', true, '0.03 0.35 0.22');
    text(42, totY - 98, 9.5, String(invoice.notes).slice(0, 95), false, '0.3 0.34 0.38');
  }

  line(42, 72, 570, 72);
  text(
    42,
    54,
    8.5,
    `Thank you for choosing ${agencyName}! Questions? WhatsApp ${config.customerWhatsAppDisplay} | https://www.gurujitravel.online`,
    false,
    '0.42 0.46 0.5'
  );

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

export async function createInvoice({
  clientName,
  clientEmail = '',
  clientPhone = '',
  currency = config.agencyCurrency || 'CAD',
  items = [],
  taxRate = 0,
  dueDate = '',
  notes = 'Thank you for booking with Guruji Travel. Please contact us on WhatsApp for payment confirmation.',
  templateName = 'basic',
}) {
  if (!clientName) throw new Error('clientName is required to generate an invoice.');
  const normalizedItems = (Array.isArray(items) && items.length > 0
    ? items
    : [{ description: 'Travel Booking Service', quantity: 1, unit_price: 0, amount: 0 }]
  ).map((it) => {
    const qty = Number(it.quantity || 1);
    const unit = Number(it.unit_price ?? it.amount ?? 0);
    const amount = Number((it.amount ?? qty * unit).toFixed(2));
    return { description: String(it.description || 'Travel Service'), quantity: qty, unit_price: unit, amount };
  });

  const subtotal = Number(normalizedItems.reduce((s, i) => s + i.amount, 0).toFixed(2));
  const rate = Number(taxRate || 0);
  const taxAmount = Number(((subtotal * rate) / 100).toFixed(2));
  const totalAmount = Number((subtotal + taxAmount).toFixed(2));
  const invoiceNumber = `GT-INV-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`;
  const id = crypto.randomUUID();

  const record = {
    id,
    invoice_number: invoiceNumber,
    client_name: clientName,
    client_email: clientEmail || null,
    client_phone: clientPhone || null,
    currency: currency || 'CAD',
    items_json: normalizedItems,
    subtotal,
    tax_rate: rate,
    tax_amount: taxAmount,
    total_amount: totalAmount,
    due_date: dueDate || new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10),
    notes,
    template_name: templateName || 'basic',
    status: 'Issued',
    sent_via: [],
    created_at: new Date().toISOString(),
  };

  memoryInvoices.set(id, record);

  if (supabase) {
    const { data, error } = await supabase.from('invoices').insert(record).select('*').single();
    if (!error && data) {
      memoryInvoices.set(data.id, data);
      return {
        ...data,
        pdfPath: `/api/invoices/${data.id}/pdf`,
        pdfUrl: `${config.publicBaseUrl}/api/invoices/${data.id}/pdf`,
      };
    }
  }

  return {
    ...record,
    pdfPath: `/api/invoices/${id}/pdf`,
    pdfUrl: `${config.publicBaseUrl}/api/invoices/${id}/pdf`,
  };
}

export async function getInvoiceById(id) {
  if (memoryInvoices.has(id)) return memoryInvoices.get(id);
  if (supabase) {
    const { data } = await supabase.from('invoices').select('*').eq('id', id).maybeSingle();
    if (data) return data;
  }
  return null;
}

export async function listInvoices(limit = 25) {
  if (supabase) {
    const { data, error } = await supabase
      .from('invoices')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (!error && data) return data;
  }
  return Array.from(memoryInvoices.values()).slice(0, limit);
}

export async function sendInvoice({ invoiceId, channels = ['email'], email = '', phone = '', accountEmail = '' }) {
  const invoice = await getInvoiceById(invoiceId);
  if (!invoice) throw new Error('Invoice not found.');

  const pdfBuffer = buildInvoicePdfBuffer(invoice);
  const pdfUrl = `${config.publicBaseUrl}/api/invoices/${invoice.id}/pdf`;
  const targetEmail = email || invoice.client_email || '';
  const targetPhone = (phone || invoice.client_phone || '').replace(/[^\d+]/g, '');
  const results = {};
  const sentVia = Array.isArray(invoice.sent_via) ? [...invoice.sent_via] : [];

  if (channels.includes('email')) {
    if (!targetEmail) {
      results.email = { sent: false, error: 'Client email address is missing.' };
    } else {
      try {
        const res = await executeGmailAction({
          accountEmail,
          action: 'send',
          to: targetEmail,
          subject: `Invoice ${invoice.invoice_number} — ${config.agencyName}`,
          body: `Hello ${invoice.client_name},\n\nPlease find attached your PDF invoice #${invoice.invoice_number} for ${invoice.currency} $${Number(invoice.total_amount).toFixed(2)}.\n\nYou can also download it here: ${pdfUrl}\n\nThank you,\n${config.agencyName}\nWhatsApp: ${config.customerWhatsAppDisplay}`,
          attachment: {
            filename: `${invoice.invoice_number}.pdf`,
            mimeType: 'application/pdf',
            base64: pdfBuffer.toString('base64'),
          },
        });
        results.email = { sent: true, to: targetEmail, messageId: res.id };
        if (!sentVia.includes('email')) sentVia.push('email');
      } catch (err) {
        results.email = { sent: false, error: err.message };
      }
    }
  }

  if (channels.includes('whatsapp')) {
    const digits = targetPhone.replace(/\D/g, '');
    const waText = `Hello ${invoice.client_name}! Here is your ${config.agencyName} invoice #${invoice.invoice_number} for ${invoice.currency} $${Number(invoice.total_amount).toFixed(2)}. Download PDF: ${pdfUrl}`;
    const waShareUrl = digits
      ? `https://wa.me/${digits}?text=${encodeURIComponent(waText)}`
      : `https://wa.me/?text=${encodeURIComponent(waText)}`;

    if (isWhatsAppConfigured && digits) {
      try {
        const version = config.metaGraphApiVersion || 'v27.0';
        const waRes = await fetch(
          `https://graph.facebook.com/${version}/${config.whatsappPhoneNumberId}/messages`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${config.whatsappToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: digits,
              type: 'document',
              document: {
                link: pdfUrl,
                filename: `${invoice.invoice_number}.pdf`,
                caption: waText,
              },
            }),
          }
        );
        const waJson = await waRes.json().catch(() => ({}));
        if (waRes.ok) {
          results.whatsapp = { sent: true, to: targetPhone, messageId: waJson?.messages?.[0]?.id, waShareUrl };
          if (!sentVia.includes('whatsapp')) sentVia.push('whatsapp');
        } else {
          results.whatsapp = {
            sent: false,
            error: waJson?.error?.message || 'WhatsApp Cloud API send failed',
            waShareUrl,
          };
        }
      } catch (err) {
        results.whatsapp = { sent: false, error: err.message, waShareUrl };
      }
    } else {
      results.whatsapp = {
        sent: false,
        status: 'ready_link',
        message: 'WhatsApp Cloud API is not enabled yet — use the 1-click WhatsApp link below with the PDF URL.',
        waShareUrl,
      };
    }
  }

  if (supabase && sentVia.length > 0) {
    try {
      await supabase
        .from('invoices')
        .update({ sent_via: sentVia, status: 'Sent', updated_at: new Date().toISOString() })
        .eq('id', invoice.id);
    } catch {
      // Non-blocking
    }
  }

  return { invoiceId: invoice.id, invoiceNumber: invoice.invoice_number, pdfUrl, results };
}
