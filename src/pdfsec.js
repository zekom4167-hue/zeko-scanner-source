// PDF writer for scanned page images, with optional password protection.
// pdf-lib cannot encrypt, so this module writes the file itself: a small
// object list, an xref table, and the PDF standard security handler with
// RC4 128-bit (revision 3), which every reader accepts.

/* ------------------------------------------------------------------ MD5 */
function md5(bytes) {
  const K = new Int32Array(64);
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
  const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
  const ml = bytes.length;
  const withPad = new Uint8Array((((ml + 8) >>> 6) + 1) * 64);
  withPad.set(bytes);
  withPad[ml] = 0x80;
  const bitLen = ml * 8;
  const dv = new DataView(withPad.buffer);
  dv.setUint32(withPad.length - 8, bitLen >>> 0, true);
  dv.setUint32(withPad.length - 4, Math.floor(bitLen / 4294967296), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const M = new Int32Array(16);
  for (let off = 0; off < withPad.length; off += 64) {
    for (let i = 0; i < 16; i++) M[i] = dv.getInt32(off + i * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
      else { F = C ^ (B | ~D); g = (7 * i) & 15; }
      const tmp = D;
      D = C;
      C = B;
      const x = (A + F + K[i] + M[g]) | 0;
      B = (B + ((x << S[i]) | (x >>> (32 - S[i])))) | 0;
      A = tmp;
    }
    a0 = (a0 + A) | 0;
    b0 = (b0 + B) | 0;
    c0 = (c0 + C) | 0;
    d0 = (d0 + D) | 0;
  }
  const out = new Uint8Array(16);
  const odv = new DataView(out.buffer);
  odv.setInt32(0, a0, true);
  odv.setInt32(4, b0, true);
  odv.setInt32(8, c0, true);
  odv.setInt32(12, d0, true);
  return out;
}

/* ------------------------------------------------------------------ RC4 */
function rc4(key, data) {
  const S = new Uint8Array(256);
  for (let i = 0; i < 256; i++) S[i] = i;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + S[i] + key[i % key.length]) & 255;
    const t = S[i]; S[i] = S[j]; S[j] = t;
  }
  const out = new Uint8Array(data.length);
  let i2 = 0;
  j = 0;
  for (let k = 0; k < data.length; k++) {
    i2 = (i2 + 1) & 255;
    j = (j + S[i2]) & 255;
    const t = S[i2]; S[i2] = S[j]; S[j] = t;
    out[k] = data[k] ^ S[(S[i2] + S[j]) & 255];
  }
  return out;
}

