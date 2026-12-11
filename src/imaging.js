// Image pipeline for the scanner: perspective correction, rotation and the
// document clean-up filters. Everything works on plain canvases.

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function fitCanvas(src, maxSide) {
  const w = src.width || src.videoWidth;
  const h = src.height || src.videoHeight;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const c = makeCanvas(w * scale, h * scale);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

// ---------------------------------------------------------------- perspective
function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => row.concat([b[i]]));
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-12) return null;
    [M[col], M[piv]] = [M[piv], M[col]];
    const d = M[col][col];
    for (let c2 = col; c2 <= n; c2++) M[col][c2] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      if (!f) continue;
      for (let c2 = col; c2 <= n; c2++) M[r][c2] -= f * M[col][c2];
    }
  }
  return M.map((row) => row[n]);
}

// Homography mapping dst (rectangle corners) -> src (the quad the user picked)
function homography(dst, src) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i];
    const [u, v] = src[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  return solveLinear(A, b);
}

export function quadSize(quad) {
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const w = Math.max(dist(quad[0], quad[1]), dist(quad[3], quad[2]));
  const h = Math.max(dist(quad[0], quad[3]), dist(quad[1], quad[2]));
  return { w, h };
}

// quad: [[x,y] x4] in source pixels (top-left, top-right, bottom-right, bottom-left)
export function warpPerspective(srcCanvas, quad, maxSide = 2200) {
  const { w: qw, h: qh } = quadSize(quad);
  if (qw < 8 || qh < 8) return fitCanvas(srcCanvas, maxSide);
  const scale = Math.min(1, maxSide / Math.max(qw, qh));
  const outW = Math.max(8, Math.round(qw * scale));
  const outH = Math.max(8, Math.round(qh * scale));

  const sw = srcCanvas.width;
  const sh = srcCanvas.height;
  const sctx = srcCanvas.getContext('2d');
  const src = sctx.getImageData(0, 0, sw, sh).data;

  const dst = [
    [0, 0],
    [outW - 1, 0],
    [outW - 1, outH - 1],
    [0, outH - 1],
  ];
  const H = homography(dst, quad);
  const out = makeCanvas(outW, outH);
  const octx = out.getContext('2d');
  const img = octx.createImageData(outW, outH);
  const od = img.data;

  if (!H) {
    octx.drawImage(srcCanvas, 0, 0, outW, outH);
    return out;
  }
  const [h0, h1, h2, h3, h4, h5, h6, h7] = H;
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const den = h6 * x + h7 * y + 1;
      const u = (h0 * x + h1 * y + h2) / den;
      const v = (h3 * x + h4 * y + h5) / den;
      const oi = (y * outW + x) * 4;
      if (u < 0 || v < 0 || u >= sw - 1 || v >= sh - 1) {
        od[oi] = 255;
        od[oi + 1] = 255;
        od[oi + 2] = 255;
        od[oi + 3] = 255;
        continue;
      }
      const x0 = u | 0;
      const y0 = v | 0;
      const fx = u - x0;
      const fy = v - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sw * 4;
      const i11 = i01 + 4;
      for (let k = 0; k < 3; k++) {
        const a = src[i00 + k] * (1 - fx) + src[i10 + k] * fx;
        const b = src[i01 + k] * (1 - fx) + src[i11 + k] * fx;
        od[oi + k] = a * (1 - fy) + b * fy;
      }
      od[oi + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

// ------------------------------------------------------------------- rotation
export function rotate90(canvas, dir = 1) {
  const out = makeCanvas(canvas.height, canvas.width);
  const ctx = out.getContext('2d');
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((dir > 0 ? 90 : -90) * (Math.PI / 180));
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

export function rotateFine(canvas, deg) {
  if (!deg) return canvas;
  const rad = (deg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const w = canvas.width * cos + canvas.height * sin;
  const h = canvas.width * sin + canvas.height * cos;
  const out = makeCanvas(w, h);
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

// -------------------------------------------------------------------- filters
function toGray(data) {
  const g = new Float32Array(data.length / 4);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    g[j] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  return g;
}

// Box blur on a grayscale plane using a summed-area table.
function boxBlur(gray, w, h, r) {
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      rowSum += gray[y * w + x];
      integral[(y + 1) * (w + 1) + (x + 1)] = integral[y * (w + 1) + (x + 1)] + rowSum;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w - 1, x + r);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[(y1 + 1) * (w + 1) + (x1 + 1)] -
        integral[y0 * (w + 1) + (x1 + 1)] -
        integral[(y1 + 1) * (w + 1) + x0] +
        integral[y0 * (w + 1) + x0];
      out[y * w + x] = sum / area;
    }
  }
  return out;
}

function percentiles(values, lo = 0.02, hi = 0.98) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < values.length; i++) {
    const v = Math.max(0, Math.min(255, values[i])) | 0;
    hist[v]++;
  }
  let total = values.length;
  let acc = 0;
  let plo = 0;
  let phi = 255;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= total * lo) { plo = i; break; }
  }
  acc = 0;
  for (let i = 255; i >= 0; i--) {
    acc += hist[i];
    if (acc >= total * (1 - hi)) { phi = i; break; }
  }
  if (phi <= plo) { phi = 255; plo = 0; }
  return [plo, phi];
}

