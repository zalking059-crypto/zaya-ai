/**
 * End-to-end check of the PDF feature against a running server.
 * Registers a throwaway @zaya.test account, asks for a PDF in chat, downloads
 * the file, and prints what came back. Run against localhost or the live site:
 *   node scripts/test-pdf-chat.mjs http://localhost:4321
 */
import fs from 'node:fs';

const base = (process.argv[2] || 'http://localhost:4321').replace(/\/$/, '');
const email = `pdf-test-${Date.now().toString(36)}@zaya.test`;
const password = 'ZayaTest!2026';

const jar = new Map();
const cookieHeader = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
function absorb(res) {
  const raw = res.headers.getSetCookie?.() || [];
  for (const c of raw) {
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
  body: { name: 'PDF Test', email, password, lang: 'ar' },
});
out.register = res.status;
if (!res.ok) {
  console.log(JSON.stringify({ ...out, body: await res.text() }, null, 2));
  process.exit(1);
}
const me = await res.json();
out.userId = me.user?.id || me.id || null;

// Ask for a PDF the way a user would.
const ask = 'اعمل لي ملف PDF عن فوائد القراءة اليومية';
res = await call('/api/chat', { method: 'POST', body: { content: ask } });
out.chatStatus = res.status;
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

out.eventTypes = [...new Set(events.map((e) => e.type))];
const done = events.find((e) => e.type === 'done');
const error = events.find((e) => e.type === 'error');
if (error) out.error = error;
out.content = done?.message?.content || '';
out.conversationId = events.find((e) => e.type === 'start')?.conversation?.id || null;

const marker = /\[\[pdf:([A-Za-z0-9_]+)\|([^\]|]*)\|(\d+)\]\]/.exec(out.content);
out.marker = marker ? { id: marker[1], title: decodeURIComponent(marker[2]), bytes: Number(marker[3]) } : null;

if (marker) {
  const file = await call(`/api/pdf/${marker[1]}`);
  out.downloadStatus = file.status;
  out.downloadType = file.headers.get('content-type');
  out.downloadDisposition = file.headers.get('content-disposition');
  const buf = Buffer.from(await file.arrayBuffer());
  out.downloadedBytes = buf.length;
  out.isPdf = buf.subarray(0, 5).toString('latin1') === '%PDF-';
  const path = '/downloads/pdf-chat-e2e.pdf';
  fs.writeFileSync(path, buf);
  out.savedTo = path;

  // A second user must not be able to read this file.
  const other = new Map(jar);
  jar.clear();
  const otherEmail = `pdf-other-${Date.now().toString(36)}@zaya.test`;
  const r2 = await call('/api/auth/register', {
    method: 'POST',
    body: { name: 'Other', email: otherEmail, password, lang: 'ar' },
  });
  out.otherRegister = r2.status;
  const foreign = await call(`/api/pdf/${marker[1]}`);
  out.foreignAccess = foreign.status;
  for (const [k, v] of other) jar.set(k, v);
  const anon = await fetch(`${base}/api/pdf/${marker[1]}`);
  out.anonymousAccess = anon.status;
}

out.cleanup = { email, otherEmail: `pdf-other-*@zaya.test` };
console.log(JSON.stringify(out, null, 2));
