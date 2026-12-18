import { chromium } from 'playwright';
const BASE = 'http://localhost:4173';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage();
p.on('response', r => { if (r.url().includes('/api/ping')) console.log('ping response', r.status()); });
p.on('requestfailed', r => console.log('failed', r.url(), r.failure()?.errorText));
await p.goto(BASE, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(4000);
const out = await p.evaluate(async () => {
  try { const r = await fetch('/api/ping', { cache: 'no-store' }); return { status: r.status, ok: r.ok, body: (await r.text()).slice(0,80) }; }
  catch (e) { return { error: String(e) }; }
});
console.log('manual fetch:', JSON.stringify(out));
console.log('wake overlay count:', await p.locator('#wake').count());
await b.close();
