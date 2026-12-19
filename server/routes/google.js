/**
 * Google sign-in (OAuth 2.0 authorization code flow).
 *
 * Only `openid email profile` is requested. The account is created on the first
 * successful sign-in (name + email + google_id) and linked by google_id, or by
 * a verified email for an account that already exists.
 *
 * Credentials live in the server environment only:
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, PUBLIC_URL (optional)
 * Without them the routes answer 503 google_not_configured and the UI shows no
 * Google button, so nothing breaks while the client is not set up yet.
 */
import express from 'express';
import crypto from 'node:crypto';
import { getStore } from '../store/index.js';
import { issueSession, publicUser, COOKIE_NAME } from '../auth.js';
import { logAccessEvent } from '../visits.js';
import { hit, WINDOWS } from '../ratelimit.js';
import { validEmail, normalizeEmail } from '../validate.js';

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const STATE_COOKIE = 'zaya_oauth_state';
const APP_COOKIE = 'zaya_oauth_app';
export const APP_SCHEME = 'ai.zaya.app';
const STATE_TTL_MS = 10 * 60 * 1000;

const AUTH_URL = process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const USERINFO_URL = process.env.GOOGLE_USERINFO_URL || 'https://openidconnect.googleapis.com/v1/userinfo';

export const googleEnabled = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

function baseUrl(req) {
  const configured = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
  if (configured) return configured;
  return `${req.protocol}://${req.get('host')}`;
}

const redirectUri = (req) => `${baseUrl(req)}/auth/google/callback`;

const isSecure = () => process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === '1';

function setStateCookie(res, value) {
  res.cookie(STATE_COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure(),
    path: '/',
    maxAge: STATE_TTL_MS,
  });
}

/** Google sign-in is switched off: every OAuth entry point answers 410. */
const retired = (res) =>
  res.status(410).json({ error: 'google_signin_retired', message: 'Google sign-in is switched off.' });

/** Step 1: send the browser to Google. */
router.get('/auth/google', (req, res) => {
  return retired(res);
  if (!googleEnabled()) {
    return res.status(503).json({ error: 'google_not_configured', message: 'Google sign-in is not configured yet.' });
  }
  const state = crypto.randomBytes(24).toString('hex');
  setStateCookie(res, state);
  // Started from the Android app: come back through a one-time code instead of
  // a cookie, because the sign-in happens in the device browser, not the WebView.
  if (String(req.query.app || '') === '1') {
    res.cookie(APP_COOKIE, '1', {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecure(),
      path: '/',
      maxAge: STATE_TTL_MS,
    });
  }

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(req),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    access_type: 'online',
    prompt: 'select_account',
  });
  res.redirect(`${AUTH_URL}?${params.toString()}`);
});

/** Step 3 (Android app): swap the one-time code for a session inside the WebView. */
router.get(
  '/auth/app-exchange',
  wrap(async (req, res) => {
    return retired(res);
    const code = String(req.query.code || '');
    if (!code) return res.redirect('/?login_error=oauth_code');
    const store = await getStore();
    const userId = await store.consumeAppLoginCode(code);
    if (!userId) return res.redirect('/?login_error=oauth_expired');
    const user = await store.getUserById(userId);
    if (!user) return res.redirect('/?login_error=oauth_expired');
    if (user.disabled) return res.redirect('/?login_error=account_disabled');
    const previous = req.cookies?.[COOKIE_NAME];
    if (previous) await store.deleteSession(previous);
    await issueSession(res, user.id);
    logAccessEvent(req, { user, kind: 'login', path: '/login/google-app' });
    res.redirect('/');
  })
);

