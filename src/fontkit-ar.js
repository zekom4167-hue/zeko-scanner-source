// pdf-lib's bundled fontkit does not run an Arabic shaper: it maps each
// character to its base glyph, so joined Arabic comes out as isolated letters.
// This wrapper keeps pdf-lib's PDF writing but replaces the text layout step
// with our own shaping (Arabic Presentation Forms) plus bidi visual ordering,
// returning the matching glyphs so advances and /W stay consistent.
import { visual } from './arabic.js';

export function makeArabicFontkit(fontkit, { dir = 'rtl' } = {}) {
  return {
    ...fontkit,
    create(bytes, postscriptName) {
      const font = fontkit.create(bytes, postscriptName);
      const cache = new Map();
      font.layout = (text) => {
        const v = visual(String(text), dir);
        const glyphs = [];
        let total = 0;
        for (const ch of v) {
          const cp = ch.codePointAt(0);
          let g = cache.get(cp);
          if (!g) {
            g = font.glyphForCodePoint(cp);
            cache.set(cp, g);
          }
          glyphs.push(g);
          total += g.advanceWidth || 0;
        }
        return { glyphs, positions: [], advanceWidth: total };
      };
      return font;
    },
  };
}
