/**
 * Voice in chat: speech to text, and text to speech.
 *
 * Speech to text uses Gemini (the key the site already has) with the recorded
 * audio inline - no extra account, no extra key, and it handles Egyptian Arabic
 * far better than browser dictation. Text to speech also uses Gemini only.
 *
 * PRIVACY RULE for this file: a reply's text never leaves for any provider other
 * than Gemini. If Gemini speech is unavailable the route answers 503 and the
 * client reads the reply with the device voice instead of calling someone else.
 */
import express from 'express';
import { requireAuth } from '../auth.js';

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const DEFAULT_ROOT = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_STT_MODEL = 'gemini-3.5-flash-lite';

const apiRoot = (env = process.env) =>
  (env.GEMINI_BASE_URL || DEFAULT_ROOT).trim().replace(/\/+$/, '').replace(/\/openai$/, '') || DEFAULT_ROOT;

const sttModel = (env = process.env) => env.GEMINI_STT_MODEL || env.GEMINI_MODEL || DEFAULT_STT_MODEL;

const STT_PROMPT = [
  'Transcribe this audio exactly as spoken.',
  'Reply with the transcript only: no quotes, no labels, no commentary.',
  'Keep the speaker\'s own language and dialect (Egyptian Arabic stays Egyptian Arabic).',
  'If the audio is silent or unintelligible, reply with an empty string.',
].join(' ');

/** Recorded audio -> text. */
router.post(
  '/voice/transcribe',
  wrap(async (req, res) => {
    const user = req.user;
    if (!user) return res.status(401).json({ error: 'unauthorized' });

    const { audio, mime } = req.body || {};
    if (!audio || typeof audio !== 'string') {
      return res.status(400).json({ error: 'validation', message: 'مفيش تسجيل صوتي' });
    }

    let buffer;
    try {
      buffer = Buffer.from(audio, 'base64');
    } catch {
      return res.status(400).json({ error: 'validation', message: 'التسجيل غير صالح' });
    }
    if (!buffer.length) return res.status(400).json({ error: 'validation', message: 'التسجيل فاضي' });
    if (buffer.length > MAX_AUDIO_BYTES) {
      return res.status(413).json({ error: 'audio_too_large', message: 'التسجيل أطول من اللازم' });
    }

    const key = process.env.GEMINI_API_KEY || process.env.AI_API_KEY || '';
    if (!key) {
      return res.status(503).json({ error: 'stt_unavailable', message: 'تحويل الصوت مش متاح دلوقتي' });
    }

    const type = String(mime || 'audio/webm').slice(0, 60);
    const body = {
      contents: [
        {
          role: 'user',
          parts: [{ text: STT_PROMPT }, { inline_data: { mime_type: type, data: audio } }],
        },
      ],
      generationConfig: { temperature: 0 },
    };

    try {
      const r = await fetch(`${apiRoot()}/models/${sttModel()}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(45_000),
      });
      if (!r.ok) {
        console.error(`[zaya] stt failed status=${r.status}`);
        return res.status(502).json({ error: 'stt_failed', message: 'مقدرتش أسمع التسجيل. جرّب تاني.' });
      }
      const data = await r.json().catch(() => null);
      const text = (data?.candidates?.[0]?.content?.parts || [])
        .map((p) => (typeof p?.text === 'string' ? p.text : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      return res.json({ text: text.slice(0, 2000) });
    } catch (err) {
      console.error(`[zaya] stt error code=${err?.name || 'NETWORK'}`);
      return res.status(502).json({ error: 'stt_failed', message: 'مقدرتش أسمع التسجيل. جرّب تاني.' });
    }
  })
);


/** Wrap raw 16-bit PCM in a WAV container so any browser can play it. */
function pcmToWav(pcm, sampleRate = 24_000, channels = 1) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Gemini speech model, when this key has it. Returns null when it does not. */
async function geminiSpeech(text, key) {
  const model = process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
  try {
    const r = await fetch(`${apiRoot()}/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: process.env.GEMINI_TTS_VOICE || 'Kore' } } },
        },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) return null;
    const data = await r.json().catch(() => null);
    const part = (data?.candidates?.[0]?.content?.parts || []).find((x) => x?.inlineData?.data || x?.inline_data?.data);
    const inline = part?.inlineData || part?.inline_data;
    if (!inline?.data) return null;
    const pcm = Buffer.from(inline.data, 'base64');
    if (!pcm.length) return null;
    const rate = Number((/rate=(\d+)/.exec(inline.mimeType || inline.mime_type || '') || [])[1]) || 24_000;
    return pcmToWav(pcm, rate);
  } catch {
    return null;
  }
}

/**
 * Text -> speech. Returns audio bytes (mp3) so the client can play them with a
 * plain <audio> element; the browser's own voice is the client-side fallback.
 */
router.post(
  '/voice/speak',
  wrap(async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'unauthorized' });
    const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
    if (!text) return res.status(400).json({ error: 'validation', message: 'مفيش نص' });

    const key = process.env.GEMINI_API_KEY || process.env.AI_API_KEY || '';
    if (!key) {
      return res.status(503).json({ error: 'tts_unavailable', message: 'الصوت مش متاح دلوقتي' });
    }

    // Gemini is the only voice provider. No text of a reply is ever sent
    // anywhere else; the client falls back to the device voice instead.
    const wav = await geminiSpeech(text, key);
    if (!wav || wav.length <= 1024) {
      console.error('[zaya] tts unavailable (gemini)');
      return res.status(503).json({ error: 'tts_unavailable', message: 'الصوت مش متاح دلوقتي' });
    }

    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(wav.length));
    res.setHeader('Cache-Control', 'no-store');
    res.end(wav);
  })
);

export default router;
