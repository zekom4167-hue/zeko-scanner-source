import fs from 'fs';
import puppeteer from 'puppeteer-core';

const BASE = process.argv[2] || 'https://zekom4167-hue.github.io/zeko-scanner/';
const OUT = '/tmp/shots';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
await page.setViewport({ width: 414, height: 896, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
page.on('pageerror', (e) => console.log('PAGE ERROR:', e.message));
page.on('requestfailed', (r) => console.log('REQ FAIL:', r.url().slice(0, 120)));

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
await sleep(1500);
const shot = async (n) => {
  await page.screenshot({ path: `${OUT}/${n}.png` });
  console.log('shot', n);
};

await shot('01-home');

await page.evaluate(() => window.__zs.go('scan'));
await sleep(1200);
await shot('02-scan');

// bring in a page photo so the review screen shows real content
const input = await page.$('#photo-input');
if (input) {
  await input.uploadFile('/downloads/zeko-scanner/test/photo-page.jpg');
  await sleep(2500);
  await shot('03-scan-review');
  await page.evaluate(() => window.__zs.editPage(0));
  await sleep(1500);
  await shot('04-editor');
  await page.click('#btn-editor-apply');
  await sleep(1500);
}

await page.evaluate(() => window.__zs.go('create'));
await sleep(400);
await page.type('#doc-title', 'عرض سعر — إكسل للمقاولات');
await page.type(
  '#doc-body',
  'نقدم لسيادتكم عرض سعر لأعمال الدهانات والتشطيبات.\n\n## بنود الأعمال\n\n- دهانات داخلية بلاستيك عالي الجودة.\n- أعمال جبس بورد للأسقف.\n\nالإجمالي: 1,250 جنيه، والمدة 15 يوم.'
);
await sleep(300);
await shot('05-create');

await page.evaluate(() => window.__zs.go('upload'));
await sleep(400);
await shot('06-upload');

await page.evaluate(() => window.__zs.go('sign'));
await sleep(600);
await shot('07-signatures');

await page.evaluate(() => window.__zs.go('plan'));
await sleep(400);
await shot('08-plan');

await page.evaluate(() => window.__zs.go('about'));
await sleep(400);
await shot('09-about');

await page.evaluate(() => window.__zs.go('docs'));
await sleep(600);
await shot('10-docs');

await browser.close();
console.log('done');
