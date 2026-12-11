import fs from 'fs';
import puppeteer from 'puppeteer-core';

const BASE = process.argv[2] || 'http://127.0.0.1:8765/';
const OUT = '/tmp/shots3';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jpegB64 = fs.readFileSync('/downloads/zeko-scanner/test/photo-page.jpg').toString('base64');

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
await page.setViewport({ width: 414, height: 896, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
page.on('pageerror', (e) => console.log('PAGE ERROR:', e.message));

// fake the native Capacitor bridge the way the APK provides it
await page.evaluateOnNewDocument((b64) => {
  window.__cameraCalls = [];
  window.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      Camera: {
        getPhoto: async (opts) => {
          window.__cameraCalls.push(opts);
          return { base64String: b64, format: 'jpeg' };
        },
      },
    },
  };
}, jpegB64);

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
await sleep(1200);
await page.screenshot({ path: `${OUT}/home.png`, fullPage: true });

const footer = await page.evaluate(() => {
  const f = document.querySelector('#view-home .owner-footer');
  return f ? f.innerText.replace(/\n/g, ' | ') : 'MISSING';
});
console.log('home footer:', footer);

await page.evaluate(() => window.__zs.go('scan'));
await sleep(800);
const label = await page.evaluate(() => document.querySelector('#btn-open-camera').textContent);
console.log('scan button label:', label);
await page.screenshot({ path: `${OUT}/scan-native.png` });

await page.click('#btn-open-camera');
await sleep(2500);
const result = await page.evaluate(() => ({
  calls: window.__cameraCalls.length,
  opts: window.__cameraCalls[0] || null,
  pages: (window.__zs._state.pages || []).length,
  view: window.__zs._state.view,
}));
console.log('camera result:', JSON.stringify(result));
await page.screenshot({ path: `${OUT}/review-after-native.png` });

await page.evaluate(() => window.__zs.go('plan'));
await sleep(600);
await page.screenshot({ path: `${OUT}/plan.png`, fullPage: true });
const planFooter = await page.evaluate(() => {
  const f = document.querySelector('#view-plan .owner-footer');
  return f ? f.innerText.replace(/\n/g, ' | ') : 'MISSING';
});
console.log('plan footer:', planFooter);

await page.evaluate(() => window.__zs.go('about'));
await sleep(500);
await page.screenshot({ path: `${OUT}/about.png`, fullPage: true });
const aboutLine = await page.evaluate(() => document.querySelector('[data-owner-ar]').textContent);
console.log('about line:', aboutLine);

await browser.close();
console.log('done');
