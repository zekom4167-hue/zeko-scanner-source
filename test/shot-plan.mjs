import fs from 'fs';
import puppeteer from 'puppeteer-core';

const BASE = process.argv[2] || 'http://127.0.0.1:8765/';
const PASS = fs.readFileSync('/tmp/owner-pass.txt', 'utf8').trim();
const OUT = '/tmp/shots2';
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

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
await sleep(1200);
await page.screenshot({ path: `${OUT}/home.png` });

await page.evaluate(() => window.__zs.go('plan'));
await sleep(600);
await page.screenshot({ path: `${OUT}/plan-monthly.png` });
await page.evaluate(() => document.querySelector('.cycle-btn[data-cycle="yearly"]').click());
await sleep(400);
await page.screenshot({ path: `${OUT}/plan-yearly.png` });

await page.evaluate(() => window.__zs.go('about'));
await sleep(400);
await page.evaluate(() => document.querySelector('#btn-owner-open').click());
await sleep(600);
await page.screenshot({ path: `${OUT}/owner-lock.png` });

// wrong pass first
await page.type('#owner-pass', 'WRONG-CODE-1234');
await page.click('#btn-owner-enter');
await sleep(900);
const err = await page.evaluate(() => (document.querySelector('#owner-err') || {}).textContent || '');
console.log('wrong-pass message:', JSON.stringify(err));
await page.screenshot({ path: `${OUT}/owner-wrong.png` });

// right pass
await page.evaluate(() => (document.querySelector('#owner-pass').value = ''));
await page.type('#owner-pass', PASS);
await page.click('#btn-owner-enter');
await sleep(1200);
const stats = await page.evaluate(() => (document.querySelector('#owner-body') || {}).innerText || '');
console.log('owner body after unlock:', stats.replace(/\n/g, ' | ').slice(0, 300));
await page.screenshot({ path: `${OUT}/owner-open.png` });

await browser.close();
console.log('done');
