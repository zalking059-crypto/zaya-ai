/**
 * Turns a chat request into a PDF document.
 *
 * The model is asked for a small, structured document (title + blocks) as JSON.
 * We validate and clamp that JSON, then hand it to ./render.js. If the model
 * answers with prose instead of JSON, the prose still becomes a document, so a
 * slightly wrong answer never ends in an error screen.
 *
 * Hard rules:
 *   - nothing the user writes is ever executed, only measured and drawn;
 *   - the output is capped in blocks, characters and bytes.
 */
import { renderPdf, LIMITS } from './render.js';

/** Refuse to store or serve anything bigger than this. */
export const PDF_MAX_BYTES = 3 * 1024 * 1024;

/** A generated document stays small on purpose: fast to build, quick to open. */
export const DOC_LIMITS = {
  maxBlocks: 24,
  maxCharsPerBlock: 700,
  maxTotalChars: 9000,
};

const ACTION_RE =
  /(اعمل|أعمل|إعمل|انشئ|أنشئ|انشي|انشئلي|اعملي|جهز|جهّز|اكتب|اكتبلي|لخص|حول|طلع|اصنع|سجل|حضّر|حضر|make|create|generate|write|prepare|produce|build|summari[sz]e|turn)/i;
const PDF_TOKEN = /(^|[^\p{L}])pdf([^\p{L}]|$)|بي\s*دي\s*إف|بيديإف/iu;

/**
 * Does this message ask for a PDF file?
 * Needs both the format word and an action verb, so a question *about* PDF
 * ("إيه هو الـ PDF؟") stays a normal chat answer.
 */
export function isPdfRequest(text) {
  const value = String(text || '');
  if (!value.trim()) return false;
  return PDF_TOKEN.test(value) && ACTION_RE.test(value);
}

const DOC_SYSTEM = [
  'You write the content of a downloadable document for ZAYA AI.',
  'Answer with ONE JSON object and nothing else. No markdown, no code fences, no commentary.',
  'Shape: {"title": string, "subtitle": string, "blocks": [{"type": "h1"|"h2"|"p"|"bullet", "text": string}]}',
  'Rules:',
  '- Reply in the same language as the user request.',
  '- title: short, under 70 characters. subtitle: one short line, may be empty.',
  '- 6 to 16 blocks. Start with one "h1" section title, then paragraphs and bullets.',
  `- Each block text is plain prose, under ${DOC_LIMITS.maxCharsPerBlock} characters. No markdown syntax, no HTML, no code fences.`,
  '- Be concrete and useful: real content, not placeholders like "insert here".',
  '- Never invent citations, sources, links or statistics you do not have.',
].join('\n');

// The embedded Naskh font has no emoji glyphs, so emoji would print as empty
// boxes; markdown markers would print as literal asterisks. Both are dropped.
const NOISE_RE = /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu;

const clean = (value, max) =>
  String(value ?? '')
    .replace(NOISE_RE, ' ')
    .replace(/[*_`~]{1,3}/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** Pull the JSON object out of whatever the model wrapped it in. */
function extractJson(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** Prose fallback: the answer itself becomes the document body. */
function blocksFromProse(raw, prompt) {
  const lines = String(raw || '')
    .replace(/```[a-z]*\n?/gi, '')
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const blocks = [{ type: 'h1', text: clean(prompt, 90) || 'مستند ZAYA' }];
  for (const line of lines.slice(0, DOC_LIMITS.maxBlocks - 1)) {
    const bullet = /^[-*•]\s+/.test(line);
    const heading = /^#{1,6}\s+/.test(line);
    const text = clean(
      line
        .replace(/^[-*•]\s+/, '')
        .replace(/^#{1,6}\s+/, '')
        .replace(/^\d{1,2}[.)]\s+/, '')
        .replace(/^>\s+/, ''),
      DOC_LIMITS.maxCharsPerBlock
    );
    if (!text) continue;
    blocks.push({ type: heading ? 'h2' : bullet ? 'bullet' : 'p', text });
  }
  return blocks;
}

/** Validate + clamp model JSON into the shape render.js expects. */
function normalizeDoc(obj, prompt, fallbackText) {
  const title = clean(obj?.title, LIMITS.maxTitleChars) || clean(prompt, 80) || 'مستند ZAYA';
  const subtitle = clean(obj?.subtitle, 140);
  const rawBlocks = Array.isArray(obj?.blocks) ? obj.blocks : [];

  const blocks = [];
  let chars = 0;
  for (const item of rawBlocks) {
    const text = clean(item?.text, DOC_LIMITS.maxCharsPerBlock);
    if (!text) continue;
    const type = ['h1', 'h2', 'p', 'bullet'].includes(item?.type) ? item.type : 'p';
    chars += text.length;
    if (chars > DOC_LIMITS.maxTotalChars) break;
    blocks.push({ type, text });
    if (blocks.length >= DOC_LIMITS.maxBlocks) break;
  }

  if (!blocks.length) return { title, subtitle, blocks: blocksFromProse(fallbackText, prompt) };

  // A first heading that repeats the title reads as a duplicate: drop it.
  if (blocks.length > 1 && blocks[0].type === 'h1' && blocks[0].text === title) blocks.shift();
  return { title, subtitle, blocks };
}

/** Safe, ASCII-only file name: no Arabic, no slashes, nothing a header can choke on. */
function fileNameFor() {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const rand = Math.random().toString(36).slice(2, 6);
  return `zaya-${stamp}-${rand}.pdf`;
}

/**
 * @param {{provider: any, prompt: string, model?: string|null, signal?: AbortSignal}} input
 * @returns {Promise<{buffer: Buffer, title: string, filename: string, blocks: number}>}
 */
export async function buildPdfDocument({ provider, prompt, model = null, signal }) {
  let text = '';
  try {
    const result = await provider.stream({
      messages: [
        { role: 'system', content: DOC_SYSTEM },
        { role: 'user', content: `Document request: ${clean(prompt, 1500)}` },
      ],
      signal,
      model: model || undefined,
      onDelta: (piece) => {
        text += piece;
      },
    });
    if (result?.text && result.text.length > text.length) text = result.text;
  } catch (err) {
    // A provider failure is a real failure: the caller shows its error state.
    throw err;
  }

  const doc = normalizeDoc(extractJson(text), prompt, text);
  const buffer = await renderPdf(doc);
  if (!buffer?.length) throw Object.assign(new Error('empty pdf'), { code: 'PDF_EMPTY' });
  if (buffer.length > PDF_MAX_BYTES) throw Object.assign(new Error('pdf too large'), { code: 'PDF_TOO_LARGE' });

  return { buffer, title: doc.title, filename: fileNameFor(), blocks: doc.blocks.length };
}
