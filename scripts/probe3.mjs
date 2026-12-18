import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
await p.goto('http://localhost:4173', { waitUntil: 'networkidle' });
await p.click('[data-auth-tab="register"]');
await p.fill('input[name="name"]', 'Tester');
await p.fill('input[name="email"]', `p3.${Date.now()}@zaya.test`);
await p.fill('input[name="password"]', 'ZayaTest2026!');
await p.click('#auth-submit');
await p.waitForSelector('#shell:not(.is-hidden)', { timeout: 15000 });
await p.click('[data-action="ack-privacy"]');
await p.click('#theme-btn');
await p.waitForTimeout(600);
console.log(
  await p.evaluate(() => {
    const cs = (sel) => getComputedStyle(document.querySelector(sel));
    return {
      theme: document.documentElement.dataset.theme,
      bg: cs('body').backgroundColor,
      sidebar: cs('.sidebar').backgroundColor,
      topbar: cs('.topbar').backgroundColor,
      bg2: getComputedStyle(document.documentElement).getPropertyValue('--bg-2').trim(),
      supports: CSS.supports('background', 'color-mix(in srgb, #fff 78%, transparent)'),
    };
  })
);
await p.screenshot({ path: '/tmp/light-check.png' });
await b.close();
