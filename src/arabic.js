// Arabic text shaping + bidi ordering for canvas-free rendering (PDF).
// Shaping maps logical Arabic letters to their Arabic Presentation Forms
// (U+FE70..U+FEFF) so a plain font embedder can draw joined Arabic.
import reshaperPkg from 'arabic-persian-reshaper';
import bidiFactory from 'bidi-js';

const { ArabicShaper } = reshaperPkg;

const bidi = bidiFactory();

export function shape(text) {
  try {
    return ArabicShaper.convertArabic(text);
  } catch (e) {
    return text;
  }
}

// Returns the string in visual (left-to-right drawing) order.
export function visual(text, dir = 'rtl') {
  const shaped = shape(text);
  try {
    const levels = bidi.getEmbeddingLevels(shaped, dir);
    return bidi.getReorderedString(shaped, levels);
  } catch (e) {
    return shaped;
  }
}

// Split a paragraph into words keeping the logical order.
export function words(text) {
  return text.split(/\s+/).filter(Boolean);
}
