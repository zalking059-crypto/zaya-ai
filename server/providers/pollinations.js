/**
 * Pollinations adapter - the no-key, best-effort lane.
 *
 * Why: Zyad asked for an app that runs with no API key at all. Pollinations
 * answers without a key, but it is a shared public service: the anonymous lane
 * is limited (observed: 1 reply per ~45s per network), it can return 402
 * FREE_LIMIT, and it is explicitly not guaranteed. The UI labels it "demo /
 * unverified" and any failure becomes a clear message instead of a hang.
 *
 * Content sent here leaves the server. That is why the app shows the privacy
 * warning before the first message.
 */
import { createOpenAICompatibleProvider } from './openai-compatible.js';

export function createPollinationsProvider() {
  const inner = createOpenAICompatibleProvider({
    name: 'pollinations',
    mode: 'demo',
    apiKey: '',
    baseUrl: 'https://text.pollinations.ai',
    path: '/openai',
    model: 'openai-fast',
    timeoutMs: 20_000,
    maxTokens: undefined,
  });

  return {
    ...inner,
    mode: 'demo',
    bestEffort: true,
    async stream(ctx) {
      const started = Date.now();
      try {
        return await inner.stream(ctx);
      } catch (err) {
        // Pollinations sometimes answers with a plain JSON error and HTTP 200/400
        // pairs that look like "Invalid model". Normalise to a readable code.
        if (!err.code) err.code = 'PROVIDER';
        err.elapsedMs = Date.now() - started;
        throw err;
      }
    },
  };
}
