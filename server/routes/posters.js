import express from 'express';
import { getStoredPosterById, listStoredPosters } from '../services/posterStudio.js';

const router = express.Router();

router.get('/', async (_req, res) => {
  try {
    const posters = await listStoredPosters(20);
    return res.json({ ok: true, count: posters.length, posters });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const poster = await getStoredPosterById(req.params.id);
    if (!poster || !poster.base64Data) {
      return res.status(404).json({ ok: false, error: 'Poster not found' });
    }
    const buf = Buffer.from(poster.base64Data, 'base64');
    res.setHeader('Content-Type', poster.mimeType || 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Content-Length', buf.length);
    return res.status(200).send(buf);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
