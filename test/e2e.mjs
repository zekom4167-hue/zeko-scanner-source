import fs from 'fs';
import path from 'path';
import puppeteer from 'puppeteer-core';

const OUT = '/tmp/e2e';
fs.mkdirSync(OUT, { recursive: true });
const shot = async (page, name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
});
const page = await browser.newPage();
await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 2 });
page.on('console', (m) => {
  const t = m.text();
  if (!t.includes('Download the React')) console.log('PAGE:', t.slice(0, 300));
});
page.on('pageerror', (e) => console.log('PAGE ERROR:', e.message));

const client = await page.createCDPSession();
await client.send('Browser.setDownloadBehavior', {
  behavior: 'allow',
  downloadPath: OUT,
  eventsEnabled: true,
});

await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'networkidle2' });
await sleep(800);
await shot(page, '01-home');

// ---- create PDF
await page.evaluate(() => window.__zs.go('create'));
await sleep(300);
await page.type('#doc-title', 'عرض سعر — إكسل للمقاولات');
await page.type(
  '#doc-body',
  'نقدم لسيادتكم عرض سعر لأعمال الدهانات والتشطيبات.\n\n## بنود الأعمال\n\n- دهانات داخلية بلاستيك عالي الجودة.\n- أعمال جبس بورد للأسقف.\n- تنظيف الموقع بعد الانتهاء.\n\nالإجمالي: 1,250 جنيه مصري، والمدة 15 يوم.\n\n> العرض ساري لمدة أسبوعين من تاريخه.'
);
await shot(page, '02-create');
await page.click('#btn-create-pdf');
await sleep(3500);
console.log('downloads:', fs.readdirSync(OUT).filter((f) => !f.endsWith('.png')));

// ---- create DOCX
await page.click('#btn-create-word');
await sleep(2500);
console.log('downloads2:', fs.readdirSync(OUT).filter((f) => !f.endsWith('.png')));

// ---- scan flow with a photo
await page.evaluate(() => window.__zs.go('scan'));
await sleep(1200);
await shot(page, '03-scan-camera');
const input = await page.$('#camera-pick');
console.log('has camera pick', !!input);

await browser.close();
console.log('done');
