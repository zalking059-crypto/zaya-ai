import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = 'https://zaya-ai-bq3x.onrender.com';
const tok = fs.readFileSync('/tmp/owner-session.txt', 'utf8').trim();
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--disable-dev-shm-usage'] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 980 }, deviceScaleFactor: 2, extraHTTPHeaders: { 'x-zaya-nolog': '1' } });
await ctx.addCookies([{ name: 'zaya_session', value: tok, domain: 'zaya-ai-bq3x.onrender.com', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' }]);
const p = await ctx.newPage();
await p.goto(BASE + '/admin', { waitUntil: 'domcontentloaded' });
await p.waitForSelector('.adm-tab', { timeout: 40000 });
await p.waitForTimeout(2500);
const st = await p.evaluate(() => ({
  title: document.title,
  tabs: [...document.querySelectorAll('.adm-tab')].map(t => t.textContent.trim()),
  cards: [...document.querySelectorAll('#stat-cards .stat')].map(s => s.innerText.replace(/\n/g,' ')),
  usersRows: [...document.querySelectorAll('#user-table tbody tr')].map(r => r.innerText.replace(/\t/g,' | ').slice(0,90)),
}));
console.log(JSON.stringify(st, null, 1));
await p.screenshot({ path: '/downloads/admin-restored-1440.png', fullPage: true });
// mobile too
const m = await (await b.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'x-zaya-nolog': '1' } })).newPage();
await m.context().addCookies([{ name: 'zaya_session', value: tok, domain: 'zaya-ai-bq3x.onrender.com', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' }]);
await m.goto(BASE + '/admin', { waitUntil: 'domcontentloaded' });
await m.waitForSelector('.adm-tab', { timeout: 40000 });
await m.waitForTimeout(2000);
await m.screenshot({ path: '/downloads/admin-restored-390.png', fullPage: true });
console.log('shots done');
await b.close();
