import puppeteer from 'puppeteer-core';

const br = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const p = await br.newPage();
await p.setViewport({ width: 414, height: 896, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p.on('pageerror', (e) => console.log('PAGE ERROR:', e.message));

// native bridge present, but with NO camera plugins: only the file-input path can work
await p.evaluateOnNewDocument(() => {
  window.Capacitor = { isNativePlatform: () => true, Plugins: {} };
});

await p.goto('http://127.0.0.1:8765/', { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1200));
await p.evaluate(() => window.__zs.go('scan'));
await new Promise((r) => setTimeout(r, 600));

const [chooser] = await Promise.all([p.waitForFileChooser({ timeout: 15000 }), p.click('#btn-open-camera')]);
await chooser.accept(['/downloads/zeko-scanner/test/photo-page.jpg']);
await new Promise((r) => setTimeout(r, 3000));

const out = await p.evaluate(() => ({
  path: (document.querySelector('#cam-path') || {}).textContent,
  last: window.__zs._state.lastCapture,
  pages: (window.__zs._state.pages || []).length,
}));
console.log('input-capture result:', JSON.stringify(out));
await p.screenshot({ path: '/tmp/shots3/input-capture.png' });

// diagnostics button
p.on('dialog', async (d) => {
  console.log('DIAG ALERT:', d.message().replace(/\n/g, ' | '));
  await d.dismiss();
});
await p.evaluate(() => document.querySelector('#btn-cam-diag').click());
await new Promise((r) => setTimeout(r, 800));

await br.close();
console.log('done');
