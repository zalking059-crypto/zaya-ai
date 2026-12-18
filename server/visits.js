/**
 * Visit logging: who opened the site, when, from where.
 *
 * What is stored: time, path, IP, user agent (device/browser/OS), referrer,
 * country when a CDN header supplies it, the signed-in user id (or null for a
 * guest). Never passwords, cookies, session tokens or message content.
 *
 * The recorder runs after the response has been handed to the client, so a slow
 * insert never delays a page. It only sees real navigations: API calls, static
 * assets, prefetches and sub-resources are skipped, and a per-IP window plus a
 * short per-path dedupe keeps a reload loop from flooding the table.
 */
import crypto from 'node:crypto';
import { getStore } from './store/index.js';

export const CAIRO_TZ = 'Africa/Cairo';

/** Paths that are never page views. */
const SKIP_PREFIXES = ['/api', '/css', '/js', '/vendor', '/assets', '/downloads', '/screenshots'];
const ASSET_EXT =
  /\.(?:css|js|mjs|cjs|map|png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|otf|eot|json|webmanifest|txt|xml|pdf|mp4|webm|mp3|wav|zip)$/i;

const DEDUPE_MS = 45_000; // same IP + same path inside this window is one visit
const WINDOW_MS = 10 * 60_000; // rate-limit window
const MAX_PER_IP = 40; // page views per IP per window

const seen = new Map();
let lastSweep = 0;

/* ------------------------------------------------------------- time zones */
function tzOffsetMs(date, tz) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const p = {};
  for (const part of parts) p[part.type] = part.value;
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour) % 24,
    Number(p.minute),
    Number(p.second)
  );
  return asUtc - date.getTime();
}

/** UTC instant of local midnight for a `YYYY-MM-DD` day in `tz`. */
export function zonedMidnightIso(dayStr, tz = CAIRO_TZ) {
  const [y, m, d] = String(dayStr).split('-').map(Number);
  if (!y || !m || !d) return null;
  let guess = Date.UTC(y, m - 1, d, 0, 0, 0, 0);
  for (let i = 0; i < 2; i += 1) {
    guess = Date.UTC(y, m - 1, d, 0, 0, 0, 0) - tzOffsetMs(new Date(guess), tz);
  }
  return new Date(guess).toISOString();
}

/** UTC instant of local midnight today (or `offsetDays` ago) in `tz`. */
export function zonedDayStart(offsetDays = 0, tz = CAIRO_TZ) {
  const now = new Date();
  const local = new Date(now.getTime() + tzOffsetMs(now, tz));
  local.setUTCDate(local.getUTCDate() + offsetDays);
  return zonedMidnightIso(local.toISOString().slice(0, 10), tz);
}

/** Hour (0-23) of an ISO timestamp in `tz`. */
export function hourInZone(iso, tz = CAIRO_TZ) {
  const hour = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    hour12: false,
  }).format(new Date(iso));
  return Number(hour) % 24;
}

/** Today's date as `YYYY-MM-DD` in `tz`. */
export function zonedToday(tz = CAIRO_TZ) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/* ------------------------------------------------------------- classifying */
const BOT_RE =
  /bot|crawler|spider|crawl|slurp|bingpreview|facebookexternalhit|embedly|whatsapp|telegrambot|headlesschrome|phantomjs|python-requests|python-urllib|curl\/|wget|axios|node-fetch|go-http-client|okhttp|scrapy/i;

export function classifyUA(ua = '') {
  if (!ua) return { device: 'unknown', browser: 'unknown', os: 'unknown' };
  const u = String(ua).toLowerCase();
  if (BOT_RE.test(ua)) return { device: 'bot', browser: 'bot', os: 'unknown' };

  const device = /ipad|tablet|playbook|silk/.test(u)
    ? 'tablet'
    : /mobi|iphone|ipod|android.*mobile|windows phone/.test(u)
      ? 'mobile'
      : 'desktop';

  const browser = /edg\//.test(u)
    ? 'Edge'
    : /opr\/|opera/.test(u)
      ? 'Opera'
      : /firefox|fxios/.test(u)
        ? 'Firefox'
        : /chrome|crios|crmo/.test(u)
          ? 'Chrome'
          : /safari/.test(u)
            ? 'Safari'
            : 'other';

  const os = /windows/.test(u)
    ? 'Windows'
    : /iphone|ipad|ipod/.test(u)
      ? 'iOS'
      : /mac os x|macintosh/.test(u)
        ? 'macOS'
        : /android/.test(u)
          ? 'Android'
          : /linux/.test(u)
            ? 'Linux'
            : 'other';

  return { device, browser, os };
}

