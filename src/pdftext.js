// Arabic-aware PDF text layout built on pdf-lib.
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { makeArabicFontkit } from './fontkit-ar.js';
import { visual, shape } from './arabic.js';
import { parseBlocks } from './blocks.js';

export const PAGE_SIZES = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
  A5: [419.53, 595.28],
};

const INK = rgb(0.09, 0.1, 0.13);
const MUTED = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.85, 0.87, 0.9);

function coverageChecker(fontBytes, fontkitLib) {
  let fk = null;
  try {
    fk = fontkitLib.create(fontBytes);
  } catch (e) {
    fk = null;
  }
  return (cp) => {
    if (!fk) return true;
    try {
      return !!fk.glyphForCodePoint(cp);
    } catch (e) {
      return false;
    }
  };
}

function sanitize(text, canRender) {
  let out = '';
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    if (cp === 0x20 || cp === 0x09) { out += ' '; continue; }
    if (cp === 0x0a) { out += ' '; continue; }
    if (cp < 32) continue;
    if (cp >= 0xfe00 && cp <= 0xfe0f) continue; // variation selectors
    if (cp >= 0x1f000) { out += ''; continue; } // emoji and pictographs: drop
    if (!canRender(cp)) { continue; }
    out += ch;
  }
  return out;
}

