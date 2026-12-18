/**
 * Service-worker regression test, against the live site:
 * with an active service worker, /admin must still serve the real admin page
 * (not the cached chat shell) and the visits tab must be there.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'https://zaya-ai-bq3x.onrender.com';
const owner = fs.readFileSync('/tmp/owner-session.txt', 'utf8').trim();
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
const context = await browser.newContext({ viewport: { width: 1440, height: 980 }, deviceScaleFactor: 2, extraHTTPHeaders: { 'x-zaya-nolog': '1' } });
await context.addCookies([
  { name: 'zaya_session', value: owner, domain: 'zaya-ai-bq3x.onrender.com', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
]);
const page = await context.newPage();

// 1. first visit: register the worker
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#wake', { state: 'detached', timeout: 60_000 }).catch(() => {});
await page.waitForTimeout(2500);
const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
const version = await page.evaluate(async () => {
  const keys = await caches.keys();
  return keys.join(',');
});
console.log('controller active:', controlled, '| caches:', version);
if (!controlled) fail('service worker did not take control');
else pass('service worker controls the page');
if (version.includes('zaya-v5')) pass('new cache version zaya-v5 installed');
else fail('cache version is not zaya-v5: ' + version);

// 2. same tab, navigate to /admin through the worker
await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
const admin = await page.evaluate(() => ({
  title: document.title,
  hasAdminShell: !!document.querySelector('.adm-tabs'),
  hasChatShell: !!document.querySelector('#shell, #auth-view'),
  tabs: [...document.querySelectorAll('.adm-tab')].map((b) => b.textContent.trim()),
  visitsPanel: !!document.querySelector('[data-panel="visits"]'),
  kindSelect: !!document.querySelector('#visit-kind'),
}));
console.log('admin page:', JSON.stringify(admin));
if (admin.hasAdminShell) pass('/admin served the admin page with an active service worker');
else fail('/admin did not render the admin shell (title: ' + admin.title + ')');
if (admin.tabs.some((t) => t.includes('الزيارات'))) pass('visits tab present in the DOM');
else fail('visits tab missing: ' + admin.tabs.join(' / '));
if (admin.kindSelect) pass('type filter (النوع) present');
else fail('type filter missing');

// 3. the tab actually opens and loads rows from the API
await page.click('.adm-tab[data-tab="visits"]');
await page.waitForTimeout(2500);
const rows = await page.evaluate(() => ({
  count: document.querySelectorAll('#visit-table tbody tr').length,
  header: [...document.querySelectorAll('#visit-table thead th')].map((t) => t.textContent.trim()),
  cards: document.querySelectorAll('#visit-cards .stat').length,
  body: document.querySelector('#visit-table tbody').innerText.slice(0, 120),
}));
console.log('visits tab:', JSON.stringify(rows));
if (rows.count > 0 && !rows.body.includes('مفيش نتائج')) pass('visits table rendered rows (' + rows.count + ')');
else fail('visits table is empty');
if (rows.cards === 8) pass('8 summary cards rendered');
else fail('cards rendered: ' + rows.cards);
await page.screenshot({ path: '/downloads/admin-after-sw-fix.png', fullPage: true });

console.log('\nproblems:', problems.length);
await browser.close();
process.exit(problems.length ? 1 : 0);
