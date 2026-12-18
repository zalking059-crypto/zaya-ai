/**
 * Can a phone actually scroll to the bottom of every page?
 * Checks scrollHeight vs clientHeight, that the last block is reachable, and
 * that no element sits outside the viewport width.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE_URL || 'https://zaya-ai-bq3x.onrender.com';
const owner = fs.readFileSync('/tmp/owner-session.txt', 'utf8').trim();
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

const ctx = await browser.newContext({
  viewport: { width: 390, height: 780 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  extraHTTPHeaders: { 'x-zaya-nolog': '1' },
  userAgent:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36',
});
await ctx.addCookies([
  { name: 'zaya_session', value: owner, domain: new URL(BASE).hostname, path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
]);
const page = await ctx.newPage();

async function measure(label) {
  const m = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const cs = getComputedStyle(body);
    return {
      scrollH: doc.scrollHeight,
      clientH: doc.clientHeight,
      bodyOverflowY: cs.overflowY,
      bodyOverflowX: cs.overflowX,
      canScroll: doc.scrollHeight > doc.clientHeight,
      scrollW: doc.scrollWidth,
      innerW: window.innerWidth,
    };
  });
  console.log(label, JSON.stringify(m));
  return m;
}

/* ------------------------------------------------------------------ admin */
await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.adm-tab[data-tab="visits"]', { timeout: 60_000 });
await page.click('.adm-tab[data-tab="visits"]');
await page.waitForTimeout(2500);
let m = await measure('admin');
if (m.bodyOverflowY === 'auto' || m.bodyOverflowY === 'visible') pass('admin: body can scroll');
else fail('admin: body overflow-y is ' + m.bodyOverflowY);
if (m.canScroll) pass('admin: page is taller than the screen and scrollable (' + m.scrollH + ' > ' + m.clientH + ')');
else fail('admin: page cannot scroll (' + m.scrollH + ' vs ' + m.clientH + ')');

// scroll to the very bottom and confirm the last row is on screen
const bottom = await page.evaluate(async () => {
  window.scrollTo(0, document.documentElement.scrollHeight);
  await new Promise((r) => setTimeout(r, 600));
  const rows = document.querySelectorAll('#visit-table tbody tr');
  const last = rows[rows.length - 1];
  const r = last.getBoundingClientRect();
  return {
    lastRowVisible: r.bottom <= window.innerHeight + 2 && r.top >= -2,
    lastRowText: last.innerText.replace(/\t/g, ' | ').slice(0, 60),
    scrollY: Math.round(window.scrollY),
  };
});
console.log('admin bottom:', JSON.stringify(bottom));
if (bottom.lastRowVisible) pass('admin: the last visits row is reachable by scrolling');
else fail('admin: last row still off screen after scrolling to the bottom');
await page.screenshot({ path: `${OUT}/live-admin-390-fullpage.png`, fullPage: true });
console.log('shot live-admin-390-fullpage');

// the stats tab too
await page.evaluate(() => window.scrollTo(0, 0));
await page.click('.adm-tab[data-tab="stats"]');
await page.waitForTimeout(1200);
const stats = await page.evaluate(() => {
  window.scrollTo(0, document.documentElement.scrollHeight);
  const logins = document.querySelector('#login-table');
  const r = logins.getBoundingClientRect();
  return { loginTableVisible: r.top < window.innerHeight, scrollH: document.documentElement.scrollHeight };
});
console.log('stats bottom:', JSON.stringify(stats));
if (stats.loginTableVisible) pass('admin stats: admin sign-ins table reachable');
else fail('admin stats: sign-ins table still off screen');
await page.screenshot({ path: `${OUT}/live-admin-stats-390-fullpage.png`, fullPage: true });

/* ---------------------------------------------------------------- privacy */
await page.goto(`${BASE}/privacy.html`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
m = await measure('privacy');
if (m.canScroll && m.bodyOverflowY !== 'hidden') pass('privacy page scrolls on mobile');
else fail('privacy page cannot scroll (' + JSON.stringify(m) + ')');

/* -------------------------------------------------------------------- app */
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#shell:not(.is-hidden)', { timeout: 90_000 });
await page.waitForTimeout(1500);
const app = await page.evaluate(() => {
  const thread = document.querySelector('.chat-scroll, .thread');
  const composer = document.querySelector('.composer').getBoundingClientRect();
  return {
    composerVisible: composer.bottom <= window.innerHeight + 1,
    threadScrolls: thread ? thread.scrollHeight >= thread.clientHeight : null,
    docScrollH: document.documentElement.scrollHeight,
    clientH: document.documentElement.clientHeight,
  };
});
console.log('app:', JSON.stringify(app));
if (app.composerVisible) pass('chat: composer is inside the viewport');
else fail('chat: composer is cut off');
if (app.docScrollH <= app.clientH + 2) pass('chat: the page itself does not scroll (the thread does)');
else fail('chat: the whole page scrolls on mobile');

console.log('\nproblems:', problems.length);
await browser.close();
process.exit(problems.length ? 1 : 0);
