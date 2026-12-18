import { chromium } from 'playwright';

const BASE = process.env.BASE_URL || 'https://zaya-ai-bq3x.onrender.com';
const OUT = '/downloads';
const ADMIN = { email: process.env.LIVE_ADMIN_EMAIL, password: process.env.LIVE_ADMIN_PASS };
const USER = { email: process.env.LIVE_USER_EMAIL, password: process.env.LIVE_USER_PASS };
const shots = [];

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

async function ctx({ width, height, lang, theme }) {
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
  if (!res.ok()) throw new Error(`login failed ${res.status()} for ${who.email}`);
}

async function shot(page, name, opts = {}) {
  await page.screenshot({ path: `${OUT}/${name}`, ...opts });
  shots.push(name);
}

/* admin, Arabic dark */
{
  const { context, page } = await ctx({ width: 1440, height: 980, lang: 'ar', theme: 'dark' });
  await login(page, ADMIN);
  const res = await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  console.log('admin /admin:', res.status());
  await page.waitForSelector('#stat-cards .stat', { timeout: 60_000 });
  await page.waitForTimeout(800);
  await shot(page, 'live-admin-01-stats-ar-dark.png');

  await page.click('[data-tab="users"]');
  await page.waitForTimeout(500);
  await shot(page, 'live-admin-02-users-ar-dark.png');

  await page.click('[data-tab="convs"]');
  await page.waitForTimeout(600);
  const open = await page.$('button[data-conv]');
  if (open) {
    await open.click();
    await page.waitForTimeout(900);
  }
  await shot(page, 'live-admin-03-conversations-ar-dark.png');

  await page.click('[data-tab="settings"]');
  await page.waitForTimeout(400);
  await shot(page, 'live-admin-04-settings-ar-dark.png');
  await context.close();
}

/* admin, English light */
{
  const { context, page } = await ctx({ width: 1440, height: 980, lang: 'en', theme: 'light' });
  await login(page, ADMIN);
  await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#stat-cards .stat', { timeout: 60_000 });
  await page.waitForTimeout(800);
  await shot(page, 'live-admin-05-stats-en-light.png');
  await page.click('[data-tab="users"]');
  await page.waitForTimeout(500);
  await shot(page, 'live-admin-06-users-en-light.png');
  await context.close();
}

/* admin, mobile Arabic */
{
  const { context, page } = await ctx({ width: 390, height: 844, lang: 'ar', theme: 'dark' });
  await login(page, ADMIN);
  await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#stat-cards .stat', { timeout: 60_000 });
  await page.waitForTimeout(800);
  await shot(page, 'live-admin-07-mobile-ar.png', { fullPage: true });
  await context.close();
}

/* normal user -> 404 */
{
  const { context, page } = await ctx({ width: 1280, height: 800, lang: 'ar', theme: 'dark' });
  await login(page, USER);
  const res = await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  console.log('normal user /admin:', res.status());
  await page.waitForTimeout(600);
  await shot(page, 'live-admin-08-nonadmin-404.png');
  await context.close();
}

/* privacy banner on the chat screen */
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.setItem('zaya.lang', 'ar');
    localStorage.setItem('zaya.theme', 'dark');
  });
  await login(page, USER);
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#wake', { state: 'detached', timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const banner = await page.$('#privacy-banner:not(.is-hidden)');
  console.log('privacy banner visible:', !!banner);
  if (banner) await shot(page, 'live-admin-09-privacy-banner.png');
  await context.close();
}

await browser.close();
console.log(JSON.stringify(shots));
