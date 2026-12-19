/**
 * Image generation for chat.
 *
 * Provider: Pollinations (https://image.pollinations.ai). Chosen because it
 * needs no account, no API key and no paid plan, it accepts Arabic prompts
 * directly, and it returns a real JPEG over a plain GET. The server fetches the
 * bytes itself, so the page never talks to a third party (the site's CSP only
 * allows same-origin images) and the image keeps working after the fact.
 *
 * Nothing the user writes is executed: the prompt is URL-encoded into a query
 * string and the response is checked for type and size before it is stored.
 */
import { geminiImage } from './gemini.js';

export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGE_BASE = 'https://image.pollinations.ai/prompt';
export const IMAGE_SIZE = 1024;

const ACTION_RE =
  /(اعمل|أعمل|إعمل|اعملي|ارسم|إرسم|ارسملی|ارسملي|صمم|صمّمي|ولد|ولّد|طلع|جهز|خليك|رسم|make|create|generate|draw|design|paint|render|show me|give me)/i;
const IMAGE_TOKEN =
  /(صورة|صوره|صور|رسمة|رسمه|رسم|لوحة|ايقونة|أيقونة|خلفية|بوستر|إعلان|اعلان|image|images|picture|pic|photo|illustration|drawing|artwork|poster|logo|icon|wallpaper)/i;

/** Does this message ask for an image? Needs both a picture word and a verb. */
export function isImageRequest(text) {
  const value = String(text || '');
  if (!value.trim()) return false;
  return IMAGE_TOKEN.test(value) && ACTION_RE.test(value);
}

/** Drop the "make me an image of" framing so the prompt is about the picture. */
export function imagePromptFrom(text) {
  const value = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  const stripped = value
    .replace(/^(please\s+)?(make|create|generate|draw|design|paint|render|show me|give me)\s+(me\s+)?(an?\s+)?(image|picture|pic|photo|illustration|drawing|artwork|poster)\s*(of|for|about)?\s*/i, '')
    .replace(/^(من فضلك\s+)?(اعمل|أعمل|إعمل|اعملي|ارسم|إرسم|ارسملي|صمم|صمّمي|ولّد|ولّدلي|طلع|جهز)\s*(لي|لى)?\s*(صورة|صوره|رسمة|رسمه|لوحة|بوستر|ايقونة|أيقونة|خلفية)?\s*(عن|لـ|ل|من|بتاعة|لحاجة اسمها)?\s*/i, '')
    .trim();
  return (stripped || value).slice(0, 800);
}

/** URL for one generation. `seed` keeps repeats of the same prompt varied. */
export function imageUrl(prompt, { width = IMAGE_SIZE, height = IMAGE_SIZE, seed = null, model = null } = {}) {
  const q = new URLSearchParams({
    width: String(width),
    height: String(height),
    nologo: 'true',
    seed: String(seed ?? Math.floor(Math.random() * 1_000_000)),
  });
  if (model) q.set('model', model);
  return `${IMAGE_BASE}/${encodeURIComponent(prompt)}?${q.toString()}`;
}

const looksLikeImage = (buf, type) => {
  if (!buf || buf.length < 1024) return false;
  if (type && /^image\//i.test(type)) return true;
  const head = buf.subarray(0, 4);
  const isJpeg = head[0] === 0xff && head[1] === 0xd8;
  const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  return isJpeg || isPng;
};

/**
 * Generate one image and return its bytes.
 * @param {string} prompt
 * @param {{signal?: AbortSignal, timeoutMs?: number}} opts
 * @returns {Promise<{buffer: Buffer, mime: string, prompt: string, width: number, height: number}>}
 */
const PROMPT_SYSTEM = [
  'You turn a user request into ONE short English prompt for an image generator.',
  'Reply with the prompt only: one line, under 200 characters, no quotes, no explanation.',
  'Describe the subject, the style and the mood. Keep the user intent exactly; never add text, watermarks or logos.',
  'If the request is vague, pick a clear, tasteful interpretation.',
].join(' ');

/**
 * Rewrite the user's request as a clean English image prompt.
 * Falls back to the raw request when the text model is unavailable, so an image
 * request never fails because of this step.
 */
export async function buildImagePrompt(provider, userText, { signal, model = null } = {}) {
  const raw = String(userText || '').trim();
  if (!provider?.stream) return raw;
  let text = '';
  try {
    const result = await provider.stream({
      messages: [
        { role: 'system', content: PROMPT_SYSTEM },
        { role: 'user', content: raw.slice(0, 600) },
      ],
      signal,
      model: model || undefined,
      onDelta: (piece) => {
        text += piece;
      },
    });
    if (result?.text && result.text.length > text.length) text = result.text;
  } catch {
    return raw;
  }
  const line = String(text || '')
    .split(/\n+/)
    .map((l) => l.replace(/^["'`\s]+|["'`\s]+$/g, '').trim())
    .filter(Boolean)[0];
  if (!line) return raw;
  return line.slice(0, 220);
}

export async function buildImage(prompt, { signal, timeoutMs = 75_000 } = {}) {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) throw Object.assign(new Error('empty prompt'), { code: 'IMAGE_EMPTY' });

  // 1) Gemini with the key the site already has: fastest and highest quality
  //    when the image model is enabled for it.
  const gemini = await geminiImage(cleanPrompt, { signal, timeoutMs: 45_000 });
  if (gemini && gemini.buffer.length <= IMAGE_MAX_BYTES) {
    return {
      buffer: gemini.buffer,
      mime: gemini.mime,
      prompt: cleanPrompt,
      width: IMAGE_SIZE,
      height: IMAGE_SIZE,
      provider: 'gemini',
    };
  }

  // 2) Free keyless provider.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });

  try {
    // The free queue answers 402 (one image per ~45s per network) or 503 (queue
    // full) when it is busy. Both are worth a short wait, and the lighter model
    // often has room when the big one does not.
    const attempts = [
      { model: null, wait: 4_000 },
      { model: 'turbo', wait: 12_000 },
      { model: null, wait: 24_000 },
    ];
    let res = null;
    let lastStatus = 0;
    for (let i = 0; i < attempts.length; i += 1) {
      const attempt = attempts[i];
      const url = imageUrl(cleanPrompt, { model: attempt.model });
      res = await fetch(url, { signal: controller.signal, headers: { accept: 'image/*' } });
      lastStatus = res.status;
      if (res.ok) break;
      if (![402, 429, 500, 502, 503, 504].includes(res.status)) break;
      if (i === attempts.length - 1) break;
      await new Promise((resolve) => setTimeout(resolve, attempt.wait));
      if (controller.signal.aborted) break;
    }
    if (!res || !res.ok) {
      const busy = [402, 429, 500, 502, 503, 504].includes(lastStatus);
      throw Object.assign(new Error(`image provider ${lastStatus}`), {
        code: busy ? 'IMAGE_BUSY' : 'IMAGE_PROVIDER',
        status: lastStatus,
      });
    }

    const type = res.headers.get('content-type') || '';
    const buf = Buffer.from(await res.arrayBuffer());
    if (!looksLikeImage(buf, type)) throw Object.assign(new Error('not an image'), { code: 'IMAGE_BAD' });
    if (buf.length > IMAGE_MAX_BYTES) throw Object.assign(new Error('image too large'), { code: 'IMAGE_TOO_LARGE' });

    return {
      buffer: buf,
      mime: /png/i.test(type) ? 'image/png' : 'image/jpeg',
      prompt: cleanPrompt,
      width: IMAGE_SIZE,
      height: IMAGE_SIZE,
      provider: 'pollinations',
    };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}