/** Step 2: Google sends the browser back here. */
router.get(
  '/auth/google/callback',
  wrap(async (req, res) => {
    return retired(res);
    if (!googleEnabled()) {
      return res.status(503).json({ error: 'google_not_configured', message: 'Google sign-in is not configured yet.' });
    }

    const ip = String(req.ip || 'unknown');
    const limit = hit(`google:callback:${ip}`, { limit: 20, windowMs: WINDOWS.quarterHour });
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
      return res.status(429).json({ error: 'rate_limited', message: 'Too many attempts. Try again shortly.' });
    }

    // Browser flow: send the person back to the sign-in screen with a short code
    // instead of raw JSON. The code is not a secret and carries no details.
    const fail = (code) => {
      res.clearCookie(STATE_COOKIE, { path: '/' });
      if (req.cookies?.[APP_COOKIE] === '1') {
        return res.redirect(`${APP_SCHEME}://auth-callback?error=${encodeURIComponent(code)}`);
      }
      return res.redirect(`/?login_error=${encodeURIComponent(code)}`);
    };

    const appMode = req.cookies?.[APP_COOKIE] === '1';
    if (appMode) res.clearCookie(APP_COOKIE, { path: '/' });

    const expectedState = req.cookies?.[STATE_COOKIE];
    const state = String(req.query.state || '');
    if (!expectedState || !state || state !== expectedState) return fail('oauth_state');
    res.clearCookie(STATE_COOKIE, { path: '/' });

    if (req.query.error) return fail('oauth_denied');
    const code = String(req.query.code || '');
    if (!code) return fail('oauth_code');

    let profile = null;
    try {
      const tokenRes = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: process.env.GOOGLE_CLIENT_ID,
          client_secret: process.env.GOOGLE_CLIENT_SECRET,
          redirect_uri: redirectUri(req),
          grant_type: 'authorization_code',
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!tokenRes.ok) {
        console.error(`[zaya] google token exchange failed status=${tokenRes.status}`);
        return fail('oauth_exchange');
      }
      const tokens = await tokenRes.json();
      const accessToken = tokens.access_token;
      if (!accessToken) return fail('oauth_exchange');

      const infoRes = await fetch(USERINFO_URL, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (!infoRes.ok) {
        console.error(`[zaya] google userinfo failed status=${infoRes.status}`);
        return fail('oauth_profile');
      }
      profile = await infoRes.json();
    } catch (err) {
      console.error(`[zaya] google oauth failed code=${err?.name || 'ERROR'}`);
      return fail('oauth_unavailable');
    }

    const email = normalizeEmail(profile.email);
    const googleId = String(profile.sub || '');
    if (!googleId || !validEmail(email)) return fail('oauth_profile');
    if (profile.email_verified === false) return fail('oauth_unverified');

    const store = await getStore();
    let user = await store.getUserByGoogleId(googleId);

    if (!user) {
      const existing = await store.getUserByEmail(email);
      if (existing) {
        // First Google sign-in for an account created earlier: link it.
        user = await store.linkGoogleAccount(existing.id, googleId);
      } else {
        user = await store.createUser({
          name: String(profile.name || email.split('@')[0]).slice(0, 60),
          email,
          passwordHash: '', // no password: this account signs in with Google only
          googleId,
          lang: req.cookies?.zaya_lang === 'en' ? 'en' : 'ar',
        });
      }
    }

    if (user.disabled) return fail('account_disabled');

    // Google already proved the address, so a Google sign-in also confirms it.
    if (!user.email_verified) {
      await store.setEmailVerified(user.id, true);
      user = { ...user, email_verified: 1 };
    }

    if (appMode) {
      // The sign-in happened in the device browser; hand the app a one-time code
      // that it exchanges for its own session inside the WebView.
      const appCode = crypto.randomBytes(24).toString('hex');
      await store.createAppLoginCode(appCode, user.id, 180);
      logAccessEvent(req, { user, kind: 'login', path: '/login/google-app' });
      if (user.is_admin) await store.logAdminLogin({ userId: user.id, email: user.email, ip });
      return res.redirect(`${APP_SCHEME}://auth-callback?code=${appCode}`);
    }

    const previous = req.cookies?.[COOKIE_NAME];
    if (previous) await store.deleteSession(previous);
    await issueSession(res, user.id);
    logAccessEvent(req, { user, kind: 'login', path: '/login/google' });
    if (user.is_admin) await store.logAdminLogin({ userId: user.id, email: user.email, ip });

    res.redirect('/');
  })
);

/** Small helper for the client: is the button usable? */
export const googleStatus = () => ({
  enabled: googleEnabled(),
});

export default router;
