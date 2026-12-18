import './env.js';
import express from 'express';
import path from 'node:path';
import { ROOT } from './env.js';
import { attachUser } from './auth.js';
import authRoutes from './routes/auth.js';
import conversationRoutes from './routes/conversations.js';
import chatRoutes from './routes/chat.js';

const app = express();
const PUBLIC_DIR = path.join(ROOT, 'public');

app.disable('x-powered-by');
app.set('trust proxy', 1);

/* ------------------------------------------------------- security headers */
app.use((req, res, next) => {
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data: blob:",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self'",
      "connect-src 'self'",
      "font-src 'self' data:",
      "manifest-src 'self'",
      "worker-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ')
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

/* ------------------------------------------------------------- middleware */
app.use(express.json({ limit: '1mb' }));

// Tiny cookie parser - avoids another dependency.
app.use((req, _res, next) => {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (!k) continue;
    try {
      cookies[k] = decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      cookies[k] = part.slice(idx + 1).trim();
    }
  }
  req.cookies = cookies;
  next();
});
app.use(attachUser);

/* ----------------------------------------------------------------- routes */
app.use('/api', authRoutes);
app.use('/api', conversationRoutes);
app.use('/api', chatRoutes);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'zaya-ai', time: new Date().toISOString() });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));

/* ---------------------------------------------------------------- static */
app.use(
  express.static(PUBLIC_DIR, {
    index: false,
    etag: true,
    setHeaders(res, filePath) {
      const name = path.basename(filePath);
      if (name === 'sw.js' || name.endsWith('.webmanifest')) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (filePath.includes(`${path.sep}vendor${path.sep}`) || filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=604800');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      }
    },
  })
);

// SPA shell for every non-API GET
app.get('*', (req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

/* ----------------------------------------------------------- error handler */
app.use((err, _req, res, _next) => {
  console.error('[zaya] unhandled:', err);
  if (res.headersSent) return res.end();
  res.status(500).json({ error: 'server_error' });
});

export default app;
