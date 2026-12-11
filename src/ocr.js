// tesseract.js loader for Arabic OCR, fetched on demand.
const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js';

let workerPromise = null;

async function getWorker(onProgress) {
  if (!workerPromise) {
    workerPromise = (async () => {
      const mod = await import(/* @vite-ignore */ TESSERACT);
      const createWorker = mod.createWorker || (mod.default && mod.default.createWorker);
      if (!createWorker) throw new Error('ocr-loader-failed');
      const worker = await createWorker('ara', 1, {
        logger: (m) => {
          if (onProgress && m.status === 'recognizing text') onProgress(Math.round(m.progress * 100));
        },
      });
      return worker;
    })();
  }
  return workerPromise;
}

// Returns the text plus what the engine itself reports about this page, so the
// app can show a number that comes from the file instead of a fixed claim.
export async function ocrCanvas(canvas, onProgress) {
  const worker = await getWorker(onProgress);
  const { data } = await worker.recognize(canvas);
  const text = data.text || '';
  const words = text.split(/\s+/).filter(Boolean).length;
  const confidence = typeof data.confidence === 'number' ? Math.round(data.confidence) : null;
  return { text, words, confidence };
}

// Words with their positions, so a scanned table can be rebuilt as columns.
export async function ocrCanvasWords(canvas, onProgress) {
  const worker = await getWorker(onProgress);
  const { data } = await worker.recognize(canvas);
  const words = (data.words || [])
    .filter((w) => w && w.text && w.bbox && String(w.text).trim())
    .map((w) => ({ text: String(w.text).trim(), x0: w.bbox.x0, x1: w.bbox.x1, y0: w.bbox.y0, y1: w.bbox.y1 }));
  return { text: data.text || '', words, width: canvas.width, height: canvas.height };
}
