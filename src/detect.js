// Find the photographed page inside the frame.
// 1) Otsu threshold -> bright mask
// 2) largest connected bright blob = the page
// 3) flood the outside from the frame border, so text holes inside the page
//    are not mistaken for the page edge
// 4) fit the four outer sides with least squares and use their intersections
//    as the corners (robust to skew, unlike plain extreme points)
import { makeCanvas } from './imaging.js';

function otsu(gray, hist) {
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      thr = t;
    }
  }
  return thr;
}

function distToSeg(p, a, b) {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const len2 = vx * vx + vy * vy || 1;
  let t = ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / len2;
  t = Math.max(0, Math.min(1, t));
  const dx = p[0] - (a[0] + t * vx);
  const dy = p[1] - (a[1] + t * vy);
  return Math.sqrt(dx * dx + dy * dy);
}

function fitLine(pts) {
  if (pts.length < 10) return null;
  let mx = 0;
  let my = 0;
  for (const [x, y] of pts) {
    mx += x;
    my += y;
  }
  mx /= pts.length;
  my /= pts.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const [x, y] of pts) {
    const dx = x - mx;
    const dy = y - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { px: mx, py: my, dx: Math.cos(theta), dy: Math.sin(theta) };
}

function intersect(l1, l2) {
  const det = l1.dx * -l2.dy - l1.dy * -l2.dx;
  if (Math.abs(det) < 1e-6) return null;
  const rx = l2.px - l1.px;
  const ry = l2.py - l1.py;
  const t = (rx * -l2.dy - ry * -l2.dx) / det;
  return [l1.px + t * l1.dx, l1.py + t * l1.dy];
}

export function detectPageQuad(canvas, fallback) {
  const maxSide = 420;
  const scale = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
  const w = Math.max(8, Math.round(canvas.width * scale));
  const h = Math.max(8, Math.round(canvas.height * scale));
  const small = makeCanvas(w, h);
  const ctx = small.getContext('2d');
  ctx.drawImage(canvas, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const n = w * h;
  const gray = new Uint8Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    const v = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0;
    gray[j] = v;
    hist[v]++;
  }
  const thr = otsu(gray, hist);
  const bright = new Uint8Array(n);
  for (let i = 0; i < n; i++) bright[i] = gray[i] > thr ? 1 : 0;

  // largest bright component
  const label = new Int32Array(n).fill(-1);
  const stack = [];
  let bestId = -1;
  let bestCount = 0;
  let nextId = 0;
  for (let start = 0; start < n; start++) {
    if (!bright[start] || label[start] !== -1) continue;
    const id = nextId++;
    let count = 0;
    stack.length = 0;
    stack.push(start);
    label[start] = id;
    while (stack.length) {
      const idx = stack.pop();
      count++;
      const x = idx % w;
      const y = (idx - x) / w;
      if (x > 0 && bright[idx - 1] && label[idx - 1] === -1) { label[idx - 1] = id; stack.push(idx - 1); }
      if (x < w - 1 && bright[idx + 1] && label[idx + 1] === -1) { label[idx + 1] = id; stack.push(idx + 1); }
      if (y > 0 && bright[idx - w] && label[idx - w] === -1) { label[idx - w] = id; stack.push(idx - w); }
      if (y < h - 1 && bright[idx + w] && label[idx + w] === -1) { label[idx + w] = id; stack.push(idx + w); }
    }
    if (count > bestCount) {
      bestCount = count;
      bestId = id;
    }
  }
  if (bestId < 0 || bestCount < n * 0.15) return fallback;

  // flood the frame border through everything that is not the page:
  // what it reaches is the outside world, the holes it cannot reach are text
  const outside = new Uint8Array(n);
  stack.length = 0;
  const seed = (idx) => {
    if (label[idx] !== bestId && !outside[idx]) {
      outside[idx] = 1;
      stack.push(idx);
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (stack.length) {
    const idx = stack.pop();
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) seed(idx - 1);
    if (x < w - 1) seed(idx + 1);
    if (y > 0) seed(idx - w);
    if (y < h - 1) seed(idx + w);
  }

  // outer boundary of the page only
  const edge = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (label[i] !== bestId) continue;
      if (outside[i - 1] || outside[i + 1] || outside[i - w] || outside[i + w]) edge.push([x, y]);
    }
  }
  if (edge.length < 24) return fallback;

  // seed quad from the extreme points of the page component
  let tl = null;
  let tr = null;
  let br = null;
  let bl = null;
  let minSum = Infinity;
  let maxSum = -Infinity;
  let minDiff = Infinity;
  let maxDiff = -Infinity;
  for (const [x, y] of edge) {
    const s = x + y;
    const df = x - y;
    if (s < minSum) { minSum = s; tl = [x, y]; }
    if (s > maxSum) { maxSum = s; br = [x, y]; }
    if (df > maxDiff) { maxDiff = df; tr = [x, y]; }
    if (df < minDiff) { minDiff = df; bl = [x, y]; }
  }
  if (!tl || !tr || !br || !bl) return fallback;

  let q = [tl, tr, br, bl];
  const tol = Math.max(w, h) * 0.05;
  for (let iter = 0; iter < 4; iter++) {
    const sides = [[], [], [], []];
    for (const p of edge) {
      let bi = 0;
      let bd = Infinity;
      for (let s = 0; s < 4; s++) {
        const dd = distToSeg(p, q[s], q[(s + 1) % 4]);
        if (dd < bd) {
          bd = dd;
          bi = s;
        }
      }
      if (bd < tol) sides[bi].push(p);
    }
    const lines = sides.map((s) => fitLine(s));
    if (lines.some((l) => !l)) break;
    const next = [];
    let sane = true;
    for (let s = 0; s < 4; s++) {
      const ip = intersect(lines[(s + 3) % 4], lines[s]);
      if (!ip || !isFinite(ip[0]) || !isFinite(ip[1])) {
        sane = false;
        break;
      }
      next[s] = ip;
    }
    if (!sane) break;
    q = next;
  }

  return q.map(([x, y]) => [Math.min(1, Math.max(0, x / w)), Math.min(1, Math.max(0, y / h))]);
}
