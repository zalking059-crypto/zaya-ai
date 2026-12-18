import { chromium } from 'playwright';
const BASE = 'http://localhost:4173';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage();
const pending = new Set();
p.on('request', r => pending.add(r.url()));
p.on('requestfinished', r => pending.delete(r.url()));
p.on('requestfailed', r => pending.delete(r.url()));
const t0 = Date.now();
try { await p.goto(BASE, { waitUntil: 'networkidle', timeout: 12000 }); console.log('networkidle after', Date.now()-t0, 'ms'); }
catch { console.log('networkidle FAILED after', Date.now()-t0, 'ms'); }
console.log('still pending:', [...pending].slice(0,10));
await b.close();
