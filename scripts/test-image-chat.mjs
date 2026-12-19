/**
 * End-to-end check of image generation against a running server.
 *   node scripts/test-image-chat.mjs http://localhost:4321
 */
import fs from 'node:fs';

const base = (process.argv[2] || 'http://localhost:4321').replace(/\/$/, '');
const email = `img-test-${Date.now().toString(36)}@zaya.test`;
const password = 'ZayaTest!2026';
const jar = new Map();
const cookieHeader = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
function absorb(res) {
  for (const c of res.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    jar.set(pair.slice(0, i), pair.slice(i + 1));
  }
}
async function call(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(jar.size ? { cookie: cookieHeader() } : {}),
      'x-zaya-nolog': '1',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  absorb(res);
  return res;
}

const out = { base, email };
let res = await call('/api/auth/register', {
  method: 'POST',
  body: { name: 'Image Test', email, password, lang: 'ar' },
});
out.register = res.status;

const asks = ['اعمل لي صورة قطة زرقاء هادية', 'draw me an image of a lighthouse at sunset'];
out.images = [];

for (const ask of asks) {
  res = await call('/api/chat', { method: 'POST', body: { content: ask } });
  const raw = await res.text();
  const events = raw
    .split('\n\n')
    .map((chunk) => chunk.split('\n').find((l) => l.startsWith('data:')))
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line.slice(5).trim());
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  const error = events.find((e) => e.type === 'error');
  const done = events.find((e) => e.type === 'done');
  const marker = /\[\[img:([A-Za-z0-9_]+)\|(\d+)\]\]/.exec(done?.message?.content || '');
  const row = { ask, chatStatus: res.status, error: error || null, marker: marker ? { id: marker[1], bytes: Number(marker[2]) } : null };

  if (marker) {
    const file = await call(`/api/image/${marker[1]}`);
    row.status = file.status;
    row.type = file.headers.get('content-type');
    const buf = Buffer.from(await file.arrayBuffer());
    row.bytes = buf.length;
    row.savedTo = `/downloads/img-chat-${out.images.length + 1}.jpg`;
    fs.writeFileSync(row.savedTo, buf);
  }
  out.images.push(row);
}

console.log(JSON.stringify(out, null, 2));
