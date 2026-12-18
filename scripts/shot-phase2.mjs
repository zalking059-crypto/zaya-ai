import { chromium } from 'playwright';
import fs from 'node:fs';
import crypto from 'node:crypto';
const BASE = 'https://zaya-ai-bq3x.onrender.com';
const owner = fs.readFileSync('/tmp/owner-session.txt', 'utf8').trim();
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const report = [];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');

async function open({ width, height }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, extraHTTPHeaders: { 'x-zaya-nolog': '1' } });
  await context.addCookies([{ name: 'zaya_session', value: owner, domain: 'zaya-ai-bq3x.onrender.com', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' }]);
  const page = await context.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#wake', { state: 'detached', timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1200);
  return { page, context };
}

// ---- desktop dark
const { page } = await open({ width: 1440, height: 900 });
await page.evaluate(() => localStorage.setItem('zaya.theme', 'dark'));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
const item = (await page.$$('#conv-list .conv-item'))[0];
if (item) { await item.click(); await page.waitForTimeout(1800); }
const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const darkShot = await page.screenshot({ path: '/downloads/design-10-chat-dark.png' });
report.push(`dark bg=${darkBg} md5=${md5(darkShot).slice(0, 8)}`);

// sidebar open (desktop) with settings row
await page.screenshot({ path: '/downloads/design-11-sidebar-dark.png', clip: { x: 0, y: 0, width: 330, height: 900 } });
const sideNavVisible = await page.evaluate(() => {
  const el = document.querySelector('.side-nav');
  if (!el) return 'missing';
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? 'visible' : 'zero-size';
});
report.push(`side-nav=${sideNavVisible}`);

// icons rendered? check the use refs resolve to symbol with path
const iconsOk = await page.evaluate(() => {
  const uses = [...document.querySelectorAll('svg use')];
  let ok = 0, bad = [];
  for (const u of uses) {
    const id = u.getAttribute('href');
    if (!id) continue;
    if (document.querySelector(id)) ok++; else bad.push(id);
  }
  return { ok, bad };
});
report.push(`icons resolved=${iconsOk.ok} bad=${JSON.stringify(iconsOk.bad)}`);

// buttons close-up
const compose = await page.$('.composer, .composer-wrap, footer.composer');
if (compose) await compose.screenshot({ path: '/downloads/design-12-buttons-dark.png' });

// ---- light mode (real toggle)
await page.click('#theme-btn');
await page.waitForTimeout(900);
const theme = await page.evaluate(() => document.documentElement.dataset.theme);
const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const lightShot = await page.screenshot({ path: '/downloads/design-13-chat-light.png' });
report.push(`theme=${theme} lightBg=${lightBg} md5=${md5(lightShot).slice(0, 8)}`);
report.push(`light-differs-from-dark=${md5(lightShot) !== md5(darkShot)} bg-differs=${lightBg !== darkBg}`);
await page.screenshot({ path: '/downloads/design-14-sidebar-light.png', clip: { x: 0, y: 0, width: 330, height: 900 } });
await page.click('#theme-btn');
await page.waitForTimeout(600);
report.push(`restored=${await page.evaluate(() => document.documentElement.dataset.theme)}`);

// ---- mobile 390
const { page: m } = await open({ width: 390, height: 844 });
await m.evaluate(() => localStorage.setItem('zaya.theme', 'dark'));
await m.reload({ waitUntil: 'domcontentloaded' });
await m.waitForTimeout(1500);
const mItem = (await m.$$('#conv-list .conv-item'))[0];
if (mItem) { await mItem.click(); await m.waitForTimeout(1600); }
const geo = await m.evaluate(() => {
  const t = document.querySelector('#conv-title');
  const chip = document.querySelector('#provider-chip');
  const tr = t.getBoundingClientRect();
  const cs = getComputedStyle(t);
  const chipCs = chip ? getComputedStyle(chip) : null;
  return {
    title: { left: Math.round(tr.left), right: Math.round(tr.right), w: Math.round(tr.width), text: t.textContent.trim(), overflow: cs.textOverflow, visible: cs.visibility !== 'hidden' && tr.width > 0 },
    chipDisplay: chipCs ? chipCs.display : 'none-el',
    viewport: window.innerWidth,
    scrollW: document.documentElement.scrollWidth,
  };
});
report.push(`mobile title=${JSON.stringify(geo)}`);
await m.screenshot({ path: '/downloads/design-15-mobile-dark.png' });
await m.click('[data-action="open-sidebar"]');
await m.waitForTimeout(500);
await m.screenshot({ path: '/downloads/design-16-mobile-sidebar.png' });

await browser.close();
console.log(report.join('\n'));
