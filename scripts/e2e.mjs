/**
 * End-to-end test + screenshots for ZAYA AI.
 * Runs real Chrome against the running server, exercises the full flow and
 * writes screenshots for both languages and both themes.
 *
 *   node scripts/e2e.mjs            (expects the server on :4173)
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE_URL || 'http://localhost:4173';
const OUT = 'screenshots';
fs.mkdirSync(OUT, { recursive: true });

const problems = [];
const passes = [];

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
const page = await context.newPage();

page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('response', async (r) => {
  if (r.status() >= 400 && !r.url().endsWith('/api/auth/me')) {
    const body = await r.text().catch(() => '');
    problems.push(`http ${r.status()} ${r.url().replace('http://localhost:4173', '')} ${body.slice(0, 90)}`);
  }
});
page.on('console', (m) => {
  // /api/auth/me answers 401 for signed-out visitors by design
  if (m.type() === 'error' && !/401/.test(m.text())) problems.push(`console: ${m.text()}`);
});

async function step(name, fn) {
  try {
    await fn();
    passes.push(name);
    console.log(`PASS  ${name}`);
  } catch (err) {
    problems.push(`${name} -> ${err.message.split('\n')[0]}`);
    console.log(`FAIL  ${name}: ${err.message.split('\n')[0]}`);
  }
}

const shot = async (name, opts = {}) => {
  await page.screenshot({ path: `${OUT}/${name}.png`, ...opts });
  console.log(`shot  ${OUT}/${name}.png`);
};

const waitIdle = async (timeout = 30000) => {
  await page.waitForSelector('.msg-assistant .msg-actions [data-act="copy"]', { timeout });
  await page.waitForFunction(() => !document.querySelector('.caret') && !document.querySelector('.typing'), null, { timeout });
};

const email = `zyad.${Date.now()}@zaya.test`;
const password = 'ZayaTest2026!';

// domcontentloaded + an explicit readiness wait: the app now shows a waking
// state and pings the server first, so "networkidle" is the wrong signal here.
await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#wake', { state: 'detached', timeout: 60_000 }).catch(() => {});

await step('auth screen renders (Arabic, dark)', async () => {
  await page.waitForSelector('#auth-view:not(.is-hidden)');
  await page.waitForSelector('.auth-card');
  const dir = await page.getAttribute('html', 'dir');
  if (dir !== 'rtl') throw new Error(`expected rtl, got ${dir}`);
  await shot('01-auth-ar-dark');
});

await step('register a new account', async () => {
  await page.click('[data-auth-tab="register"]');
  await page.fill('input[name="name"]', 'Test User');
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await page.click('#auth-submit');
  await page.waitForSelector('#shell:not(.is-hidden)', { timeout: 15000 });
});

await step('privacy banner shown before first message', async () => {
  await page.waitForSelector('#privacy-banner:not(.is-hidden)', { timeout: 5000 });
  const text = await page.textContent('#privacy-banner p');
  if (!text || !text.includes('Gemini')) throw new Error('privacy notice text missing');
});

await step('dismiss privacy banner (persisted)', async () => {
  await page.click('[data-action="ack-privacy"]');
  await page.waitForSelector('#privacy-banner', { state: 'hidden', timeout: 3000 });
});

await step('send a message and receive a streamed markdown reply', async () => {
  await page.fill('#input', 'اكتب لي كود JavaScript لعدّاد بسيط واشرحه');
  await page.press('#input', 'Enter');
  await page.waitForSelector('.msg-user', { timeout: 8000 });
  await waitIdle(30000);
  const text = await page.textContent('.msg-assistant .bubble');
  if (!text || text.length < 40) throw new Error('reply too short');
});

await step('markdown + highlighted code block rendered', async () => {
  await page.waitForSelector('.msg-assistant .code-block code', { timeout: 5000 });
  const hasTokens = await page.evaluate(() => !!document.querySelector('.msg-assistant .code-block code .hljs-keyword, .msg-assistant .code-block code .hljs-string, .msg-assistant .code-block code span'));
  if (!hasTokens) throw new Error('code was not highlighted');
  await shot('02-chat-ar-dark');
});

await step('copy answer button works', async () => {
  await page.click('.msg-assistant [data-act="copy"]');
  await page.waitForSelector('.toast', { timeout: 4000 });
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  if (!clip || clip.length < 20) throw new Error('clipboard empty');
});

await step('conversation appears in sidebar with title', async () => {
  await page.waitForSelector('.conv-item', { timeout: 5000 });
  const count = await page.locator('.conv-item').count();
  if (count < 1) throw new Error('no conversation in sidebar');
  const title = (await page.textContent('.conv-item .conv-name')).trim();
  if (!title || title === 'محادثة جديدة') throw new Error(`title not derived: ${title}`);
});

await step('regenerate replaces the last answer', async () => {
  const before = await page.locator('.msg-assistant').count();
  await page.click('.msg-assistant [data-act="regen"]');
  await waitIdle(30000);
  const after = await page.locator('.msg-assistant').count();
  if (after !== before) throw new Error(`assistant count changed ${before} -> ${after}`);
});

await step('stop generation works', async () => {
  await page.fill('#input', 'اكتب لي مقال طويل جدًا عن تاريخ الحوسبة');
  await page.press('#input', 'Enter');
  await page.waitForTimeout(1100);
  await page.click('#stop-btn');
  await page.waitForSelector('.notice-stopped', { timeout: 8000 });
});

await step('rename conversation from the title', async () => {
  await page.click('#conv-title');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('محادثة الكود');
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    () => document.querySelector('#conv-title')?.textContent?.includes('محادثة الكود'),
    null,
    { timeout: 6000 }
  );
});

await step('switch to English (LTR)', async () => {
  await page.click('#lang-btn');
  await page.waitForFunction(() => document.documentElement.dir === 'ltr', null, { timeout: 5000 });
  const heading = await page.textContent('#empty-state .empty-title');
  if (!/mind|today/i.test(heading)) throw new Error(`english strings missing: ${heading}`);
  await page.waitForTimeout(300);
  await shot('03-chat-en-dark');
});

await step('switch to light theme', async () => {
  await page.click('#theme-btn');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light', null, { timeout: 4000 });
  await page.waitForTimeout(300);
  await shot('04-chat-en-light');
});

await step('back to Arabic in light theme', async () => {
  await page.click('#lang-btn');
  await page.waitForFunction(() => document.documentElement.dir === 'rtl', null, { timeout: 4000 });
  await page.waitForTimeout(300);
  await shot('05-chat-ar-light');
});

await step('settings modal opens and shows privacy notice', async () => {
  await page.click('.top-actions [data-action="open-settings"]');
  await page.waitForSelector('#settings-modal:not(.is-hidden)', { timeout: 4000 });
  const notice = await page.textContent('#settings-modal .privacy-note');
  if (!notice.includes('Gemini')) throw new Error('settings privacy notice missing');
  await page.waitForTimeout(250);
  await shot('06-settings-ar-light');
  await page.click('[data-action="close-settings"]');
});

await step('reload keeps the session and the conversation', async () => {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#wake', { state: 'detached', timeout: 60_000 }).catch(() => {});
  await page.waitForSelector('#shell:not(.is-hidden)', { timeout: 8000 });
  await page.waitForSelector('.conv-item', { timeout: 6000 });
  await page.click('.conv-item');
  await page.waitForSelector('.msg-user', { timeout: 6000 });
  const msgs = await page.locator('.msg').count();
  if (msgs < 2) throw new Error('messages did not persist');
});

await step('back to dark theme for the final shot', async () => {
  await page.click('#theme-btn');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 4000 });
  await page.waitForTimeout(250);
  await shot('07-chat-ar-dark-final');
});

await step('mobile layout + sidebar drawer', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await shot('08-mobile-ar-dark');
  await page.click('[data-action="open-sidebar"]');
  await page.waitForTimeout(450);
  await shot('09-mobile-sidebar-ar-dark');
  await page.click('[data-action="close-sidebar"]');
  await page.setViewportSize({ width: 1440, height: 900 });
});

await step('PWA: manifest, icons and service worker', async () => {
  const manifest = await page.evaluate(async () => {
    const res = await fetch('/manifest.webmanifest');
    return { status: res.status, body: await res.json() };
  });
  if (manifest.status !== 200) throw new Error('manifest not served');
  if (!manifest.body.icons?.length) throw new Error('manifest has no icons');
  const sw = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return !!reg.active;
  });
  if (!sw) throw new Error('service worker not active');
  const icons = await page.evaluate(async () => {
    const out = [];
    for (const i of ['/assets/icons/icon-192.png', '/assets/icons/icon-512.png', '/assets/icons/maskable-512.png']) {
      const r = await fetch(i);
      out.push(r.status);
    }
    return out;
  });
  if (icons.some((s) => s !== 200)) throw new Error(`icons not served: ${icons}`);
});

await step('delete conversation works', async () => {
  const count = await page.locator('.conv-item').count();
  await page.hover('.conv-item');
  await page.click('.conv-item [data-act="delete"]');
  await page.waitForSelector('.modal-card.small', { timeout: 4000 });
  await page.click('.dlg-actions [data-dlg="ok"]');
  await page.waitForFunction(
    (n) => document.querySelectorAll('.conv-item').length < n,
    count,
    { timeout: 6000 }
  );
});

await step('logout returns to auth screen', async () => {
  await page.click('.top-actions [data-action="open-settings"]');
  await page.click('[data-action="logout"]');
  await page.click('.dlg-actions [data-dlg="ok"]');
  await page.waitForSelector('#auth-view:not(.is-hidden)', { timeout: 6000 });
});

await browser.close();

const result = { base: BASE, passes: passes.length, problems, at: new Date().toISOString() };
fs.writeFileSync(`${OUT}/e2e-result.json`, JSON.stringify(result, null, 2));
console.log('\n=== RESULT ===');
console.log(`passed: ${passes.length}`);
console.log(`problems: ${problems.length}`);
for (const p of problems) console.log(' -', p);
process.exit(problems.length ? 1 : 0);
