/**
 * Live mobile screenshots for the report: auth (dark+light), chat, drawer,
 * admin visits - at 360 and 390 px, taken from the published site.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'https://zaya-ai-bq3x.onrender.com';
const OUT = '/downloads';
const owner = fs.readFileSync('/tmp/owner-session.txt', 'utf8').trim();

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

async function ctxFor(width, height, withSession) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    extraHTTPHeaders: { 'x-zaya-nolog': '1' },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });
  if (withSession) {
    await ctx.addCookies([
      { name: 'zaya_session', value: owner, domain: 'zaya-ai-bq3x.onrender.com', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
    ]);
  }
  return ctx;
}

const shot = async (page, name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};

for (const width of [360, 390]) {
  // ---- signed out: auth page, dark and light
  const anon = await ctxFor(width, 800, false);
  const p = await anon.newPage();
  await p.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#auth-view:not(.is-hidden)', { timeout: 90_000 });
  await p.waitForTimeout(1200);
  await shot(p, `live-mobile-auth-dark-${width}`);
  await p.evaluate(() => localStorage.setItem('zaya.theme', 'light'));
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#auth-view:not(.is-hidden)', { timeout: 60_000 });
  await p.waitForTimeout(900);
  await shot(p, `live-mobile-auth-light-${width}`);
  await anon.close();

  // ---- signed in: chat + drawer
  const ctx = await ctxFor(width, 800, true);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#shell:not(.is-hidden)', { timeout: 90_000 });
  await page.waitForTimeout(1500);
  const item = (await page.$$('#conv-list .conv-item'))[0];
  if (item) {
    await item.click();
    await page.waitForTimeout(2000);
  }
  await shot(page, `live-mobile-chat-${width}`);
  await page.click('[data-action="open-sidebar"]');
  await page.waitForTimeout(600);
  await shot(page, `live-mobile-sidebar-${width}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // ---- admin visits
  await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.adm-tab[data-tab="visits"]', { timeout: 60_000 });
  await page.click('.adm-tab[data-tab="visits"]');
  await page.waitForTimeout(2200);
  await page.screenshot({ path: `${OUT}/live-mobile-admin-visits-${width}.png`, fullPage: true });
  console.log('shot live-mobile-admin-visits-' + width);
  await ctx.close();
}

await browser.close();
console.log('done');
