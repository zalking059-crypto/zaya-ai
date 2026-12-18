import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE_URL || 'http://localhost:4300';
const OUT = '/downloads';
const ADMIN = { email: 'admin@zaya.test', password: 'Passw0rd!23' };
const USER = { email: 'tester@zaya.test', password: 'Passw0rd!23' };

const shots = [];

async function ctx(browser, { width, height, lang, theme }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(([l, t]) => {
    localStorage.setItem('zaya.lang', l);
    localStorage.setItem('zaya.theme', t);
  }, [lang, theme]);
  return { context, page };
}

async function login(page, who) {
  const res = await page.request.post(`${BASE}/api/auth/login`, { data: who });
  if (res.ok()) return;
  // Fresh database: create the account instead (registration is open by default).
  const created = await page.request.post(`${BASE}/api/auth/register`, {
    data: { name: who.name || 'Test User', email: who.email, password: who.password },
  });
  if (!created.ok()) throw new Error(`login failed ${res.status()}, register ${created.status()}`);
}

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

/* 1. admin, desktop, dark, Arabic */
{
  const { context, page } = await ctx(browser, { width: 1440, height: 980, lang: 'ar', theme: 'dark' });
  await login(page, ADMIN);
  const res = await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  console.log('admin /admin status', res.status());
  await page.waitForSelector('#stat-cards .stat');
  await page.screenshot({ path: `${OUT}/admin-01-stats-ar-dark.png` });
  shots.push('admin-01-stats-ar-dark.png');

  await page.click('[data-tab="users"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/admin-02-users-ar-dark.png` });
  shots.push('admin-02-users-ar-dark.png');

  await page.click('[data-tab="convs"]');
  await page.waitForTimeout(400);
  const openBtn = await page.$('button[data-conv]');
  if (openBtn) {
    await openBtn.click();
    await page.waitForTimeout(600);
  }
  await page.screenshot({ path: `${OUT}/admin-03-conversations-ar-dark.png` });
  shots.push('admin-03-conversations-ar-dark.png');

  await page.click('[data-tab="settings"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/admin-04-settings-ar-dark.png` });
  shots.push('admin-04-settings-ar-dark.png');
  await context.close();
}

/* 2. admin, desktop, light, English */
{
  const { context, page } = await ctx(browser, { width: 1440, height: 980, lang: 'en', theme: 'light' });
  await login(page, ADMIN);
  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#stat-cards .stat');
  await page.screenshot({ path: `${OUT}/admin-05-stats-en-light.png` });
  shots.push('admin-05-stats-en-light.png');
  await page.click('[data-tab="users"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/admin-06-users-en-light.png` });
  shots.push('admin-06-users-en-light.png');
  await context.close();
}

/* 3. admin, mobile */
{
  const { context, page } = await ctx(browser, { width: 390, height: 844, lang: 'ar', theme: 'dark' });
  await login(page, ADMIN);
  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#stat-cards .stat');
  await page.screenshot({ path: `${OUT}/admin-07-mobile-ar.png`, fullPage: true });
  shots.push('admin-07-mobile-ar.png');
  await context.close();
}

/* 4. normal user hitting /admin -> 404 page */
{
  const { context, page } = await ctx(browser, { width: 1280, height: 800, lang: 'ar', theme: 'dark' });
  await login(page, USER);
  const res = await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  console.log('normal user /admin status', res.status());
  await page.screenshot({ path: `${OUT}/admin-08-nonadmin-404.png` });
  shots.push('admin-08-nonadmin-404.png');
  await context.close();
}

/* 5. privacy banner on the chat screen (new user, not acknowledged) */
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.setItem('zaya.lang', 'ar');
    localStorage.setItem('zaya.theme', 'dark');
  });
  const fresh = { email: `privacy${Date.now()}@zaya.test`, password: 'Passw0rd!23', name: 'Privacy Check' };
  await page.request.post(`${BASE}/api/auth/register`, { data: fresh });
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#wake', { state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(900);
  const banner = await page.$('#privacy-banner:not(.is-hidden)');
  console.log('privacy banner visible:', !!banner);
  if (banner) await banner.screenshot({ path: `${OUT}/admin-09-privacy-banner.png` }), shots.push('admin-09-privacy-banner.png');
  await context.close();
}

/* 6. waking screen (server cold start simulated by delaying the ping) */
{
  const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.route('**/api/ping', async (route) => {
    await new Promise((r) => setTimeout(r, 8000));
    route.continue();
  });
  page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForSelector('#wake', { timeout: 10_000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/admin-11-wake-screen.png` });
  shots.push('admin-11-wake-screen.png');
  await context.close();
}

/* 7. privacy policy page */
{
  const context = await browser.newContext({ viewport: { width: 900, height: 1100 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto(`${BASE}/privacy.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/admin-10-privacy-page.png` });
  shots.push('admin-10-privacy-page.png');
  await context.close();
}

await browser.close();
console.log(JSON.stringify({ shots }, null, 2));
for (const s of shots) console.log(s, fs.statSync(`${OUT}/${s}`).size);