export async function buildTextPdf(opts) {
  const {
    title = '',
    body = '',
    family = 'amiri',
    fontSize = 12,
    lineHeight = 1.9,
    align = 'right',
    pageSize = 'A4',
    margin = 56,
    showNumbers = true,
    footerNote = '',
    fontBytes, // {regular: ArrayBuffer, bold: ArrayBuffer}
  } = opts;

  const doc = await PDFDocument.create();
  doc.registerFontkit(makeArabicFontkit(fontkit));
  const reg = await doc.embedFont(fontBytes.regular, { subset: false });
  const bold = await doc.embedFont(fontBytes.bold, { subset: false });
  const canReg = coverageChecker(fontBytes.regular, fontkit);
  const canBold = coverageChecker(fontBytes.bold, fontkit);

  doc.setTitle(title || 'مستند');
  doc.setCreator('Zeko Scanner');
  doc.setProducer('Zeko Scanner — Mohamed Maged');
  doc.setLanguage('ar');

  const [pw, ph] = PAGE_SIZES[pageSize] || PAGE_SIZES.A4;
  const contentW = pw - margin * 2;

  const measure = (text, size, isBold) => {
    const font = isBold ? bold : reg;
    const can = isBold ? canBold : canReg;
    const safe = sanitize(text, can);
    try {
      return font.widthOfTextAtSize(safe, size);
    } catch (e) {
      return safe.length * size * 0.5;
    }
  };

  const drawLine = (page, text, x, y, size, isBold, color) => {
    const font = isBold ? bold : reg;
    const can = isBold ? canBold : canReg;
    const safe = sanitize(text, can);
    if (!safe.trim()) return;
    try {
      page.drawText(safe, { x, y, size, font, color });
    } catch (e) {
      /* skip unencodable line rather than fail the export */
    }
  };

  const spaceW = (size) => {
    try {
      return reg.widthOfTextAtSize(' ', size);
    } catch (e) {
      return size * 0.25;
    }
  };

  // Wrap one paragraph into lines of logical text.
  const wrap = (text, size, isBold, maxW, firstIndent = 0) => {
    const parts = String(text).split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = [];
    let curW = 0;
    const sw = spaceW(size);
    for (const w of parts) {
      const ww = measure(w, size, isBold);
      const limit = maxW - (lines.length === 0 ? firstIndent : 0);
      if (cur.length && curW + sw + ww > limit) {
        lines.push(cur.join(' '));
        cur = [w];
        curW = ww;
      } else {
        curW += (cur.length ? sw : 0) + ww;
        cur.push(w);
      }
      // a single word wider than the line: hard break it
      while (ww > maxW && cur.length === 1) {
        let cut = '';
        let acc = 0;
        for (const ch of w) {
          const cw = measure(ch, size, isBold);
          if (acc + cw > maxW && cut) break;
          acc += cw;
          cut += ch;
        }
        if (!cut || cut.length >= w.length) break;
        lines.push(cut);
        cur = [w.slice(cut.length)];
        curW = measure(cur[0], size, isBold);
      }
    }
    if (cur.length) lines.push(cur.join(' '));
    return lines.length ? lines : [''];
  };

  // ---- build the line plan -------------------------------------------------
  const plan = []; // {text, size, bold, color, spaceBefore, indent, rule}
  const blocks = parseBlocks(body);

  if (title && title.trim()) {
    for (const ln of wrap(title.trim(), 21, true, contentW)) {
      plan.push({ text: ln, size: 21, bold: true, color: INK, spaceBefore: 0, align: 'center' });
    }
    plan.push({ rule: true, spaceBefore: 10, spaceAfter: 14 });
  }

  for (const b of blocks) {
    if (b.type === 'gap') { plan.push({ gap: 8 }); continue; }
    if (b.type === 'hr') { plan.push({ rule: true, spaceBefore: 6, spaceAfter: 10 }); continue; }
    if (b.type === 'h1') {
      plan.push({ gap: 6 });
      for (const ln of wrap(b.text, 17, true, contentW)) {
        plan.push({ text: ln, size: 17, bold: true, color: INK, spaceBefore: 2 });
      }
      plan.push({ gap: 4 });
      continue;
    }
    if (b.type === 'h2') {
      plan.push({ gap: 4 });
      for (const ln of wrap(b.text, 14, true, contentW)) {
        plan.push({ text: ln, size: 14, bold: true, color: INK, spaceBefore: 2 });
      }
      plan.push({ gap: 2 });
      continue;
    }
    if (b.type === 'li') {
      const indent = 16;
      const ls = wrap(b.text, fontSize, false, contentW - indent);
      ls.forEach((ln, i) => {
        plan.push({
          text: ln,
          size: fontSize,
          bold: false,
          color: INK,
          indent,
          bullet: i === 0,
          align,
        });
      });
      plan.push({ gap: 3 });
      continue;
    }
    if (b.type === 'quote') {
      const ls = wrap(b.text, fontSize, false, contentW - 14);
      for (const ln of ls) {
        plan.push({ text: ln, size: fontSize, color: MUTED, indent: 14, quoteBar: true, align });
      }
      plan.push({ gap: 4 });
      continue;
    }
    const ls = wrap(b.text, fontSize, false, contentW);
    for (const ln of ls) {
      plan.push({ text: ln, size: fontSize, bold: false, color: INK, align });
    }
    plan.push({ gap: 4 });
  }

  // ---- paginate and draw ---------------------------------------------------
  let page = doc.addPage([pw, ph]);
  let y = ph - margin;
  let pageNo = 1;
  const bottomLimit = margin + (showNumbers || footerNote ? 22 : 0);
  const lineGap = (size) => size * lineHeight;

  const header = () => {
    if (pageNo === 1 || !title) return;
    const t = sanitize(title, canReg);
    const w = measure(t, 8.5, false);
    page.drawText(t, { x: pw - margin - w, y: ph - margin + 22, size: 8.5, font: reg, color: MUTED });
    page.drawLine({
      start: { x: margin, y: ph - margin + 16 },
      end: { x: pw - margin, y: ph - margin + 16 },
      thickness: 0.5,
      color: LINE,
    });
  };

  const newPage = () => {
    page = doc.addPage([pw, ph]);
    pageNo += 1;
    y = ph - margin;
    header();
  };

  for (const item of plan) {
    if (item.gap) {
      y -= item.gap;
      continue;
    }
    if (item.rule) {
      const need = (item.spaceBefore || 0) + (item.spaceAfter || 0) + 8;
      if (y - need < bottomLimit) { newPage(); }
      y -= item.spaceBefore || 0;
      page.drawLine({
        start: { x: margin, y },
        end: { x: pw - margin, y },
        thickness: 0.6,
        color: LINE,
      });
      y -= item.spaceAfter || 0;
      continue;
    }
    const lh = lineGap(item.size);
    const need = lh + (item.spaceBefore || 0);
    if (y - need < bottomLimit) newPage();
    y -= item.spaceBefore || 0;

    const indent = item.indent || 0;
    const w = measure(item.text, item.size, item.bold);
    let x;
    if (item.align === 'center') x = (pw - w) / 2;
    else if (item.align === 'left') x = margin + indent;
    else x = pw - margin - indent - w;

    if (item.bullet) {
      const bx = pw - margin - 6;
      drawLine(page, '•', bx, y, item.size, true, INK);
    }
    if (item.quoteBar) {
      page.drawLine({
        start: { x: pw - margin, y: y - 3 },
        end: { x: pw - margin, y: y + item.size },
        thickness: 2,
        color: rgb(0.87, 0.89, 0.93),
      });
    }
    drawLine(page, item.text, x, y, item.size, item.bold, item.color);
    y -= lh;
  }

  // footers
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const parts = [];
    if (footerNote) parts.push(footerNote);
    if (showNumbers && pages.length > 1) parts.push(`${i + 1} / ${pages.length}`);
    if (!parts.length) return;
    const txt = parts.join('  ·  ');
    const w = reg.widthOfTextAtSize(txt, 8.5);
    p.drawText(txt, {
      x: (pw - w) / 2,
      y: margin - 18,
      size: 8.5,
      font: reg,
      color: MUTED,
    });
  });

  return await doc.save();
}
