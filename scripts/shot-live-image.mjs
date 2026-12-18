import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'https://zaya-ai-bq3x.onrender.com';
const CONV = fs.readFileSync('/tmp/live-conv.txt', 'utf8').trim();
const shots = [];

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
const page = await context.newPage();
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await page.evaluate(() => {
  localStorage.setItem('zaya.lang', 'ar');
  localStorage.setItem('zaya.theme', 'dark');
});
const login = await page.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'imagelive@zaya.test', password: 'LiveTest2026!' },
});
console.log('login', login.status());
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#wake', { state: 'detached', timeout: 60_000 }).catch(() => {});
await page.waitForTimeout(1500);

const item = (await page.$(`[data-conv-id="${CONV}"]`)) || (await page.$$('#conv-list > *'))[0];
if (item) await item.click();

await page.waitForSelector('.msg-assistant img', { timeout: 45_000 });
await page.waitForTimeout(1500);
const info = await page.evaluate(() => {
  const img = document.querySelector('.msg-assistant img');
  return img ? { w: img.naturalWidth, h: img.naturalHeight, src: img.getAttribute('src') } : null;
});
console.log('image element:', JSON.stringify(info));
await page.screenshot({ path: '/downloads/live-image-01-chat.png' });
shots.push('live-image-01-chat.png');

const clip = await page.evaluate(() => {
  const r = document.querySelector('.composer').getBoundingClientRect();
  return { x: Math.max(0, r.x - 10), y: Math.max(0, r.y - 10), width: Math.min(r.width + 20, 1280), height: r.height + 24 };
});
await page.screenshot({ path: '/downloads/live-image-02-composer.png', clip });
shots.push('live-image-02-composer.png');

await browser.close();
console.log(JSON.stringify(shots));