// تحسينات بتحافظ على الألوان: بطنية/سطوع، تباين قوي (مغناطيس)، وتوضيح نص
function enhanceColor(canvas, mode) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const gray = toGray(d);
  const r = Math.max(12, Math.round(Math.max(w, h) / 40));
  const bg = boxBlur(gray, w, h, r);
  const flat = new Float32Array(gray.length);
  for (let i = 0; i < gray.length; i++) flat[i] = Math.min(255, (gray[i] / Math.max(24, bg[i])) * 235);
  const [lo, hi] = percentiles(flat);
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < flat.length; i++) flat[i] = Math.max(0, Math.min(255, ((flat[i] - lo) / span) * 255));
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    const oldL = Math.max(1, gray[j]);
    const norm = flat[j] / 255;
    let newL = flat[j];
    if (mode === 'bright') newL = 255 * Math.pow(norm, 0.82);
    else if (mode === 'magnet') newL = 255 * Math.pow(norm, 1.28);
    else if (mode === 'text') newL = 255 * Math.pow(norm, 1.42);
    // خلط خفيف مع الأصل عشان الحواف ما تعملش هالة
    if (mode === 'magnet') newL = 0.85 * newL + 0.15 * gray[j];
    if (mode === 'text') newL = 0.82 * newL + 0.18 * gray[j];
    const k = newL / oldL;
    d[i] = Math.min(255, d[i] * k);
    d[i + 1] = Math.min(255, d[i + 1] * k);
    d[i + 2] = Math.min(255, d[i + 2] * k);
    if (mode === 'magnet') {
      const avg = (d[i] + d[i + 1] + d[i + 2]) / 3;
      d[i] = Math.min(255, avg + (d[i] - avg) * 1.2);
      d[i + 1] = Math.min(255, avg + (d[i + 1] - avg) * 1.2);
      d[i + 2] = Math.min(255, avg + (d[i + 2] - avg) * 1.2);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// مسح ملوّن نضيف: بيشيل صفرة الإضاءة والظل ويسيب الورقة بيضا والحبر بلونه.
// كل قناة بتتقسم على خلفيتها المتفرّجة، فالورقة بتبقى بيضا في التلات قنوات
// والحبر بيحتفظ بدرجته. بعدها تباين لطيف وتشبّع خفيف عشان الصورة ما تبقاش باهتة.
function flattenColor(canvas, { power = 0.82, sat = 1.16, blend = 0.08 } = {}) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  // الخلفية بتتحسب على نسخة مصغّرة (ربع المقاس) — أسرع ١٦ مرة ونتيجتها ناعمة أصلاً
  const sw = Math.max(8, Math.round(w / 4));
  const sh = Math.max(8, Math.round(h / 4));
  const small = document.createElement('canvas');
  small.width = sw;
  small.height = sh;
  const sctx = small.getContext('2d');
  sctx.drawImage(canvas, 0, 0, sw, sh);
  const sd = sctx.getImageData(0, 0, sw, sh).data;
  const n = sw * sh;
  const chR = new Float32Array(n);
  const chG = new Float32Array(n);
  const chB = new Float32Array(n);
  for (let i = 0, j = 0; i < sd.length; i += 4, j++) {
    chR[j] = sd[i];
    chG[j] = sd[i + 1];
    chB[j] = sd[i + 2];
  }
  const r = Math.max(6, Math.round(Math.max(sw, sh) / 9));
  const bR = boxBlur(chR, sw, sh, r);
  const bG = boxBlur(chG, sw, sh, r);
  const bB = boxBlur(chB, sw, sh, r);
  for (let y = 0, i = 0; y < h; y++) {
    const sy = Math.min(sh - 1, (y * sh / h) | 0);
    for (let x = 0; x < w; x++, i += 4) {
      const sx = Math.min(sw - 1, (x * sw / w) | 0);
      const b = sy * sw + sx;
      const refR = Math.max(20, bR[b]);
      const refG = Math.max(20, bG[b]);
      const refB = Math.max(20, bB[b]);
      const lum = 0.299 * refR + 0.587 * refG + 0.114 * refB;
      // قسوة أقل في المناطق الغامقة عشان الحبر ما يبانش مسطّح
      const k = lum < 70 ? 0.55 : 1;
      let R = 255 * Math.pow(d[i] / refR, power * k);
      let G = 255 * Math.pow(d[i + 1] / refG, power * k);
      let B = 255 * Math.pow(d[i + 2] / refB, power * k);
      const m = 0.299 * R + 0.587 * G + 0.114 * B;
      R = m + (R - m) * sat;
      G = m + (G - m) * sat;
      B = m + (B - m) * sat;
      d[i] = R * (1 - blend) + d[i] * blend;
      d[i + 1] = G * (1 - blend) + d[i + 1] * blend;
      d[i + 2] = B * (1 - blend) + d[i + 2] * blend;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// mode: 'color' | 'photo' | 'bright' | 'magnet' | 'text' | 'auto' | 'bw' | 'gray'
export function applyFilter(canvas, mode = 'color') {
  if (mode === 'photo') return canvas;
  if (mode === 'color' || mode === 'auto') return flattenColor(canvas);
  if (mode === 'bright' || mode === 'magnet' || mode === 'text') return enhanceColor(canvas, mode);
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const gray = toGray(d);

  // illumination correction: divide by a heavily blurred copy of the page
  const r = Math.max(12, Math.round(Math.max(w, h) / 40));
  const bg = boxBlur(gray, w, h, r);
  const flat = new Float32Array(gray.length);
  for (let i = 0; i < gray.length; i++) {
    flat[i] = Math.min(255, (gray[i] / Math.max(24, bg[i])) * 235);
  }

  const [lo, hi] = percentiles(flat);
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < flat.length; i++) {
    let v = Math.max(0, Math.min(255, ((flat[i] - lo) / span) * 255));
    if (v > 188) v = 255 - (255 - v) * 0.28;
    flat[i] = v;
  }

  if (mode === 'bw') {
    const local = boxBlur(flat, w, h, Math.max(8, Math.round(Math.max(w, h) / 120)));
    for (let i = 0; i < flat.length; i++) {
      const t = local[i] - 12;
      flat[i] = flat[i] > t ? 255 : 0;
    }
  }

  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    const v = flat[j];
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.9) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image-load-failed'));
    };
    img.src = url;
  });
}

export function imageToCanvas(img, maxSide = 2400) {
  return fitCanvas(img, maxSide);
}
