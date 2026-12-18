/**
 * Visual proof of the button loading state, taken from the live site.
 * The class is applied by hand here because a real save finishes in <300ms.
 */
import { chromium } from 'playwright';

const BASE = 'https://zaya-ai-bq3x.onrender.com';
const OUT = '/downloads';

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage();
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#wake', { state: 'detached', timeout: 60_000 }).catch(() => {});
await page.waitForSelector('#auth-view:not(.is-hidden)', { timeout: 20000 });
await page.waitForTimeout(600);

// auth submit in its loading state
await page.evaluate(() => {
  const btn = document.querySelector('#auth-submit');
  btn.classList.add('is-loading');
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
});
await page.waitForTimeout(400);
const spinner = await page.evaluate(() => {
  const btn = document.querySelector('#auth-submit');
  const after = getComputedStyle(btn, '::after');
  const r = btn.getBoundingClientRect();
  return {
    width: Math.round(r.width),
    height: Math.round(r.height),
    color: getComputedStyle(btn).color,
    afterContent: after.content,
    afterWidth: after.width,
    afterAnimation: after.animationName,
    ariaBusy: btn.getAttribute('aria-busy'),
  };
});
console.log('spinner state:', JSON.stringify(spinner));
const card = await page.$('.auth-card');
await (card || page).screenshot({ path: `${OUT}/buttons-loading-auth.png` });
await page.evaluate(() => {
  const btn = document.querySelector('#auth-submit');
  btn.classList.remove('is-loading');
  btn.disabled = false;
  btn.removeAttribute('aria-busy');
});

// settings save button in its loading state
const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, extraHTTPHeaders: { 'x-zaya-nolog': '1' } });
const p2 = await ctx2.newPage();
const res = await p2.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'ztest.buttons@zaya.test', password: 'Passw0rd!23' },
});
if (!res.ok()) {
  await p2.request.post(`${BASE}/api/auth/register`, {
    data: { name: 'Test Buttons', email: 'ztest.buttons@zaya.test', password: 'Passw0rd!23' },
  });
}
await p2.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await p2.waitForSelector('#shell:not(.is-hidden)', { timeout: 30000 });
await p2.click('.top-actions [data-action="open-settings"]');
await p2.waitForSelector('#settings-modal:not(.is-hidden), .modal-card', { timeout: 8000 }).catch(() => {});
await p2.waitForTimeout(600);
await p2.evaluate(() => {
  const btn = document.querySelector('#save-settings');
  if (btn) {
    btn.classList.add('is-loading');
    btn.disabled = true;
  }
});
await p2.waitForTimeout(400);
const modal = await p2.$('.modal-card');
await (modal || p2).screenshot({ path: `${OUT}/buttons-loading-settings.png` });

console.log('shots: buttons-loading-auth.png, buttons-loading-settings.png');
await browser.close();
