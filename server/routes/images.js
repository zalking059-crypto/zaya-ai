/**
 * Serve stored images.
 *
 * Images are kept in the database as base64, not as a link to the provider, so
 * they survive restarts and never expire. Access is checked on every request:
 * the owner sees their own images, an admin can see any (the panel reviews
 * conversations), everyone else gets 404.
 */
import express from 'express';
import { requireAuth } from '../auth.js';
import { getStore } from '../store/index.js';

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.get(
  '/images/:id',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    const image = await store.getImage(req.params.id);
    if (!image) return res.status(404).json({ error: 'not_found' });
    if (image.user_id !== req.user.id && !req.user.is_admin) {
      return res.status(404).json({ error: 'not_found' });
    }

    const buffer = Buffer.from(image.bytes, 'base64');
    res.setHeader('Content-Type', image.mime || 'image/jpeg');
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(buffer);
  })
);

export default router;
