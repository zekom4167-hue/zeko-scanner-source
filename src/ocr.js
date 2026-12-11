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
