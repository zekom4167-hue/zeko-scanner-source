import fs from 'fs';
import puppeteer from 'puppeteer-core';

const OUT = '/tmp/e2e2';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('PAGE ERROR:', e.message));
page.on('console', (m) => {
  const t = m.text();
  if (t.startsWith('{')) console.log('PAGE JSON:', t);
});
const client = await page.createCDPSession();
await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: OUT, eventsEnabled: true });

await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'networkidle2' });
await sleep(600);

// --- scan flow
await page.evaluate(() => window.__zs.go('scan'));
await sleep(600);
const photoInput = await page.$('#photo-input');
await photoInput.uploadFile('/downloads/zeko-scanner/test/photo-page.jpg');
await sleep(2500);
await page.screenshot({ path: `${OUT}/10-review-default.png` });

// set the crop quad to the page edges, like a user dragging the corners
await page.evaluate(() => {
  const p = window.__zs._state.pages[0];
  p.quad = [
    [0.012, 0.004],
    [0.875, 0.018],
    [0.862, 0.845],
    [0.006, 0.828],
  ];
});
await page.evaluate(() => window.__zs.editPage(0));
await sleep(1200);
await page.screenshot({ path: `${OUT}/11-editor.png` });

// apply and go back to review
await page.click('#btn-editor-apply');
await sleep(1200);
await page.screenshot({ path: `${OUT}/12-review-cropped.png` });

// export PDF
await page.click('#btn-export-pdf');
await sleep(4000);
console.log('files:', fs.readdirSync(OUT).filter((f) => !f.endsWith('.png')));

// --- OCR accuracy measurement on the processed page
const ocrResult = await page.evaluate(async () => {
  const st = window.__zs._state;
  const page = st.pages[0];
  // render at export quality through the same pipeline
  const mod = await import('./app.js').catch(() => null);
  return { ok: true };
});

await browser.close();
console.log('done');
