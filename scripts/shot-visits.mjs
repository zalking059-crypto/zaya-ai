/**
 * Screenshots the admin "visits" tab. Works locally and against the live site.
 *   BASE_URL=http://localhost:4181 node scripts/shot-visits.mjs
 *   SESSION_FILE=/tmp/owner-session.txt node scripts/shot-visits.mjs   (live)
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE_URL || 'http://localhost:4181';
const OUT = '/downloads';
const HOST = new URL(BASE).hostname;
const shots = [];

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

async function newPage({ width = 1440, height = 980, lang = 'ar', theme = 'dark' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, extraHTTPHeaders: { 'x-zaya-nolog': '1' } });
  if (process.env.SESSION_FILE) {
    const token = fs.readFileSync(process.env.SESSION_FILE, 'utf8').trim();
    await context.addCookies([
      { name: 'zaya_session', value: token, domain: HOST, path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
    ]);
  }
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(([l, t]) => {
    localStorage.setItem('zaya.lang', l);
    localStorage.setItem('zaya.theme', t);
  }, [lang, theme]);
  if (!process.env.SESSION_FILE) {
    const res = await page.request.post(`${BASE}/api/auth/login`, {
      data: { email: 'admin@zaya.test', password: 'Passw0rd!23' },
    });
    if (!res.ok()) throw new Error(`login failed: ${res.status()}`);
  }
  return { page, context, errors };
}

const { page, errors } = await newPage();
await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.adm-tab[data-tab="visits"]', { timeout: 20000 });
await page.click('.adm-tab[data-tab="visits"]');
await page.waitForSelector('#visit-table tbody tr', { timeout: 20000 });
await page.waitForTimeout(900);

const info = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('#visit-cards .stat')].map((el) => ({
    n: el.querySelector('.n').textContent.trim(),
    l: el.querySelector('.l').textContent.trim(),
  }));
  const bars = document.querySelectorAll('#visit-hours .hour').length;
  const rows = document.querySelectorAll('#visit-table tbody tr').length;
  const head = [...document.querySelectorAll('#visit-table thead th')].map((th) => th.textContent.trim());
  const first = [...document.querySelectorAll('#visit-table tbody tr:first-child td')].map((td) => td.textContent.trim());
  return { cards, bars, rows, head, first };
});
console.log(JSON.stringify(info, null, 1));


// sign-ins only: the filter that answers "who logged in"
await page.selectOption('#visit-kind', 'login');
await page.waitForTimeout(1200);
const loginRows = await page.evaluate(() =>
  [...document.querySelectorAll('#visit-table tbody tr')].map((tr) =>
    [...tr.querySelectorAll('td')].map((td) => td.textContent.trim())
  )
);
console.log('login-filter rows:', JSON.stringify(loginRows));
await page.screenshot({ path: `${OUT}/admin-visits-logins-only.png`, fullPage: true });
shots.push('admin-visits-logins-only.png');
await page.selectOption('#visit-kind', '');
await page.waitForTimeout(800);

await page.screenshot({ path: `${OUT}/admin-visits-ar-dark.png` });
await page.screenshot({ path: `${OUT}/admin-visits-ar-dark-full.png`, fullPage: true });
shots.push('admin-visits-ar-dark.png', 'admin-visits-ar-dark-full.png');

await page.click('#adm-lang');
await page.click('#adm-theme');
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/admin-visits-en-light.png` });
shots.push('admin-visits-en-light.png');

const { page: m } = await newPage({ width: 390, height: 844 });
await m.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
await m.waitForSelector('.adm-tab[data-tab="visits"]', { timeout: 20000 });
await m.click('.adm-tab[data-tab="visits"]');
await m.waitForSelector('#visit-table tbody tr', { timeout: 20000 });
await m.waitForTimeout(800);
await m.screenshot({ path: `${OUT}/admin-visits-mobile.png`, fullPage: true });
shots.push('admin-visits-mobile.png');

console.log('shots:', shots.join(', '));
console.log('page errors:', errors.length ? errors.slice(0, 5) : 'none');
await browser.close();