const PAD = new Uint8Array([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

function padPassword(pw) {
  const p = new TextEncoder().encode(pw || '');
  const out = new Uint8Array(32);
  const n = Math.min(32, p.length);
  out.set(p.slice(0, n));
  out.set(PAD.slice(0, 32 - n), n);
  return out;
}

function concat(...arrs) {
  let len = 0;
  for (const a of arrs) len += a.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
}

function hex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

// Builds the /O and /U entries and the file key for RC4-128 (revision 3).
function securityHandler(userPw, ownerPw, idBytes, perms) {
  const n = 16;
  const ownerPad = padPassword(ownerPw || userPw);
  let ok = md5(ownerPad);
  for (let i = 0; i < 50; i++) ok = md5(ok);
  const O = new Uint8Array(32);
  let oTmp = rc4(ok.slice(0, n), padPassword(userPw));
  O.set(oTmp);
  for (let i = 1; i <= 19; i++) {
    const k = new Uint8Array(n);
    for (let b = 0; b < n; b++) k[b] = ok[b] ^ i;
    oTmp = rc4(k, oTmp);
    O.set(oTmp, 0);
  }
  const pBytes = new Uint8Array(4);
  new DataView(pBytes.buffer).setInt32(0, perms, true);
  let h = md5(concat(padPassword(userPw), O, pBytes, idBytes));
  for (let i = 0; i < 50; i++) h = md5(h.slice(0, n));
  const fileKey = h.slice(0, n);
  const uSeed = md5(concat(PAD, idBytes));
  let u = rc4(fileKey, uSeed);
  for (let i = 1; i <= 19; i++) {
    const k = new Uint8Array(n);
    for (let b = 0; b < n; b++) k[b] = fileKey[b] ^ i;
    u = rc4(k, u);
  }
  const U = new Uint8Array(32);
  U.set(u);
  return { O, U, fileKey };
}

function objectKey(fileKey, num, gen) {
  const extra = new Uint8Array(5);
  extra[0] = num & 255;
  extra[1] = (num >> 8) & 255;
  extra[2] = (num >> 16) & 255;
  extra[3] = gen & 255;
  extra[4] = (gen >> 8) & 255;
  const d = md5(concat(fileKey, extra));
  return d.slice(0, Math.min(fileKey.length + 5, 16));
}

const PAGE_SIZES = { A4: [595.28, 841.89], Letter: [612, 792] };

/**
 * pages: [{ jpeg: Uint8Array, width, height }]
 * options: { pageMode: 'A4'|'Letter'|'fit', margin, password }
 * Returns Uint8Array of the PDF file.
 */
export function writeImagePdf(pages, { pageMode = 'A4', margin = 16, password = '', title = '' } = {}) {
  const encrypt = !!(password && password.length);
  const id = md5(concat(new TextEncoder().encode('zeko-' + Date.now() + '-' + pages.length), PAD.slice(0, 8)));
  const sec = encrypt ? securityHandler(password, password, id, -1) : null;

  // object plan
  const objs = []; // {num, bytes}  bytes = full object body (without "n 0 obj")
  const add = (obj) => { const num = objs.length + 1; objs.push(Object.assign({ num }, obj || {})); return num; };

  const catalogNum = add(null);
  const pagesNum = add(null);
  const pageObjs = [];
  const enc = (num, data) => (encrypt ? rc4(objectKey(sec.fileKey, num, 0), data) : data);

  const pageRefs = [];
  pages.forEach((p, idx) => {
    const [pw, ph] = pageMode === 'fit' ? [p.width, p.height] : PAGE_SIZES[pageMode] || PAGE_SIZES.A4;
    const availW = pw - margin * 2;
    const availH = ph - margin * 2;
    const scale = Math.min(availW / p.width, availH / p.height);
    const iw = p.width * scale;
    const ih = p.height * scale;
    const ix = (pw - iw) / 2;
    const iy = (ph - ih) / 2;

    const imgNum = objs.length + 1;
    const imgDict = `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`;
    const imgEnc = enc(imgNum, p.jpeg);
    add({ dict: imgDict, stream: imgEnc });

    const content = `q\n${iw.toFixed(2)} 0 0 ${ih.toFixed(2)} ${ix.toFixed(2)} ${iy.toFixed(2)} cm\n/Im0 Do\nQ\n`;
    const contentBytes = new TextEncoder().encode(content);
    const contentNum = objs.length + 1;
    const contentEnc = enc(contentNum, contentBytes);
    add({ dict: `<< /Length ${contentEnc.length} >>`, stream: contentEnc });

    const pageNum = objs.length + 1;
    add({
      dict: `<< /Type /Page /Parent ${pagesNum} 0 R /MediaBox [0 0 ${pw.toFixed(2)} ${ph.toFixed(2)}] ` +
        `/Resources << /XObject << /Im0 ${imgNum} 0 R >> >> /Contents ${contentNum} 0 R >>`,
    });
    pageRefs.push(`${pageNum} 0 R`);
    pageObjs.push(pageNum);
  });

  objs[catalogNum - 1].dict = `<< /Type /Catalog /Pages ${pagesNum} 0 R >>`;
  objs[pagesNum - 1].dict = `<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pageRefs.length} >>`;

  let encryptNum = 0;
  if (encrypt) {
    const O = hex(sec.O);
    const U = hex(sec.U);
    encryptNum = add({
      dict: `<< /Filter /Standard /V 2 /R 3 /Length 128 /P -1 /O <${O}> /U <${U}> >>`,
    });
  }

  // serialise
  const chunks = [];
  const enc2 = new TextEncoder();
  const push = (s) => chunks.push(typeof s === 'string' ? enc2.encode(s) : s);
  push('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
  const offsets = [];
  let pos = chunks.reduce((a, c) => a + c.length, 0);
  for (const o of objs) {
    offsets[o.num] = pos;
    const head = `${o.num} 0 obj\n`;
    const dict = o.dict || '';
    const body = o.stream ? concat(enc2.encode(dict + '\nstream\n'), o.stream, enc2.encode('\nendstream')) : enc2.encode(dict);
    push(head); push(body); push('\nendobj\n');
    pos += head.length + body.length + '\nendobj\n'.length;
  }
  const xrefPos = pos;
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  const idHex = hex(id);
  const trailer = `trailer\n<< /Size ${objs.length + 1} /Root ${catalogNum} 0 R` +
    (encrypt ? ` /Encrypt ${encryptNum} 0 R /ID [<${idHex}> <${idHex}>]` : ` /ID [<${idHex}> <${idHex}>]`) +
    ` >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  push(xref);
  push(trailer);
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/**
 * Pulls the embedded JPEG images out of a PDF that this app produced
 * (image pages with DCTDecode streams). Returns Uint8Array list.
 */
export function extractJpegs(bytes) {
  const out = [];
  const s = new TextDecoder('latin1').decode(bytes);
  const re = /\/Subtype\s*\/Image[\s\S]{0,500}?\/Length\s+(\d+)[\s\S]{0,300}?stream\r?\n/g;
  let m;
  while ((m = re.exec(s))) {
    const head = s.slice(Math.max(0, m.index - 60), m.index + 500);
    if (!/DCTDecode/.test(head)) continue;
    const len = parseInt(m[1], 10);
    const start = m.index + m[0].length;
    if (!len || start + len > bytes.length) continue;
    out.push(bytes.slice(start, start + len));
  }
  return out;
}