function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const raw = forwarded || req.ip || req.socket?.remoteAddress || '';
  return raw.replace(/^::ffff:/, '').slice(0, 60);
}

/**
 * Country from a CDN header when one is present. Render's edge does not send
 * one today, so this stays null unless the app runs behind Cloudflare or
 * Vercel - no paid geo-IP service is involved.
 */
function countryFromHeaders(req) {
  const headers = ['cf-ipcountry', 'x-vercel-ip-country', 'x-country-code', 'x-geo-country', 'x-appengine-country'];
  for (const header of headers) {
    const value = String(req.headers[header] || '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(value)) return value;
  }
  return null;
}

/* ------------------------------------------------------------ rate limiting */
function sweep(now) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [ip, entry] of seen) {
    if (entry.hits.length === 0 && entry.paths.size === 0) seen.delete(ip);
  }
}

function allow(ip, path) {
  const now = Date.now();
  sweep(now);

  let entry = seen.get(ip);
  if (!entry) {
    entry = { hits: [], paths: new Map() };
    seen.set(ip, entry);
  }

  entry.hits = entry.hits.filter((t) => now - t < WINDOW_MS);
  for (const [p, t] of entry.paths) {
    if (now - t > WINDOW_MS) entry.paths.delete(p);
  }

  const lastForPath = entry.paths.get(path) || 0;
  if (now - lastForPath < DEDUPE_MS) return false;
  if (entry.hits.length >= MAX_PER_IP) return false;

  entry.hits.push(now);
  entry.paths.set(path, now);
  return true;
}

/* ---------------------------------------------------------------- recording */
function shouldRecord(req) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return null;
  const dest = req.headers['sec-fetch-dest'];
  if (dest && dest !== 'document' && dest !== 'iframe') return null;

  const path = String(req.originalUrl || req.url || '/').split('?')[0].slice(0, 200);
  if (!path) return null;
  if (SKIP_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return null;
  if (ASSET_EXT.test(path)) return null;
  return path;
}

function record(req) {
  // Our own screenshots and E2E runs send this header so test traffic never
  // shows up as a visitor in the admin panel.
  if (req.headers['x-zaya-nolog']) return;
  const path = shouldRecord(req);
  if (!path) return;

  const ip = clientIp(req);
  if (!allow(ip, path)) return;

  const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);
  // Our own screenshot/E2E runs are headless Chrome: they are not visitors.
  if (/headlesschrome|puppeteer|playwright/i.test(userAgent)) return;
  const { device, browser, os } = classifyUA(userAgent);
  const row = {
    id: `vis_${crypto.randomBytes(9).toString('base64url')}`,
    at: new Date().toISOString(),
    path,
    ip,
    userAgent,
    device,
    browser,
    os,
    country: countryFromHeaders(req),
    referrer: String(req.headers.referer || '').slice(0, 300),
    userId: req.user?.id || null,
    kind: 'page',
    visitor: crypto.createHash('sha256').update(`${ip}|${userAgent}`).digest('hex').slice(0, 16),
  };

  // Fire and forget: the visitor never waits for the insert.
  getStore()
    .then((store) => store.logVisit(row))
    .catch(() => {});
}

/**
 * Records a sign-in or a new account: who, when, from which IP and device.
 * Called by the auth routes after the session is issued, so it never changes
 * how signing in behaves - a logging failure is swallowed.
 */
export function logAccessEvent(req, { user, kind, path }) {
  try {
    const ip = clientIp(req);
    const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);
    const { device, browser, os } = classifyUA(userAgent);
    const row = {
      id: `vis_${crypto.randomBytes(9).toString('base64url')}`,
      at: new Date().toISOString(),
      path: path || (kind === 'signup' ? '/register' : '/login'),
      ip,
      userAgent,
      device,
      browser,
      os,
      country: countryFromHeaders(req),
      referrer: String(req.headers.referer || '').slice(0, 300),
      userId: user?.id || null,
      kind: kind === 'signup' ? 'signup' : 'login',
      visitor: crypto.createHash('sha256').update(`${ip}|${userAgent}`).digest('hex').slice(0, 16),
    };
    getStore()
      .then((store) => store.logVisit(row))
      .catch(() => {});
  } catch {
    /* never break sign-in */
  }
}

export function visitLogger() {
  return (req, res, next) => {
    next();
    try {
      record(req);
    } catch {
      /* logging must never break a request */
    }
  };
}
