/**
 * Fake OpenAI-compatible provider used to test quota handling offline.
 * MODE=day            -> always a daily-quota 429 (Gemini shape)
 * MODE=minute-then-ok -> two per-minute 429s, then a normal SSE reply
 * MODE=minute-fail    -> always a per-minute 429
 */
import http from 'node:http';
import fs from 'node:fs';

const MODE = process.env.MODE || 'day';
const PORT = Number(process.env.FAKE_PORT || 4400);
const COUNT_FILE = process.env.FAKE_COUNT_FILE || '/tmp/fake-count.txt';
let count = 0;

const dayBody = {
  error: {
    code: 429,
    message:
      'You exceeded your current quota. Quota: GenerateRequestsPerDayPerProjectPerModel-FreeTier, limit: 500',
    status: 'RESOURCE_EXHAUSTED',
    details: [
      {
        '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
        violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', quotaValue: '500' }],
      },
      { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '35s' },
    ],
  },
};

const minuteBody = {
  error: {
    code: 429,
    message: 'Resource has been exhausted (e.g. check quota). Quota: GenerateRequestsPerMinutePerProjectPerModel',
    status: 'RESOURCE_EXHAUSTED',
    details: [
      {
        '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
        violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }],
      },
      { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '0.2s' },
    ],
  },
};

http
  .createServer((req, res) => {
    if (!req.url.includes('chat/completions')) {
      res.writeHead(404).end('{}');
      return;
    }
    count += 1;
    fs.writeFileSync(COUNT_FILE, String(count));

    const quotaNow =
      MODE === 'day' || (MODE === 'minute-fail' && count >= 1) || (MODE === 'minute-then-ok' && count <= 2);

    if (quotaNow) {
      const body = MODE === 'day' ? dayBody : minuteBody;
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const chunks = ['Hello', ' from', ' the', ' fake', ' provider.'];
    for (const piece of chunks) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
    }
    res.write('data: [DONE]\n\n');
    res.end();
  })
  .listen(PORT, '127.0.0.1', () => console.log(`fake provider on ${PORT} mode=${MODE}`));
