/**
 * Generic OpenAI-compatible chat adapter.
 *
 * Every provider ZAYA supports (Gemini OpenAI-compat, Groq, Pollinations,
 * OpenAI, OpenRouter, Ollama ...) speaks this shape, so switching provider is
 * a base URL + model change and nothing else.
 *
 * The key is read from the server environment and sent only as an upstream
 * Authorization header. It is never returned by an API, never rendered, and
 * never logged.
 */

const sleepNoop = () => {};

function classify(status) {
  if (status === 401 || status === 403) return 'AUTH';
  if (status === 402) return 'QUOTA';
  if (status === 429) return 'RATE_LIMIT';
  if (status >= 500) return 'UPSTREAM';
  return 'PROVIDER';
}

export function createOpenAICompatibleProvider({
  name = 'openai',
  mode = 'live',
  apiKey = '',
  baseUrl,
  path = '/chat/completions',
  model,
  maxTokens,
  temperature,
  extraHeaders = {},
  timeoutMs = 45_000,
}) {
  const root = String(baseUrl).replace(/\/+$/, '');

  return {
    name,
    mode,
    model,
    async stream({ messages, signal, onDelta, model: modelOverride }) {
      const useModel = modelOverride || model;
      const body = { model: useModel, messages, stream: true };
      if (maxTokens) body.max_tokens = Number(maxTokens);
      if (typeof temperature === 'number') body.temperature = temperature;

      const headers = { 'Content-Type': 'application/json', ...extraHeaders };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      const timeoutSignal = timeoutMs ? AbortSignal.timeout(timeoutMs) : null;
      const combined = timeoutSignal && signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal || signal;

      let res;
      try {
        res = await fetch(`${root}${path}`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: combined,
        });
      } catch (err) {
        if (err?.name === 'AbortError') throw err;
        const timedOut = err?.name === 'TimeoutError';
        throw Object.assign(new Error(timedOut ? 'provider timed out' : 'provider unreachable'), {
          code: timedOut ? 'TIMEOUT' : 'NETWORK',
        });
      }

      const contentType = res.headers.get('content-type') || '';

      if (!res.ok) {
        // Read at most a small prefix; provider bodies can echo the prompt, so
        // nothing here is logged or persisted. We keep only the machine fields
        // that decide which message the user sees (quota id, retry delay).
        const raw = await res.text().catch(() => '');
        let message = '';
        let quotaId = '';
        let retryDelayMs = 0;
        try {
          const parsed = JSON.parse(raw);
          const err = parsed?.error || parsed || {};
          message = String(err?.message || parsed?.message || '').slice(0, 200);
          for (const detail of Array.isArray(err?.details) ? err.details : []) {
            for (const violation of Array.isArray(detail?.violations) ? detail.violations : []) {
              if (violation?.quotaId) quotaId = String(violation.quotaId).slice(0, 120);
            }
            const delay = String(detail?.retryDelay || '');
            const secs = delay.match(/^(\d+(?:\.\d+)?)s$/);
            if (secs && !retryDelayMs) retryDelayMs = Math.round(Number(secs[1]) * 1000);
          }
          const header = Number(res.headers.get('retry-after'));
          if (!retryDelayMs && Number.isFinite(header) && header > 0) retryDelayMs = Math.round(header * 1000);
        } catch {
          message = '';
        }
        throw Object.assign(new Error(`${name} ${res.status}${message ? `: ${message}` : ''}`), {
          code: classify(res.status),
          status: res.status,
          quotaId,
          retryDelayMs,
        });
      }

      if (!contentType.includes('text/event-stream')) {
        // Some providers ignore stream:true and return a single JSON body.
        const text = await res.text();
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {}
        const full = json?.choices?.[0]?.message?.content || json?.choices?.[0]?.text || '';
        if (!full) {
          throw Object.assign(new Error(`${name} returned an unexpected response`), { code: 'PROVIDER' });
        }
        onDelta(full);
        return { text: full, usage: json?.usage || null };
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
        if (json.error) {
          throw Object.assign(new Error(`${name}: ${String(json.error.message || '').slice(0, 140)}`), {
            code: classify(json.error.code === 'FREE_LIMIT' ? 402 : 500),
          });
        }
        if (json.usage) usage = json.usage;
        const choice = json.choices?.[0];
        if (!choice) return;
        if (choice.finish_reason) finishReason = choice.finish_reason;
        const piece = choice.delta?.content;
        if (typeof piece === 'string' && piece.length) {
          full += piece;
          onDelta(piece);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n\n')) !== -1) {
          const chunk = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          for (const line of chunk.split('\n')) {
            const trimmed = line.trim();
            if (trimmed.startsWith('data:')) handle(trimmed.slice(5).trim());
          }
        }
      }

      return { text: full, usage, finishReason };
    },
  };
}

export { sleepNoop };
