/**
 * Image generation - free, keyless provider (Pollinations).
 *
 * The endpoint is a plain GET that returns JPEG bytes:
 *   https://image.pollinations.ai/prompt/<prompt>?width=1024&height=1024
 *
 * It answers 503 ("Classic API is at its limit") when it is busy, so a request
 * is retried a few times with a pause before the user is told to try later.
 * No key, no account, no payment.
 */

const DEFAULT_BASE = 'https://image.pollinations.ai/prompt';
const MAX_SIDE = 1024;

export const imageConfig = () => ({
  enabled: true,
  provider: 'pollinations',
  model: process.env.IMAGE_MODEL || 'flux',
  maxSide: MAX_SIDE,
  dailyLimit: Number(process.env.MAX_IMAGES_PER_DAY || 10),
  attempts: Number(process.env.IMAGE_ATTEMPTS || 3),
  experimental: true,
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function buildUrl(prompt, size) {
  const base = (process.env.IMAGE_BASE_URL || DEFAULT_BASE).replace(/\/+$/, '');
  const params = new URLSearchParams({
    width: String(size),
    height: String(size),
    model: process.env.IMAGE_MODEL || 'flux',
    nologo: 'true',
    seed: String(Math.floor(Math.random() * 1_000_000)),
  });
  return `${base}/${encodeURIComponent(prompt)}?${params.toString()}`;
}

/**
 * Generate one image.
 * @returns {Promise<{buffer: Buffer, mime: string, width: number, height: number}>}
 * Throws { code: 'IMAGE_BUSY' } when the provider stays busy, or
 *        { code: 'IMAGE_FAILED' } for a provider that answers with something
 *        that is not an image.
 */
export async function generateImage(prompt, { signal, size = MAX_SIDE } = {}) {
  const cfg = imageConfig();
  const side = Math.min(Number(size) || MAX_SIDE, MAX_SIDE);
  const delayFor = (attempt) =>
    Number(process.env.IMAGE_RETRY_DELAY_MS || 0) || (attempt === 1 ? 5_000 : 8_000);

  let lastError = null;

  for (let attempt = 1; attempt <= cfg.attempts; attempt++) {
    try {
      const timeout = AbortSignal.timeout(75_000);
      const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
      const res = await fetch(buildUrl(prompt, side), {
        signal: combined,
        headers: { Accept: 'image/jpeg,image/png,image/*' },
      });

      if (res.ok) {
        const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (!type.startsWith('image/')) {
          throw Object.assign(new Error('provider did not return an image'), { code: 'IMAGE_FAILED' });
        }
        const buffer = Buffer.from(await res.arrayBuffer());
        // Trust the bytes, not only the header: a real image starts with a known
        // signature (JPEG, PNG, WEBP, GIF).
        const isImage =
          buffer.length > 100 &&
          ((buffer[0] === 0xff && buffer[1] === 0xd8) ||
            (buffer[0] === 0x89 && buffer[1] === 0x50) ||
            (buffer[0] === 0x52 && buffer[1] === 0x49) ||
            (buffer[0] === 0x47 && buffer[1] === 0x49));
        if (!isImage) {
          throw Object.assign(new Error('provider did not return image bytes'), { code: 'IMAGE_FAILED' });
        }
        return { buffer, mime: type, width: side, height: side };
      }

      const busy = res.status === 503 || res.status === 429 || res.status >= 500;
      lastError = Object.assign(new Error(`image provider ${res.status}`), {
        code: busy ? 'IMAGE_BUSY' : 'IMAGE_FAILED',
        status: res.status,
      });
      if (!busy) throw lastError;
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      lastError = err.code
        ? err
        : Object.assign(new Error('image provider unreachable'), { code: 'IMAGE_BUSY' });
    }

    if (attempt < cfg.attempts) await sleep(delayFor(attempt));
  }

  throw lastError || Object.assign(new Error('image generation failed'), { code: 'IMAGE_BUSY' });
}
