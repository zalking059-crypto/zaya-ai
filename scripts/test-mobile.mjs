/**
 * Mobile pass: real checks at 320 / 360 / 390 px against a running server.
 *   BASE_URL=http://localhost:4173 node scripts/test-mobile.mjs
 *   SESSION_FILE=/tmp/owner-session.txt BASE_URL=https://... node scripts/test-mobile.mjs
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE_URL || 'http://localhost:4173';
const HOST = new URL(BASE).hostname;
const OUT = '/downloads';
const problems = [];
const pass = (m) => console.log('PASS  ' + m);
const fail = (m) => {
  problems.push(m);
  console.log('FAIL  ' + m);
};

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

async function contextFor(width, height, { loggedIn = false } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    extraHTTPHeaders: { 'x-zaya-nolog': '1' },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });
  if (loggedIn) {
    if (process.env.SESSION_FILE) {
      const token = fs.readFileSync(process.env.SESSION_FILE, 'utf8').trim();
      await ctx.addCookies([
        { name: 'zaya_session', value: token, domain: HOST, path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
      ]);
    } else {
      const api = ctx.request;
      const res = await api.post(`${BASE}/api/auth/login`, {
        data: { email: 'admin@zaya.test', password: 'Passw0rd!23' },
      });
      if (!res.ok()) {
        await api.post(`${BASE}/api/auth/register`, {
          data: { name: 'Mobile Test', email: 'admin@zaya.test', password: 'Passw0rd!23' },
        });
      }
    }
  }
  return ctx;
}

/* ---------------------------------------------------------------- auth page */
for (const width of [320, 360, 390]) {
  const ctx = await contextFor(width, 780);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#wake', { state: 'detached', timeout: 60_000 }).catch(() => {});
  await page.waitForSelector('#auth-view:not(.is-hidden)', { timeout: 20000 });
  await page.waitForTimeout(500);
  const m = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
    submit: (() => {
      const r = document.querySelector('#auth-submit').getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    })(),
    inputs: [...document.querySelectorAll('.auth-card input')].filter((i) => i.type !== 'hidden' && i.offsetParent).map((i) => Math.round(i.getBoundingClientRect().height)),
  }));
  console.log(`auth ${width}px:`, JSON.stringify(m));
  if (m.scrollW <= m.innerW) pass(`auth ${width}px: no horizontal scroll`);
  else fail(`auth ${width}px: horizontal scroll ${m.scrollW} > ${m.innerW}`);
  if (m.submit.h >= 44) pass(`auth ${width}px: submit button ${m.submit.h}px tall`);
  else fail(`auth ${width}px: submit button only ${m.submit.h}px`);
  if (m.inputs.every((h) => h >= 44)) pass(`auth ${width}px: inputs >= 44px`);
  else fail(`auth ${width}px: input heights ${m.inputs.join(',')}`);
  await page.screenshot({ path: `${OUT}/mobile-auth-${width}.png`, fullPage: true });
  await page.evaluate(() => localStorage.setItem('zaya.theme', 'light')); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('#auth-view:not(.is-hidden)', { timeout: 20000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/mobile-auth-light-${width}.png`, fullPage: true });
  await ctx.close();
}

/* --------------------------------------------------------------- app shell */
for (const width of [320, 360, 390]) {
  const ctx = await contextFor(width, 780, { loggedIn: true });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#wake', { state: 'detached', timeout: 60_000 }).catch(() => {});
  await page.waitForSelector('#shell:not(.is-hidden)', { timeout: 30000 });
  await page.waitForTimeout(800);

  const shell = await page.evaluate(() => {
    const doc = document.documentElement;
    const composer = document.querySelector('.composer');
    const cr = composer.getBoundingClientRect();
    const targets = [...document.querySelectorAll('.top-actions .icon-btn, .composer .icon-btn, .send-btn')]
      .filter((b) => b.offsetParent)
      .map((b) => {
        const r = b.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height) };
      });
    const sugg = getComputedStyle(document.querySelector('.suggestions')).gridTemplateColumns;
    return {
      scrollW: doc.scrollWidth,
      innerW: window.innerWidth,
      composerBottom: Math.round(cr.bottom),
      viewportH: window.innerHeight,
      targets,
      suggestions: sugg,
    };
  });
  console.log(`shell ${width}px:`, JSON.stringify(shell));
  if (shell.scrollW <= shell.innerW) pass(`${width}px: no horizontal scroll`);
  else fail(`${width}px: horizontal scroll ${shell.scrollW} > ${shell.innerW}`);
  if (shell.composerBottom <= shell.viewportH) pass(`${width}px: composer fully inside the viewport`);
  else fail(`${width}px: composer bottom ${shell.composerBottom} > viewport ${shell.viewportH}`);
  if (shell.targets.every((t) => t.h >= 44 && t.w >= 44)) pass(`${width}px: icon buttons are 44px+`);
  else fail(`${width}px: small targets ${JSON.stringify(shell.targets)}`);
  if (width <= 560 ? shell.suggestions.split(' ').length === 1 : true) pass(`${width}px: suggestions are one column`);
  else fail(`${width}px: suggestions columns = ${shell.suggestions}`);
  await page.screenshot({ path: `${OUT}/mobile-chat-${width}.png`, fullPage: false });

  // drawer: opens, closes on scrim tap, closes on Esc
  await page.click('[data-action="open-sidebar"]');
  await page.waitForTimeout(450);
  const open = await page.evaluate(() => ({
    open: document.querySelector('.sidebar').classList.contains('is-open'),
    scrim: getComputedStyle(document.querySelector('.scrim')).opacity,
    sidebarRight: Math.round(document.querySelector('.sidebar').getBoundingClientRect().right),
  }));
  console.log(`drawer ${width}px:`, JSON.stringify(open));
  if (open.open && Number(open.scrim) > 0.5) pass(`${width}px: drawer opens with an overlay`);
  else fail(`${width}px: drawer did not open with overlay (${JSON.stringify(open)})`);
  await page.screenshot({ path: `${OUT}/mobile-sidebar-${width}.png` });
  await page.click('.scrim', { position: { x: 10, y: 200 } });
  await page.waitForTimeout(400);
  const afterScrim = await page.evaluate(() => document.querySelector('.sidebar').classList.contains('is-open'));
  if (!afterScrim) pass(`${width}px: tapping outside closes the drawer`);
  else fail(`${width}px: tapping outside left the drawer open`);
  await page.click('[data-action="open-sidebar"]');
  await page.waitForTimeout(350);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  const afterEsc = await page.evaluate(() => document.querySelector('.sidebar').classList.contains('is-open'));
  if (!afterEsc) pass(`${width}px: Esc closes the drawer`);
  else fail(`${width}px: Esc left the drawer open`);

  await ctx.close();
}

/* ------------------------------------------------------------- admin mobile */
for (const width of [360, 390]) {
  const ctx = await contextFor(width, 800, { loggedIn: true });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.adm-tab[data-tab="visits"]', { timeout: 30000 });
  await page.click('.adm-tab[data-tab="visits"]');
  await page.waitForTimeout(1800);
  const adm = await page.evaluate(() => {
    const wrap = document.querySelector('[data-panel="visits"] .table-wrap');
    const cards = document.querySelectorAll('#visit-cards .stat').length;
    const cols = getComputedStyle(document.querySelector('#visit-cards')).gridTemplateColumns.split(' ').length;
    return {
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      tableScrolls: wrap.scrollWidth > wrap.clientWidth,
      cards,
      cols,
      bars: document.querySelectorAll('#visit-hours .hour').length,
    };
  });
  console.log(`admin ${width}px:`, JSON.stringify(adm));
  if (adm.scrollW <= adm.innerW) pass(`admin ${width}px: no page-level horizontal scroll`);
  else fail(`admin ${width}px: page scrolls sideways ${adm.scrollW} > ${adm.innerW}`);
  if (adm.tableScrolls) pass(`admin ${width}px: table scrolls inside its own box`);
  else fail(`admin ${width}px: table does not scroll (may overflow)`);
  if (adm.cols === 2) pass(`admin ${width}px: cards are 2 per row`);
  else fail(`admin ${width}px: card columns = ${adm.cols}`);
  await page.screenshot({ path: `${OUT}/mobile-admin-visits-${width}.png`, fullPage: true });
  await ctx.close();
}

console.log('\nproblems:', problems.length);
await browser.close();
process.exit(problems.length ? 1 : 0);
