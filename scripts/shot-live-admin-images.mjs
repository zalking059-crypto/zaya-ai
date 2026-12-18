import { chromium } from 'playwright';

const BASE = 'https://zaya-ai-bq3x.onrender.com';
const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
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
const res = await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
console.log('/admin', res.status());
await page.waitForSelector('#stat-cards .stat', { timeout: 60_000 });
await page.click('[data-tab="users"]');
await page.waitForTimeout(800);
const rows = await page.$$eval('#user-table tbody tr', (trs) =>
  trs.map((tr) => Array.from(tr.children).map((td) => td.textContent.trim()))
);
console.log(JSON.stringify(rows));
await page.screenshot({ path: '/downloads/live-image-03-admin-users.png' });
await browser.close();
