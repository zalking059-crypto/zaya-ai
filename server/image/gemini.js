/**
 * Gemini image generation (native REST, no SDK).
 *
 * Uses the key the site already has for text. If the model is not available on
 * this key/plan the call fails fast and the caller falls back to the free
 * keyless provider, so an image request never dies because of the key.
 */
const DEFAULT_ROOT = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_MODEL = 'gemini-2.5-flash-image';

/** The OpenAI-compatible base ends in /openai; the native API lives one level up. */
function apiRoot(env = process.env) {
  const raw = (env.GEMINI_BASE_URL || DEFAULT_ROOT).trim().replace(/\/+$/, '');
  return raw.replace(/\/openai$/, '') || DEFAULT_ROOT;
}

export const geminiImageModel = (env = process.env) => env.GEMINI_IMAGE_MODEL || DEFAULT_MODEL;

/**
 * @returns {Promise<{buffer: Buffer, mime: string} | null>} null when unavailable
 */
export async function geminiImage(prompt, { signal, apiKey, timeoutMs = 45_000 } = {}) {
  const key = apiKey || process.env.GEMINI_API_KEY || process.env.AI_API_KEY || '';
  if (!key) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });

  try {
    const url = `${apiRoot()}/models/${geminiImageModel()}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['IMAGE'] },
      }),
    });

    if (!res.ok) return null;

    const data = await res.json().catch(() => null);
    const parts = data?.candidates?.[0]?.content?.parts || [];
    for (const part of parts) {
      const inline = part?.inlineData || part?.inline_data;
      if (inline?.data) {
        const buffer = Buffer.from(String(inline.data), 'base64');
        if (buffer.length > 1024) {
          return { buffer, mime: inline.mimeType || inline.mime_type || 'image/png' };
        }
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}
