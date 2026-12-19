/**
 * End-to-end check of chat file uploads.
 *   node scripts/test-upload-chat.mjs http://localhost:4321
 */
import fs from 'node:fs';

const base = (process.argv[2] || 'http://localhost:4321').replace(/\/$/, '');
const email = `up-test-${Date.now().toString(36)}@zaya.test`;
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
let res = await call('/api/auth/register', { method: 'POST', body: { name: 'Upload Test', email, password, lang: 'ar' } });
out.register = res.status;

// 1) a small text file
const text = 'اسم المشروع: ZAYA AI\nالهدف: مساعد ذكي عربي وإنجليزي\nالميزانية: 1000 جنيه\n';
res = await call('/api/upload', {
  method: 'POST',
  body: { name: 'notes.txt', mime: 'text/plain', data: Buffer.from(text, 'utf8').toString('base64') },
});
out.textUploadStatus = res.status;
const textRow = await res.json().catch(() => null);
out.textUpload = textRow;

// 2) an image
const imgPath = '/downloads/img-chat-1.jpg';
if (fs.existsSync(imgPath)) {
  res = await call('/api/upload', {
    method: 'POST',
    body: { name: 'photo.jpg', mime: 'image/jpeg', data: fs.readFileSync(imgPath).toString('base64') },
  });
  out.imageUploadStatus = res.status;
  out.imageUpload = await res.json().catch(() => null);
}

// 3) a refused type
res = await call('/api/upload', {
  method: 'POST',
  body: { name: 'clip.mp4', mime: 'video/mp4', data: Buffer.from('x'.repeat(2048)).toString('base64') },
});
out.refusedStatus = res.status;
out.refusedBody = await res.json().catch(() => null);

// 4) chat with the text file attached
if (textRow?.id) {
  res = await call('/api/chat', { method: 'POST', body: { content: 'لخّص الملف ده', fileId: textRow.id } });
  out.chatStatus = res.status;
  const raw = await res.text();
  const events = raw
    .split('\n\n')
    .map((c) => c.split('\n').find((l) => l.startsWith('data:')))
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l.slice(5).trim());
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  out.chatEventTypes = [...new Set(events.map((e) => e.type))];
  const user = events.find((e) => e.type === 'user');
  out.userMessage = user?.message?.content || null;
  out.done = events.find((e) => e.type === 'done')?.message?.content?.slice(0, 160) || null;
  out.error = events.find((e) => e.type === 'error') || null;
}

// 5) another user cannot read the file
const otherJar = new Map(jar);
jar.clear();
await call('/api/auth/register', { method: 'POST', body: { name: 'Other', email: `up-other-${Date.now().toString(36)}@zaya.test`, password, lang: 'ar' } });
if (textRow?.id) {
  const foreign = await call(`/api/upload/${textRow.id}`);
  out.foreignRead = foreign.status;
}
for (const [k, v] of otherJar) jar.set(k, v);
if (textRow?.id) {
  const own = await call(`/api/upload/${textRow.id}`);
  out.ownRead = own.status;
}

console.log(JSON.stringify(out, null, 2));
