import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
page.on('console', (m) => console.log('PAGE:', m.text().slice(0, 200)));
page.on('requestfailed', (r) => console.log('FAIL:', r.url().slice(0, 120)));
const q = process.argv[2] || 'bw'; await page.goto('http://127.0.0.1:8765/test/ocr-run.html?filter=' + q, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__result, { timeout: 180000 });
const res = await page.evaluate(() => window.__result);
console.log(q, JSON.stringify({acc:res.wordAccuracy, per10:res.per10, secs:res.seconds, ground:res.groundWords, matched:res.matched}));
await browser.close();
