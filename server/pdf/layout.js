/**
 * Arabic / mixed-direction text layout for PDFKit.
 *
 * PDFKit draws through fontkit, which shapes Arabic (joins the letters) but does
 * its own simplified bidi pass over the whole string. That pass loses the spaces
 * and the punctuation around a direction change, so a mixed line came out as
 * "نستخدمNode.js" instead of "نستخدم Node.js".
 *
 * So we take the direction handling into our own hands at word level:
 *   1. split the logical line into words,
 *   2. ask the Unicode bidi algorithm (bidi-js) for the visual position of each
 *      word,
 *   3. place the words ourselves, left to right, keeping a real space between
 *      them.
 * Every word is still drawn by fontkit, so the Arabic letters stay joined and
 * the embedded font is what renders them. No user code is executed here; it only
 * measures and draws text.
 */
import bidiFactory from 'bidi-js';

const bidi = bidiFactory();

const SPACE = ' ';

/** Split a logical line into words, remembering where each one starts. */
function splitWords(text) {
  const words = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    words.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  }
  return words;
}

/**
 * Words of one logical line, ordered left to right as they must appear.
 * Right-to-left text is reversed by the bidi algorithm; Latin words and digits
 * inside it keep their own left-to-right order.
 */
export function visualWords(text) {
  const line = String(text ?? '');
  const words = splitWords(line);
  if (!words.length) return [];

  let levels;
  try {
    levels = bidi.getEmbeddingLevels(line, 'rtl');
  } catch {
    return words;
  }

  // getReorderSegments gives the visual order as [start, end) character ranges,
  // left to right. Rank every character by that position, then order the words.
  const rank = new Array(line.length).fill(0);
  let position = 0;
  try {
    for (const [start, end] of bidi.getReorderSegments(line, levels)) {
      for (let i = start; i < end; i += 1) rank[i] = position;
      position += end - start;
    }
  } catch {
    return words;
  }

  return words
    .map((w) => ({ ...w, rank: rank[w.start] }))
    .sort((a, b) => a.rank - b.rank);
}

const spaceWidth = (doc) => doc.widthOfString(SPACE);

/** Width of a whole visual line, spaces included. */
export function lineWidth(doc, words) {
  if (!words.length) return 0;
  const sw = spaceWidth(doc);
  return words.reduce((sum, w) => sum + doc.widthOfString(w.text), 0) + sw * (words.length - 1);
}

/**
 * Break one paragraph into lines that fit `width`.
 * Returns an array of lines, each an array of visual words.
 */
export function wrapParagraph(doc, text, width) {
  const words = visualWords(text);
  const sw = spaceWidth(doc);
  const lines = [];
  let current = [];
  let currentWidth = 0;

  const pushCurrent = () => {
    if (current.length) lines.push(current);
    current = [];
    currentWidth = 0;
  };

  for (const word of words) {
    let w = doc.widthOfString(word.text);

    // A single word wider than the line: split it by characters so it can never
    // run off the page.
    if (w > width) {
      pushCurrent();
      let chunk = '';
      for (const ch of word.text) {
        const next = chunk + ch;
        if (doc.widthOfString(next) > width && chunk) {
          lines.push([{ text: chunk, start: 0, end: 0, rank: 0 }]);
          chunk = ch;
        } else {
          chunk = next;
        }
      }
      if (chunk) {
        current = [{ text: chunk, start: 0, end: 0, rank: 0 }];
        currentWidth = doc.widthOfString(chunk);
      }
      continue;
    }

    const addition = current.length ? currentWidth + sw + w : w;
    if (addition <= width || !current.length) {
      current.push(word);
      currentWidth = addition;
    } else {
      pushCurrent();
      current.push(word);
      currentWidth = w;
    }
  }
  pushCurrent();
  return lines.length ? lines : [[]];
}

/**
 * Draw one prepared line.
 * @param {PDFKit.PDFDocument} doc
 * @param {Array} words visual words from wrapParagraph
 * @param {{left:number,width:number,y:number,align?:'right'|'left'|'center'}} opts
 * @returns {number} the y coordinate after the line
 */
export function drawLine(doc, words, { left, width, y, align = 'right' }) {
  const sw = spaceWidth(doc);
  const total = lineWidth(doc, words);
  let x = left;
  if (align === 'right') x = left + width - total;
  else if (align === 'center') x = left + (width - total) / 2;

  for (let i = 0; i < words.length; i += 1) {
    doc.text(words[i].text, x, y, { lineBreak: false });
    x += doc.widthOfString(words[i].text);
    if (i < words.length - 1) x += sw;
  }
  return y + doc.currentLineHeight();
}
