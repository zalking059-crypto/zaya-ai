/** Local visual check: the usage line under the composer and the admin usage tab. */
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL || 'http://localhost:4240';
const OUT = '/downloads';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });

const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#auth-view:not(.is-hidden)', { timeout: 20000 });
await page.fill('input[name="email"]', 'shot@zaya.test');
await page.fill('input[name="password"]', 'Passw0rd!23');
await page.click('#auth-submit');
await page.waitForSelector('#shell:not(.is-hidden)', { timeout: 20000 });
await page.waitForTimeout(1500);
const meter = await page.evaluate(() => {
  const line = document.querySelector('#usage-line');
  return { hidden: line.hidden, text: document.querySelector('#usage-text')?.textContent };
});
console.log('meter:', JSON.stringify(meter));
await page.screenshot({ path: `${OUT}/usage-meter-local.png` });

// admin usage tab: promote this account with SQL first (done by the caller)
const res = await page.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'shot@zaya.test', password: 'Passw0rd!23' },
});
console.log('login for admin:', res.status());
await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.adm-tab[data-tab="usage"]', { timeout: 20000 });
await page.click('.adm-tab[data-tab="usage"]');
await page.waitForTimeout(1500);
const panel = await page.evaluate(() => ({
  cards: document.querySelectorAll('#usage-cards .stat').length,
  codes: document.querySelector('#usage-codes')?.innerText.slice(0, 60),
  limits: document.querySelectorAll('#usage-limits tbody tr').length,
}));
console.log('admin panel:', JSON.stringify(panel));
await page.screenshot({ path: `${OUT}/usage-admin-local.png`, fullPage: true });
await browser.close();
