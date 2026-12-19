/**
 * Download route for documents generated from chat.
 *
 * Files live in the database (not on disk): the free Render instance has an
 * ephemeral filesystem, so anything written to disk would vanish on the next
 * deploy or restart. A row is readable only by the user who generated it.
 */
import express from 'express';
import { requireAuth } from '../auth.js';
import { getStore } from '../store/index.js';

const router = express.Router();

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** RFC 5987 value for the download name; the ASCII name stays the fallback. */
const encodedName = (name) => encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

router.get(
  '/pdf/:id',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    const doc = await store.getPdfDoc(String(req.params.id || ''), req.user.id);
    if (!doc) return res.status(404).json({ error: 'not_found', message: 'الملف غير موجود' });

    const data = doc.data;
    if (!data || !data.length) return res.status(404).json({ error: 'not_found', message: 'الملف غير موجود' });

    const name = doc.filename || 'zaya.pdf';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(data.length));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodedName(name)}`
    );
    res.setHeader('Cache-Control', 'private, max-age=0, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(data);
  })
);

export default router;
