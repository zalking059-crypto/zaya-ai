/**
 * Uploading a file into a chat message.
 *
 * Two kinds are handled:
 *   - text-like files (txt, md, csv, json, code...): decoded on the server and
 *     passed to the model as text, so the assistant can answer about them;
 *   - images: stored as bytes and sent to the model as an inline image.
 * Anything else is refused with a clear message instead of being silently
 * ignored. Files are kept in the database and belong to one user.
 */
import express from 'express';
import { requireAuth } from '../auth.js';
import { getStore } from '../store/index.js';

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const MAX_FILE_BYTES = 6 * 1024 * 1024;
export const MAX_TEXT_CHARS = 12_000;

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const TEXT_EXT = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'yaml', 'yml', 'xml', 'html', 'css', 'js', 'mjs', 'cjs',
  'ts', 'jsx', 'tsx', 'py', 'rb', 'go', 'rs', 'java', 'c', 'h', 'cpp', 'cs', 'php', 'sh', 'sql', 'env',
  'log', 'ini', 'toml', 'srt', 'rtf',
]);

const extOf = (name) => String(name || '').split('.').pop().toLowerCase();

/** Which handling this file gets: 'image', 'text' or null (refused). */
export function fileKind(name, mime) {
  const type = String(mime || '').toLowerCase();
  if (IMAGE_TYPES.has(type)) return 'image';
  if (type.startsWith('text/')) return 'text';
  if (TEXT_EXT.has(extOf(name))) return 'text';
  return null;
}

router.post(
  '/upload',
  requireAuth,
  wrap(async (req, res) => {
    const { name, mime, data } = req.body || {};
    const fileName = String(name || 'file').slice(0, 120);
    if (!data || typeof data !== 'string') {
      return res.status(400).json({ error: 'validation', message: 'لم يتم إرسال أي ملف' });
    }

    let buffer;
    try {
      buffer = Buffer.from(data, 'base64');
    } catch {
      return res.status(400).json({ error: 'validation', message: 'الملف غير صالح' });
    }
    if (!buffer.length) return res.status(400).json({ error: 'validation', message: 'الملف فاضي' });
    if (buffer.length > MAX_FILE_BYTES) {
      return res.status(413).json({
        error: 'file_too_large',
        message: `الحد الأقصى ${Math.round(MAX_FILE_BYTES / (1024 * 1024))} ميجا للملف الواحد`,
      });
    }

    const kind = fileKind(fileName, mime);
    if (!kind) {
      return res.status(415).json({
        error: 'unsupported_type',
        message: 'النوع ده مش مدعوم. ارفع صورة (JPG/PNG/WebP) أو ملف نصي (TXT/MD/CSV/JSON/كود).',
      });
    }

    let textContent = null;
    if (kind === 'text') {
      textContent = buffer.toString('utf8').slice(0, MAX_TEXT_CHARS);
    }

    const store = await getStore();
    const row = await store.addChatFile({
      userId: req.user.id,
      name: fileName,
      mime: String(mime || (kind === 'image' ? 'image/jpeg' : 'text/plain')).slice(0, 80),
      kind,
      sizeBytes: buffer.length,
      textContent,
      data: buffer,
    });

    res.status(201).json({
      id: row.id,
      name: fileName,
      kind,
      sizeBytes: buffer.length,
      chars: textContent ? textContent.length : 0,
    });
  })
);

/** The bytes, for showing the image back in the conversation. */
router.get(
  '/upload/:id',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    const file = await store.getChatFile(String(req.params.id || ''), req.user.id);
    if (!file || !file.data?.length) return res.status(404).json({ error: 'not_found' });
    res.setHeader('Content-Type', file.mime || 'application/octet-stream');
    res.setHeader('Content-Length', String(file.data.length));
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(file.data);
  })
);

export default router;
