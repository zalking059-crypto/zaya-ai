/**
 * Every usage limit in one place, so the chat route, the usage endpoint and the
 * admin panel can never disagree about a number.
 *
 * These are product limits, not billing: the AI provider is on a free tier.
 * Change them only through the environment variables below.
 */
const int = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};

export const LIMITS = {
  /** User messages per rolling 24 hours, per account. */
  dailyMessages: int(process.env.MAX_DAILY_MESSAGES, 300),
  /** Messages (user + assistant) inside one conversation. */
  messagesPerConversation: int(process.env.MAX_MESSAGES_PER_CONVERSATION, 400),
  /** Conversations per account. */
  conversationsPerUser: int(process.env.MAX_CONVERSATIONS_PER_USER, 200),
  /** Characters in one message. */
  inputChars: int(process.env.MAX_INPUT_CHARS, 8000),
  /** Chat requests per minute per account. */
  requestsPerMinute: int(process.env.MAX_REQUESTS_PER_MINUTE, 20),
  /** How many past messages are sent to the model as context. */
  contextMessages: int(process.env.MAX_CONTEXT_MESSAGES, 24),
  /** The window the daily counter uses. */
  windowMs: 86_400_000,
};

/** When a message sent at `at` leaves the rolling daily window. */
export const windowEnd = (atIso) => new Date(new Date(atIso).getTime() + LIMITS.windowMs).toISOString();
