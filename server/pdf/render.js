/**
 * PDF documents for ZAYA AI.
 *
 * Why this stack: Render's free instance is a small container, so a headless
 * Chromium is not an option there (memory + build size). Instead we lay the
 * document out ourselves with PDFKit. Arabic shaping (joined letters) comes from
 * fontkit inside PDFKit; direction handling for mixed Arabic / Latin / numbers is
 * ours, in ./layout.js. The font is Noto Naskh Arabic, embedded in the PDF, so no
 * viewer ever has to guess a glyph.
 *
 * Nothing here executes user code: it only measures and draws text.
 */
import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import path from 'node:path';
import { wrapParagraph, drawLine } from './layout.js';

export const FONT_PATH = path.join(process.cwd(), 'assets', 'fonts', 'NotoNaskhArabic-Regular.ttf');
export const FONT_NAME = 'ZayaNaskh';

export const LIMITS = {
  maxBlocks: 400,
  maxChars: 24000,
  maxTitleChars: 120,
};

const COLORS = {
  ink: '#101827',
  muted: '#5b6b86',
  accent: '#0f6f92',
  rule: '#d7e0ee',
};

const PAGE = { size: 'A4', margin: 54 };
const RTL_CHAR = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

export const hasArabic = (text) => RTL_CHAR.test(String(text || ''));
export const fontAvailable = () => fs.existsSync(FONT_PATH);

function normalizeBlocks(blocks) {
  const out = [];
  let chars = 0;
  for (const raw of Array.isArray(blocks) ? blocks : []) {
    const text = String(raw?.text ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const type = ['h1', 'h2', 'p', 'bullet'].includes(raw?.type) ? raw.type : 'p';
    chars += text.length;
    if (chars > LIMITS.maxChars) break;
    out.push({ type, text });
    if (out.length >= LIMITS.maxBlocks) break;
  }
  return out;
}

/**
 * @param {{title?: string, subtitle?: string, blocks: Array<{type:string,text:string}>}} docInput
 * @returns {Promise<Buffer>}
 */
export function renderPdf({ title, subtitle, blocks }) {
  const cleanTitle = String(title || 'مستند ZAYA').replace(/\s+/g, ' ').trim().slice(0, LIMITS.maxTitleChars);
  const cleanSubtitle = String(subtitle || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const items = normalizeBlocks(blocks);

  const doc = new PDFDocument({
    size: PAGE.size,
    margins: { top: PAGE.margin, bottom: PAGE.margin + 14, left: PAGE.margin, right: PAGE.margin },
    info: { Title: cleanTitle, Creator: 'ZAYA AI' },
    autoFirstPage: true,
  });
  doc.registerFont(FONT_NAME, FONT_PATH);

  const width = doc.page.width - PAGE.margin * 2;
  const left = PAGE.margin;
  const bottom = doc.page.height - PAGE.margin - 14;

  // Explicit vertical cursor: every line is placed by us, so PDFKit's own
  // flowing cursor is never in charge of the layout.
  let y = PAGE.margin;

  const lineHeight = (size) => Math.round(size * 1.62);

  const drawBlock = (text, { size, color, indent = 0, gapAfter = 0 }) => {
    doc.font(FONT_NAME).fontSize(size).fillColor(color);
    const usable = width - indent;
    const lines = wrapParagraph(doc, text, usable);
    for (const words of lines) {
      if (y + lineHeight(size) > bottom) {
        doc.addPage();
        y = PAGE.margin;
        doc.font(FONT_NAME).fontSize(size).fillColor(color);
      }
      drawLine(doc, words, { left: left + indent, width: usable, y });
      y += lineHeight(size);
    }
    y += gapAfter;
  };

  // Header
  doc.font(FONT_NAME).fontSize(22).fillColor(COLORS.accent);
  for (const words of wrapParagraph(doc, cleanTitle, width)) {
    drawLine(doc, words, { left, width, y });
    y += lineHeight(22);
  }
  if (cleanSubtitle) {
    y += 2;
    drawBlock(cleanSubtitle, { size: 11, color: COLORS.muted, gapAfter: 0 });
  }
  y += 10;
  doc.moveTo(left, y).lineTo(left + width, y).lineWidth(1).strokeColor(COLORS.rule).stroke();
  y += 16;

  for (const item of items) {
    if (item.type === 'h1') {
      y += 6;
      drawBlock(item.text, { size: 17, color: COLORS.accent, gapAfter: 6 });
    } else if (item.type === 'h2') {
      y += 4;
      drawBlock(item.text, { size: 14, color: COLORS.ink, gapAfter: 4 });
    } else if (item.type === 'bullet') {
      doc.font(FONT_NAME).fontSize(12).fillColor(COLORS.ink);
      const lines = wrapParagraph(doc, item.text, width - 22);
      for (let i = 0; i < lines.length; i += 1) {
        if (y + lineHeight(12) > bottom) {
          doc.addPage();
          y = PAGE.margin;
          doc.font(FONT_NAME).fontSize(12).fillColor(COLORS.ink);
        }
        if (i === 0) {
          doc.font(FONT_NAME).fontSize(12).fillColor(COLORS.ink);
          doc.text('•', left + width - 8, y, { lineBreak: false });
        }
        drawLine(doc, lines[i], { left, width: width - 22, y });
        y += lineHeight(12);
      }
      y += 4;
    } else {
      drawBlock(item.text, { size: 12, color: COLORS.ink, gapAfter: 10 });
    }
  }

  // Footer with page numbers, added after layout.
  const range = doc.bufferedPageRange();
  const total = range.count;
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    doc.font(FONT_NAME).fontSize(9).fillColor(COLORS.muted);
    const words = wrapParagraph(doc, `صفحة ${i + 1} من ${total}`, width);
    for (const line of words) {
      drawLine(doc, line, { left, width, y: doc.page.height - PAGE.margin + 4, align: 'center' });
    }
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}
