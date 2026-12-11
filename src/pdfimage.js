// PDF built from scanned page images, with optional signature overlays.
import { PDFDocument, rgb } from 'pdf-lib';

export const PAGE_SIZES = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
};

/**
 * pages: [{ jpeg: Uint8Array, width, height }]
 * sigs:  [{ page: number, png: Uint8Array, rect: {x,y,w,h} }]  rect is 0..1, y from top
 */
export async function buildImagePdf({ pages, pageMode = 'A4', margin = 18, sigs = [] }) {
  const doc = await PDFDocument.create();
  doc.setCreator('Zeko Scanner');
  doc.setProducer('Zeko Scanner — Mohamed Maged');

  const embedded = [];
  for (const p of pages) {
    embedded.push(await doc.embedJpg(p.jpeg));
  }
  const embeddedSigs = new Map();
  for (const s of sigs) {
    if (!s || !s.png) continue;
    if (!embeddedSigs.has(s.id)) embeddedSigs.set(s.id, await doc.embedPng(s.png));
  }

  pages.forEach((p, i) => {
    let pw;
    let ph;
    if (pageMode === 'fit') {
      pw = p.width;
      ph = p.height;
    } else {
      [pw, ph] = PAGE_SIZES[pageMode] || PAGE_SIZES.A4;
    }
    const page = doc.addPage([pw, ph]);
    page.drawRectangle({ x: 0, y: 0, width: pw, height: ph, color: rgb(1, 1, 1) });

    const availW = pw - margin * 2;
    const availH = ph - margin * 2;
    const scale = Math.min(availW / p.width, availH / p.height);
    const iw = p.width * scale;
    const ih = p.height * scale;
    const ix = (pw - iw) / 2;
    const iy = (ph - ih) / 2;
    page.drawImage(embedded[i], { x: ix, y: iy, width: iw, height: ih });

    for (const s of sigs) {
      if (!s || s.page !== i) continue;
      const img = embeddedSigs.get(s.id);
      if (!img) continue;
      const r = s.rect;
      const sw = r.w * iw;
      const sh = r.h * ih;
      const sx = ix + r.x * iw;
      const sy = iy + ih - (r.y + r.h) * ih;
      page.drawImage(img, { x: sx, y: sy, width: sw, height: sh });
    }
  });

  return await doc.save();
}
