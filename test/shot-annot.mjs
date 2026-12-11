import fs from 'fs';
import puppeteer from 'puppeteer-core';

const OUT = '/tmp/dl3';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const br = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const p = await br.newPage();
await p.setViewport({ width: 414, height: 896, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p.on('pageerror', (e) => console.log('PAGE ERROR:', e.message));
const cdp = await p.createCDPSession();
await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: OUT });
await p.evaluateOnNewDocument(() => {
  window.Capacitor = { isNativePlatform: () => true, Plugins: {} };
});
await p.goto('http://127.0.0.1:8765/', { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1200));
await p.evaluate(() => window.__zs.go('scan'));
const [ch] = await Promise.all([p.waitForFileChooser({ timeout: 15000 }), p.click('#btn-open-camera')]);
await ch.accept(['/tmp/book.png']);
await new Promise((r) => setTimeout(r, 3000));
await p.evaluate(() => window.__zs.editPage(0));
await new Promise((r) => setTimeout(r, 1200));

// text annotation through the sheet
await p.evaluate(() => document.querySelector('#btn-annot-text').click());
await new Promise((r) => setTimeout(r, 600));
await p.type('#annot-text', 'محمد ماجد — نسخة مراجعة');
await p.evaluate(() => document.querySelector('#annot-save').click());
await new Promise((r) => setTimeout(r, 900));

// highlight drag
await p.evaluate(() => document.querySelector('#btn-annot-hl').click());
const box = await p.evaluate(() => {
  const r = document.querySelector('#editor-canvas').getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
await p.mouse.move(box.x + box.w * 0.2, box.y + box.h * 0.35);
await p.mouse.down();
await p.mouse.move(box.x + box.w * 0.8, box.y + box.h * 0.42, { steps: 8 });
await p.mouse.up();
await new Promise((r) => setTimeout(r, 900));

// pen stroke
await p.evaluate(() => document.querySelector('#btn-annot-pen').click());
await p.mouse.move(box.x + box.w * 0.2, box.y + box.h * 0.75);
await p.mouse.down();
await p.mouse.move(box.x + box.w * 0.5, box.y + box.h * 0.68, { steps: 10 });
await p.mouse.move(box.x + box.w * 0.8, box.y + box.h * 0.8, { steps: 10 });
await p.mouse.up();
await new Promise((r) => setTimeout(r, 1200));

const info = await p.evaluate(() => {
  const pg = window.__zs._state.pages[0];
  return { annots: (pg.annots || []).map((a) => a.t), penPts: (pg.annots || []).filter((a) => a.t === 'pen').map((a) => a.pts.length) };
});
console.log('annots:', JSON.stringify(info));
await p.screenshot({ path: '/tmp/shots3/annot-editor.png' });

await p.evaluate(() => window.__zs.go('scan'));
await new Promise((r) => setTimeout(r, 600));
await p.click('#btn-export-pdf');
await new Promise((r) => setTimeout(r, 7000));
console.log('files:', fs.readdirSync(OUT).map((f) => `${f}:${fs.statSync(OUT + '/' + f).size}`).join(', '));
await br.close();
console.log('done');
