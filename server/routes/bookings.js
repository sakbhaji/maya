import express from 'express';
import { db, supabase } from '../supabaseClient.js';

const router = express.Router();

// GET /api/bookings/attribution — Real Enquiries -> Quoted -> Actual Bookings -> Revenue & Profit by Source & Campaign
router.get('/attribution', async (_req, res) => {
  try {
    if (!supabase) {
      return res.json({ ok: true, bySource: [], byCampaign: [], totals: { leads: 0, quoted: 0, bookings: 0, revenueCad: 0, profitCad: 0, conversionPct: 0 } });
    }
    const [{ data: leads }, { data: bookings }] = await Promise.all([
      supabase.from('leads').select('id, source, status, campaign_id, ad_id').limit(1000),
      supabase.from('bookings').select('id, lead_source, amount_cad, profit_cad, booking_status, payment_status, campaign_id, ad_id').neq('booking_status', 'Cancelled').limit(1000),
    ]);

    const sourceMap = new Map();
    const ensure = (map, key) => {
      if (!map.has(key)) map.set(key, { key, leads: 0, quoted: 0, bookings: 0, revenueCad: 0, profitCad: 0 });
      return map.get(key);
    };

    for (const l of leads || []) {
      const s = ensure(sourceMap, l.source || 'Unknown');
      s.leads += 1;
      if (['Quoted', 'Converted'].includes(l.status)) s.quoted += 1;
    }

    const campaignMap = new Map();
    for (const l of leads || []) {
      if (!l.campaign_id) continue;
      const c = ensure(campaignMap, l.campaign_id);
      c.leads += 1;
      if (['Quoted', 'Converted'].includes(l.status)) c.quoted += 1;
    }

    let totalRevenue = 0;
    let totalProfit = 0;
    let totalBookings = 0;
    for (const b of bookings || []) {
      const amt = Number(b.amount_cad || 0);
      const prof = Number(b.profit_cad || 0);
      totalBookings += 1;
      totalRevenue += amt;
      totalProfit += prof;

      const s = ensure(sourceMap, b.lead_source || 'Unknown');
      s.bookings += 1;
      s.revenueCad = Number((s.revenueCad + amt).toFixed(2));
      s.profitCad = Number((s.profitCad + prof).toFixed(2));

      if (b.campaign_id) {
        const c = ensure(campaignMap, b.campaign_id);
        c.bookings += 1;
        c.revenueCad = Number((c.revenueCad + amt).toFixed(2));
        c.profitCad = Number((c.profitCad + prof).toFixed(2));
      }
    }

    const finalize = (map) =>
      Array.from(map.values())
        .map((r) => ({
          ...r,
          conversionPct: r.leads > 0 ? Number(((r.bookings / r.leads) * 100).toFixed(1)) : 0,
        }))
        .sort((a, b) => b.revenueCad - a.revenueCad || b.bookings - a.bookings || b.leads - a.leads);

    const totalLeads = (leads || []).length;
    return res.json({
      ok: true,
      bySource: finalize(sourceMap),
      byCampaign: finalize(campaignMap),
      totals: {
        leads: totalLeads,
        quoted: (leads || []).filter((l) => ['Quoted', 'Converted'].includes(l.status)).length,
        bookings: totalBookings,
        revenueCad: Number(totalRevenue.toFixed(2)),
        profitCad: Number(totalProfit.toFixed(2)),
        conversionPct: totalLeads > 0 ? Number(((totalBookings / totalLeads) * 100).toFixed(1)) : 0,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/', async (req, res) => {
  try {
    const rows = await db.listBookings(req.query);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', async (req, res) => {
  try {
    if (!req.body.client_name || !req.body.destination) {
      return res.status(400).json({ error: 'client_name and destination are required' });
    }
    const created = await db.createBooking(req.body);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const updated = await db.updateBooking(req.params.id, req.body);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const result = await db.deleteBooking(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
