import fs from 'fs';
import puppeteer from 'puppeteer-core';

const b64 = fs.readFileSync('/downloads/zeko-scanner/test/photo-page.jpg').toString('base64');
const br = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const p = await br.newPage();
await p.setViewport({ width: 414, height: 896, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p.on('pageerror', (e) => console.log('PAGE ERROR:', e.message));

// mock ONLY the in-app java camera; the capacitor camera plugin is absent on purpose
await p.evaluateOnNewDocument((b) => {
  window.Capacitor = {
    isNativePlatform: () => true,
    Plugins: { ZekoCamera: { takePicture: async () => ({ base64: b, format: 'jpeg' }) } },
  };
}, b64);

await p.goto('http://127.0.0.1:8765/', { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1200));
await p.evaluate(() => window.__zs.go('scan'));
await new Promise((r) => setTimeout(r, 600));
await p.click('#btn-open-camera');
await new Promise((r) => setTimeout(r, 2500));
const out = await p.evaluate(() => ({
  path: (document.querySelector('#cam-path') || {}).textContent,
  pages: (window.__zs._state.pages || []).length,
}));
console.log('result:', JSON.stringify(out));
await p.screenshot({ path: '/tmp/shots3/native-java.png' });

// second scenario: java camera throws, capacitor plugin must take over
const p2 = await br.newPage();
await p2.setViewport({ width: 414, height: 896, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await p2.evaluateOnNewDocument((b) => {
  window.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      ZekoCamera: { takePicture: async () => { throw new Error('permission-denied'); } },
      Camera: { getPhoto: async () => ({ base64String: b, format: 'jpeg' }) },
    },
  };
}, b64);
await p2.goto('http://127.0.0.1:8765/', { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1200));
await p2.evaluate(() => window.__zs.go('scan'));
await new Promise((r) => setTimeout(r, 600));
await p2.click('#btn-open-camera');
await new Promise((r) => setTimeout(r, 2500));
const out2 = await p2.evaluate(() => ({
  path: (document.querySelector('#cam-path') || {}).textContent,
  pages: (window.__zs._state.pages || []).length,
}));
console.log('fallback result:', JSON.stringify(out2));

await br.close();
console.log('done');
