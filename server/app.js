import './env.js';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './env.js';
import { attachUser } from './auth.js';
import { visitLogger } from './visits.js';
import authRoutes from './routes/auth.js';
import conversationRoutes from './routes/conversations.js';
import chatRoutes from './routes/chat.js';
import adminRoutes from './routes/admin.js';
import googleRoutes, { googleStatus } from './routes/google.js';
import pdfRoutes from './routes/pdf.js';
import imageRoutes from './routes/image.js';
import uploadRoutes from './routes/upload.js';
import voiceRoutes from './routes/voice.js';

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
  // HSTS: after the first https visit the browser refuses plain http for a year.
  // Render terminates TLS in front of us, so this is the only place to say it.
  if (process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === '1') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

/* ------------------------------------------------------------- middleware */
app.use(express.json({ limit: '1mb' }));

/**
 * CSRF guard: the session cookie is SameSite=Lax, and every state-changing
 * request must additionally come from this origin. Browsers always send Origin
 * on cross-site POSTs, so a mismatch is rejected before it reaches a route.
 * Requests with no Origin/Referer (curl, same-origin form posts, server-to-
 * server) are allowed - they cannot carry a victim's cookie from elsewhere.
 */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
app.use((req, res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const host = req.headers.host || '';
  const sameHost = (value) => {
    if (!value) return true;
    try {
      return new URL(value).host === host;
    } catch {
      return false;
    }
  };

  if (origin && !sameHost(origin)) {
    return res.status(403).json({ error: 'csrf', message: 'Cross-origin request blocked' });
  }
  if (!origin && referer && !sameHost(referer)) {
    return res.status(403).json({ error: 'csrf', message: 'Cross-origin request blocked' });
  }
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return res.status(403).json({ error: 'csrf', message: 'Cross-origin request blocked' });
  }
  next();
});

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

// Visit log: page views only, written after the response (see server/visits.js).
app.use(visitLogger());

/* ----------------------------------------------------------------- routes */
app.use('/api', authRoutes);
app.use('/api', conversationRoutes);
app.use('/api', chatRoutes);
app.use('/api', pdfRoutes);
app.use('/api', imageRoutes);
// Uploads arrive as base64 JSON, so this route gets a bigger body limit than
// the rest of the API (which stays at 1mb).
app.use('/api', express.json({ limit: '9mb' }), uploadRoutes);
app.use('/api', express.json({ limit: '12mb' }), voiceRoutes);
app.use(googleRoutes);
app.use(adminRoutes);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'zaya-ai', time: new Date().toISOString() });
});

/**
 * Wake-up probe. Deliberately touches no database and no provider, so it answers
 * as soon as the process is listening - the browser uses it to tell "the server
 * is waking up" apart from "the server is ready".
 */
app.get('/api/auth/google/status', (_req, res) => {
  // Google sign-in is off; the client hides the button.
  return res.json({ enabled: false });
  res.setHeader('Cache-Control', 'no-store');
  res.json(googleStatus());
});

app.get('/api/ping', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, t: Date.now() });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));

/* ---------------------------------------------------------------- static */
/**
 * Build id for asset URLs. Every deploy gets a different one, so a browser that
 * cached app.css / app.js under the old query string simply asks for the new
 * ones. Render exposes the commit; local runs fall back to boot time.
 */
const BUILD_ID = (process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || '').slice(0, 12) || String(Date.now());

/** The SPA shell, read once, with {{v}} replaced by the build id. */
const SHELL_HTML = (() => {
  try {
    const raw = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
    return raw.split('{{v}}').join(BUILD_ID);
  } catch {
    return null;
  }
})();

const NO_STORE = 'no-store, no-cache, must-revalidate, max-age=0';

app.use(
  express.static(PUBLIC_DIR, {
    index: false,
    etag: true,
    setHeaders(res, filePath) {
      const name = path.basename(filePath);
      const ext = path.extname(filePath).toLowerCase();
      // HTML, the service worker and the manifest must never be served stale:
      // a cached shell is exactly how a new UI goes missing after a deploy.
      if (ext === '.html' || name === 'sw.js' || ext === '.webmanifest') {
        res.setHeader('Cache-Control', NO_STORE);
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      } else if (ext === '.js' || ext === '.css') {
        // Code always revalidates (cheap 304 when unchanged, fresh file when not).
        res.setHeader('Cache-Control', 'no-cache, must-revalidate, max-age=0');
      } else if (filePath.includes(`${path.sep}vendor${path.sep}`) || filePath.includes(`${path.sep}assets${path.sep}`)) {
        // Images and the vendor bundle are content-stable; the HTML links them
        // with a build-id query, so a deploy still reaches the user at once.
        res.setHeader('Cache-Control', 'public, max-age=604800');
      } else {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate, max-age=0');
      }
    },
  })
);

// SPA shell for every non-API GET
app.get('*', (req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
  res.setHeader('Cache-Control', NO_STORE);
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('X-Zaya-Build', BUILD_ID);
  if (!SHELL_HTML) return res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  res.type('html').send(SHELL_HTML);
});

/* ----------------------------------------------------------- error handler */
app.use((err, _req, res, _next) => {
  console.error('[zaya] unhandled:', err);
  if (res.headersSent) return res.end();
  res.status(500).json({ error: 'server_error' });
});

export default app;
