/**
 * Serving route for images generated in chat.
 * Same rules as the PDF route: stored in the database (Render's disk is
 * ephemeral), readable only by the user who asked for it.
 */
import express from 'express';
import { requireAuth } from '../auth.js';
import { getStore } from '../store/index.js';

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.get(
  '/image/:id',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    const doc = await store.getImageDoc(String(req.params.id || ''), req.user.id);
    if (!doc || !doc.data?.length) return res.status(404).json({ error: 'not_found', message: 'الصورة غير موجودة' });

    res.setHeader('Content-Type', doc.mime || 'image/jpeg');
    res.setHeader('Content-Length', String(doc.data.length));
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(doc.data);
  })
);

export default router;
