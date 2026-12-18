/**
 * Provider chain: primary first, fallbacks after it.
 *
 * A link may be retried only while no text has reached the user yet. Once the
 * first token is streamed, switching providers would duplicate or splice text,
 * so the error surfaces instead.
 */

const RETRYABLE = new Set(['RATE_LIMIT', 'QUOTA', 'QUOTA_DAY', 'AUTH', 'UPSTREAM', 'TIMEOUT', 'NETWORK']);

export function createChainProvider({ name, mode, model, links, notice = null }) {
  if (!links.length) throw new Error('provider chain is empty');

  return {
    name,
    mode,
    model,
    notice,
    links: links.map((l) => ({ name: l.name, model: l.model, mode: l.mode })),
    async stream(ctx) {
      let lastError = null;

      for (const link of links) {
        let emitted = false;
        try {
          return await link.stream({
            ...ctx,
            onDelta: (piece) => {
              emitted = true;
              ctx.onDelta(piece);
            },
          });
        } catch (err) {
          if (ctx.signal?.aborted) throw err;
          if (emitted) throw err;
          if (!RETRYABLE.has(err.code)) throw err;
          lastError = err;
        }
      }

      throw lastError || Object.assign(new Error('all providers failed'), { code: 'PROVIDER' });
    },
  };
}
