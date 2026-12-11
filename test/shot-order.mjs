import puppeteer from 'puppeteer-core';
const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage'] });
const p = await br.newPage();
await p.setViewport({ width: 414, height: 896, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p.on('pageerror', (e) => console.log('PAGE ERROR:', e.message));
await p.evaluateOnNewDocument(() => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; });
await p.goto('http://127.0.0.1:8765/', { waitUntil: 'networkidle2' });
await new Promise(r => setTimeout(r, 1200));
await p.evaluate(() => window.__zs.go('scan'));
const files = ['/tmp/card-front.png', '/tmp/card-back.png', '/tmp/book.png'];
for (let k = 0; k < files.length; k++) {
  const next = p.waitForFileChooser({ timeout: 20000 });
  const sel = k === 0 ? '#btn-open-camera' : '#btn-scan-more';
  const ch = (await Promise.all([next, p.click(sel)]))[0];
  await ch.accept([files[k]]);
  await new Promise(r => setTimeout(r, 2600));
}
const before = await p.evaluate(() => window.__zs._state.pages.map(x => x.id.slice(-3)));
await p.evaluate(() => window.__zs.rotatePage(0));
await new Promise(r => setTimeout(r, 1500));
await p.evaluate(() => window.__zs.movePage(2, -1));
await new Promise(r => setTimeout(r, 1200));
const after = await p.evaluate(() => window.__zs._state.pages.map(x => ({ id: x.id.slice(-3), rot: x.rot })));
console.log('before:', JSON.stringify(before));
console.log('after :', JSON.stringify(after));
await p.screenshot({ path: '/tmp/shots3/order.png', fullPage: true });
await br.close();
console.log('done');
