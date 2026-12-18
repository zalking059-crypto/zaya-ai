/**
 * Google Gemini adapter (Google AI Studio / Gemini API).
 * Free tier: no card required. Default model gemini-4-hydrogen is free of charge
 * on the Free tier at the time of writing; change AI_MODEL to use another one.
 *
 * Uses the stable, fully supported REST surface:
 *   POST https://generativelanguage.googleapis.com/v1beta/{model}:streamGenerateContent?alt=sse
 * The key travels in the x-goog-api-key header only, server-side. It is never
 * logged and never reaches the browser.
 */

const DEFAULT_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const mapRole = (role) => (role === 'assistant' ? 'model' : 'user');

export function createGeminiProvider({
  apiKey,
  baseUrl = DEFAULT_BASE,
  model = 'gemini-4-hydrogen',
  maxTokens,
  temperature,
}) {
  const root = String(baseUrl).replace(/\/+$/, '');

  return {
    name: 'gemini',
    mode: 'live',
    model,
    async stream({ messages, signal, onDelta }) {
      const system = messages.find((m) => m.role === 'system')?.content;
      const contents = messages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .filter((m) => m.content && m.content.trim())
        .map((m) => ({ role: mapRole(m.role), parts: [{ text: m.content }] }));

      const generationConfig = {};
      if (maxTokens) generationConfig.maxOutputTokens = Number(maxTokens);
      if (typeof temperature === 'number') generationConfig.temperature = temperature;

      const body = { contents };
      if (system) body.systemInstruction = { parts: [{ text: system }] };
      if (Object.keys(generationConfig).length) body.generationConfig = generationConfig;

      const url = `${root}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
        signal,
      });

      if (!res.ok) {
        const raw = await res.text().catch(() => '');
        let msg = raw.slice(0, 400);
        try {
          const parsed = JSON.parse(raw);
          msg = parsed?.error?.message || msg;
        } catch {}
        const hint =
          res.status === 401 || res.status === 403
            ? ' (check AI_API_KEY)'
            : res.status === 404
              ? ` (model "${model}" not found for this key - check AI_MODEL)`
              : res.status === 429
                ? ' (free-tier rate limit reached, retry shortly)'
                : '';
        throw Object.assign(new Error(`Gemini ${res.status}${hint}: ${msg}`), {
          code: 'PROVIDER_ERROR',
          status: res.status,
        });
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let full = '';
      let usage = null;
      let finishReason = null;

      const handle = (payload) => {
        if (!payload || payload === '[DONE]') return;
        let json;
        try {
          json = JSON.parse(payload);
        } catch {
          return;
        }
        if (json.promptFeedback?.blockReason) {
          throw Object.assign(
            new Error(`Gemini blocked the prompt (${json.promptFeedback.blockReason}).`),
            { code: 'BLOCKED' }
          );
        }
        if (json.usageMetadata) usage = json.usageMetadata;
        const cand = json.candidates?.[0];
        if (!cand) return;
        if (cand.finishReason) finishReason = cand.finishReason;
        const parts = cand.content?.parts || [];
        for (const part of parts) {
          if (typeof part.text === 'string' && part.text.length && !part.thought) {
            full += part.text;
            onDelta(part.text);
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (line.startsWith('data:')) handle(line.slice(5).trim());
        }
      }
      if (buffer.trim().startsWith('data:')) handle(buffer.trim().slice(5).trim());

      if (!full && finishReason && finishReason !== 'STOP') {
        throw Object.assign(new Error(`Gemini returned no text (finishReason: ${finishReason}).`), {
          code: 'EMPTY',
        });
      }

      return { text: full, usage, finishReason };
    },
  };
}
