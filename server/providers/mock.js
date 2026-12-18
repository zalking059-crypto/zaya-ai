/**
 * Mock provider - used when no API key is configured.
 * It streams a realistic bilingual answer so the whole product (streaming,
 * stop, regenerate, markdown, code highlighting) can be exercised end to end.
 * It is clearly labelled "demo" in the UI so nobody mistakes it for a real model.
 */

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      },
      { once: true }
    );
  });

const isArabic = (text) => /[\u0600-\u06FF]/.test(text || '');

const wantsCode = (text) =>
  /(code|كود|برمج|دالة|function|script|javascript|python|react|api|sql|html|css|سكربت|مثال برمجي)/i.test(text || '');

function buildReply(userText, lang) {
  const topic = (userText || '').trim().replace(/\s+/g, ' ').slice(0, 90);
  if (lang === 'ar') {
    return [
      `أهلاً 👋 وصلتني رسالتك عن: **${topic || 'موضوعك'}**.`,
      '',
      'خليني أجاوبك بشكل مرتب ومباشر:',
      '',
      '1. **الفكرة الأساسية** — دي النسخة التجريبية (demo mode) من ZAYA AI، وبتشتغل بنفس مسار المحادثة الحقيقي بالكامل: نفس الـ backend، نفس الحفظ، نفس الـ streaming.',
      '2. **اللي ناقص** — بس مفتاح الـ API بتاع المزوّد. أول ما يتحط في السيرفر، الإجابات دي تبقى من الموديل الحقيقي.',
      '3. **اللي بيشتغل دلوقتي** — المحادثات بتتحفظ، الأكواد بتتلوّن، وتقدر توقف التوليد وتعيد توليد الإجابة.',
      '',
      wantsCode(userText)
        ? ['## مثال كود', '', '```js', '// مثال بسيط: طلب لموديل عبر الـ backend الآمن', 'const res = await fetch("/api/chat", {', '  method: "POST",', '  headers: { "Content-Type": "application/json" },', '  body: JSON.stringify({ conversationId, content: "مرحبا" })', '});', 'console.log(res.status);', '```', ''].join('\n')
        : '',
      '> ملاحظة: الوضع التجريبي بيولّد نص ثابت الشكل عشان تجرب الواجهة، مش إجابة موديل حقيقية.',
      '',
      'عايزني أكمل في حاجة معينة؟',
    ]
      .filter(Boolean)
      .join('\n');
  }
  return [
    `Hi 👋 I got your message about: **${topic || 'your question'}**.`,
    '',
    'Here is a straight answer:',
    '',
    '1. **The core idea** — this is ZAYA AI running in demo mode. It uses the exact same path a real reply takes: same backend, same persistence, same streaming.',
    '2. **What is missing** — only the provider API key. Once it is set on the server, these replies come from the real model.',
    '3. **What already works** — chats are saved, code is highlighted, and you can stop or regenerate a reply.',
    '',
    wantsCode(userText)
      ? ['## Example code', '', '```js', '// Minimal request through the secure backend', 'const res = await fetch("/api/chat", {', '  method: "POST",', '  headers: { "Content-Type": "application/json" },', '  body: JSON.stringify({ conversationId, content: "Hello" })', '});', 'console.log(res.status);', '```', ''].join('\n')
      : '',
    '> Note: demo mode produces a fixed-shape answer so you can test the interface. It is not a real model reply.',
    '',
    'Want me to go deeper on anything?',
  ]
    .filter(Boolean)
    .join('\n');
}

export function createMockProvider() {
  return {
    name: 'mock',
    mode: 'mock',
    model: 'zaya-demo',
    async stream({ messages, signal, onDelta }) {
      const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
      const text = buildReply(lastUser, isArabic(lastUser) ? 'ar' : 'en');
      // Chunk on word boundaries, like a token stream.
      const chunks = text.match(/\S+\s*|\s+/g) || [text];
      await sleep(320, signal);
      let sent = '';
      for (const chunk of chunks) {
        if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        onDelta(chunk);
        sent += chunk;
        await sleep(chunk.trim().length > 6 ? 34 : 18, signal);
      }
      return { text: sent, usage: { prompt_tokens: null, completion_tokens: null } };
    },
  };
}
