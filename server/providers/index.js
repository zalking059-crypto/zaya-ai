/**
 * Provider registry and startup wiring.
 *
 * Order of preference (decided by the user):
 *   1. Google AI Studio / Gemini via its OpenAI-compatible endpoint
 *      - default model: gemini-3.5-flash-lite (500 requests/day on the free tier)
 *      - escalation model: gemini-3.8-flash (20/day) for heavy questions only
 *   2. Groq (qwen3.8-27b) as automatic fallback on 429 / quota exhaustion
 *   3. No key at all -> Pollinations best-effort demo lane (clearly labelled)
 *   4. AI_PROVIDER=mock -> fully local demo replies, no network at all
 *
 * Adding a provider = one entry in `buildLinks()`. All of them share the
 * OpenAI request/stream shape, so nothing else changes.
 */
import { createOpenAICompatibleProvider } from './openai-compatible.js';
import { createPollinationsProvider } from './pollinations.js';
import { createChainProvider } from './chain.js';
import { createMockProvider } from './mock.js';

/** Used when production has no key: fails loudly instead of using a public demo lane. */
function createUnconfiguredProvider() {
  return {
    name: 'unconfigured',
    mode: 'live',
    model: 'none',
    async stream() {
      throw Object.assign(new Error('No AI provider configured'), { code: 'NO_KEY' });
    },
  };
}

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/openai';
export const GROQ_BASE = 'https://api.groq.com/openai/v1';

export const DEFAULTS = {
  geminiModel: 'gemini-3.5-flash-lite',
  geminiEscalateModel: 'gemini-3.8-flash',
  groqModel: 'qwen3.8-27b',
  pollinationsModel: 'openai-fast',
};

export function providerConfigFromEnv(env = process.env) {
  const requested = (env.AI_PROVIDER || '').toLowerCase();
  return {
    requested,
    geminiKey: env.GEMINI_API_KEY || env.AI_API_KEY || '',
    geminiBase: env.GEMINI_BASE_URL || GEMINI_BASE,
    geminiModel: env.GEMINI_MODEL || env.AI_MODEL || DEFAULTS.geminiModel,
    geminiEscalateModel: env.GEMINI_ESCALATE_MODEL || DEFAULTS.geminiEscalateModel,
    groqKey: env.GROQ_API_KEY || '',
    groqBase: env.GROQ_BASE_URL || GROQ_BASE,
    groqModel: env.GROQ_MODEL || DEFAULTS.groqModel,
    pollinationsModel: env.POLLINATIONS_MODEL || DEFAULTS.pollinationsModel,
    maxTokens: env.AI_MAX_TOKENS ? Number(env.AI_MAX_TOKENS) : 2048,
    temperature: env.AI_TEMPERATURE ? Number(env.AI_TEMPERATURE) : undefined,
  };
}

function buildLinks(cfg) {
  const links = [];

  if (cfg.geminiKey) {
    links.push(
      createOpenAICompatibleProvider({
        name: 'gemini',
        mode: 'live',
        apiKey: cfg.geminiKey,
        baseUrl: cfg.geminiBase,
        model: cfg.geminiModel,
        maxTokens: cfg.maxTokens,
        temperature: cfg.temperature,
        timeoutMs: 60_000,
      })
    );
  }
  if (cfg.groqKey) {
    links.push(
      createOpenAICompatibleProvider({
        name: 'groq',
        mode: 'live',
        apiKey: cfg.groqKey,
        baseUrl: cfg.groqBase,
        model: cfg.groqModel,
        maxTokens: cfg.maxTokens,
        timeoutMs: 45_000,
      })
    );
  }
  if (!links.length) {
    // The public demo lane sends prompts to a third party and is not approved
    // for production, so production refuses instead of degrading silently.
    if (process.env.NODE_ENV === 'production') return [createUnconfiguredProvider()];
    links.push(createPollinationsProvider());
  }
  return links;
}

/** Resolve the active provider for this process. */
export function resolveProvider(cfg = providerConfigFromEnv()) {
  if (cfg.requested === 'mock') {
    return createMockProvider();
  }

  const links = buildLinks(cfg);
  const primary = links[0];
  const mode = primary.mode === 'demo' ? 'demo' : 'live';
  const chain = createChainProvider({
    name: primary.name,
    mode,
    model: primary.name === 'gemini' ? cfg.geminiModel : primary.model,
    links,
    notice:
      primary.name === 'pollinations'
        ? 'No API key configured: using the public best-effort demo lane. Replies may be slow, limited or unavailable.'
        : null,
  });

  chain.escalation = cfg.geminiKey
    ? { enabled: true, model: cfg.geminiEscalateModel, dailyLimit: Number(process.env.GEMINI_ESCALATE_DAILY_LIMIT || 20) }
    : { enabled: false };

  return chain;
}

/** Key-free status for the browser. Never include secrets here. */
export function providerStatus(provider) {
  return {
    name: provider.name,
    mode: provider.mode,
    model: provider.model,
    demo: provider.mode === 'demo',
    bestEffort: provider.name === 'pollinations',
    fallback: provider.links ? provider.links.slice(1).map((l) => l.name) : [],
    escalation: provider.escalation?.enabled
      ? { model: provider.escalation.model, dailyLimit: provider.escalation.dailyLimit }
      : null,
  };
}
