import express from 'express';
import { db } from '../supabaseClient.js';

const router = express.Router();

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
