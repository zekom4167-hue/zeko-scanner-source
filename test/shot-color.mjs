import fs from 'fs';
import puppeteer from 'puppeteer-core';

const OUT = '/tmp/dl';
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
await new Promise((r) => setTimeout(r, 600));

const [chooser] = await Promise.all([p.waitForFileChooser({ timeout: 15000 }), p.click('#btn-open-camera')]);
await chooser.accept(['/tmp/color-page.png']);
await new Promise((r) => setTimeout(r, 3000));

const info = await p.evaluate(() => {
  const pg = (window.__zs._state.pages || [])[0];
  return { pages: window.__zs._state.pages.length, filter: pg && pg.filter };
});
console.log('page info:', JSON.stringify(info));
await p.screenshot({ path: '/tmp/shots3/color-review.png' });

await p.evaluate(() => window.__zs.go('scan'));
await new Promise((r) => setTimeout(r, 400));
await p.click('#btn-export-pdf');
await new Promise((r) => setTimeout(r, 6000));
console.log('downloads:', fs.readdirSync(OUT));
await br.close();
console.log('done');
