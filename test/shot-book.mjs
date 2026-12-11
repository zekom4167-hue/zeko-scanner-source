import puppeteer from 'puppeteer-core';
const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage'] });
const p = await br.newPage();
await p.setViewport({ width: 414, height: 896, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p.on('pageerror', (e) => console.log('PAGE ERROR:', e.message));
await p.evaluateOnNewDocument(() => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; });
await p.goto('http://127.0.0.1:8765/', { waitUntil: 'networkidle2' });
await new Promise(r => setTimeout(r, 1200));
await p.evaluate(() => window.__zs.go('scan'));
const [ch] = await Promise.all([p.waitForFileChooser({ timeout: 15000 }), p.click('#btn-open-camera')]);
await ch.accept(['/tmp/book.png']);
await new Promise(r => setTimeout(r, 3000));
console.log('after capture pages:', await p.evaluate(() => window.__zs._state.pages.length));
await p.evaluate(() => window.__zs.editPage(0));
await new Promise(r => setTimeout(r, 1200));
await p.screenshot({ path: '/tmp/shots3/book-editor.png' });
await p.click('#btn-editor-split');
await new Promise(r => setTimeout(r, 2500));
const info = await p.evaluate(() => window.__zs._state.pages.map(pg => ({ quad: pg.quad.map(q => q.map(v => +v.toFixed(2))) })));
console.log('after split pages:', info.length, JSON.stringify(info));
await p.screenshot({ path: '/tmp/shots3/book-split.png' });
// filters on the first half
await p.evaluate(() => window.__zs.editPage(0));
await new Promise(r => setTimeout(r, 1000));
for (const f of ['bright','magnet','text']) {
  await p.evaluate((f) => document.querySelector(`#filter-chips .chip[data-filter="${f}"]`).click(), f);
  await new Promise(r => setTimeout(r, 900));
  await p.screenshot({ path: `/tmp/shots3/filter-${f}.png` });
  console.log('filter shot', f);
}
await br.close();
console.log('done');
