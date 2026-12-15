import express from 'express';
import {
  buildInvoicePdfBuffer,
  createInvoice,
  getInvoiceById,
  listInvoices,
  sendInvoice,
} from '../services/invoiceService.js';

const router = express.Router();

router.get('/', async (_req, res) => {
  try {
    const invoices = await listInvoices(30);
    res.json({ invoices });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/generate', async (req, res) => {
  try {
    const invoice = await createInvoice(req.body || {});
    res.status(201).json(invoice);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/:id/pdf', async (req, res) => {
  try {
    const invoice = await getInvoiceById(req.params.id);
    if (!invoice) return res.status(404).send('Invoice not found');
    const pdfBuffer = buildInvoicePdfBuffer(invoice);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${invoice.invoice_number}.pdf"`);
    return res.send(pdfBuffer);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/:id/send', async (req, res) => {
  try {
    const result = await sendInvoice({ invoiceId: req.params.id, ...(req.body || {}) });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
