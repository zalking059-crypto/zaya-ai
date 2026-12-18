/**
 * Quota helpers.
 *
 * Gemini's free-tier daily quota resets at midnight Pacific Time, which is
 * 10:00 in Cairo while Pacific Standard Time is in effect. The browser shows
 * that Cairo time, computed here so the number never depends on the visitor's
 * device timezone.
 */

const PACIFIC = 'America/Los_Angeles';
const CAIRO = 'Africa/Cairo';

function zoneOffsetMinutes(timeZone, date) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName')?.value;
  const match = String(name).match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!match) return 0;
  const sign = match[1] === '-' ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3] || 0));
}

function dateParts(timeZone, date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const pick = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
  return { year: pick('year'), month: pick('month'), day: pick('day') };
}

/** When the current free-tier daily quota window ends. */
export function dailyResetInfo(now = new Date()) {
  const { year, month, day } = dateParts(PACIFIC, now);
  const nextMidnightUtc = Date.UTC(year, month - 1, day + 1, 0, 0, 0);
  const resetAt = new Date(nextMidnightUtc - zoneOffsetMinutes(PACIFIC, now) * 60_000);
  const cairoTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: CAIRO,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(resetAt);
  return { resetAt: resetAt.toISOString(), cairoTime };
}

/** True when a provider 429 is a daily-cap exhaustion, not a per-minute burst. */
export function isDailyQuota({ quotaId = '', message = '' } = {}) {
  const text = `${quotaId} ${message}`;
  return /per\s*day|PerDay|daily|per-day/i.test(text);
}
