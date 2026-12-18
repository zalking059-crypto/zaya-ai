import { chromium } from 'playwright';
const BASE = 'http://localhost:4173';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
const p = await ctx.newPage();
p.on('console', (m) => console.log('CONSOLE', m.type(), m.text().slice(0, 240)));
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.click('[data-auth-tab="register"]');
await p.fill('input[name="name"]', 'Test User');
await p.fill('input[name="email"]', `dbg.${Date.now()}@zaya.test`);
await p.fill('input[name="password"]', 'ZayaTest2026!');
await p.click('#auth-submit');
await p.waitForSelector('#shell:not(.is-hidden)');
console.log(
  'libs:',
  await p.evaluate(() => ({
    marked: typeof window.marked,
    parse: typeof window.marked?.parse,
    purify: typeof window.DOMPurify?.sanitize,
    hljs: typeof window.hljs?.highlightElement,
  }))
);
console.log('banner class before:', await p.getAttribute('#privacy-banner', 'class'));
await p.click('[data-action="ack-privacy"]');
await p.waitForTimeout(500);
console.log('banner class after:', await p.getAttribute('#privacy-banner', 'class'));
await p.fill('#input', 'اكتب كود بسيط');
await p.press('#input', 'Enter');
await p.waitForTimeout(7000);
console.log('thread html length:', (await p.innerHTML('#thread')).length);
console.log('assistant count:', await p.locator('.msg-assistant').count());
console.log('bubble text:', JSON.stringify((await p.textContent('.msg-assistant .bubble'))?.slice(0, 160)));
console.log('html:', (await p.innerHTML('#thread')).slice(0, 600));
await p.screenshot({ path: '/tmp/dbg1.png' });
await p.click('#theme-btn');
await p.waitForTimeout(400);
console.log('theme:', await p.evaluate(() => document.documentElement.dataset.theme));
await b.close();
