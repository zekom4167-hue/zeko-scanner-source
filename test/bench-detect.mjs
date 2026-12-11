import fs from 'fs';
import puppeteer from 'puppeteer-core';

const truth = JSON.parse(fs.readFileSync('/downloads/zeko-scanner/test/quads/truth.json', 'utf8'));
const names = Object.keys(truth);
const br = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const p = await br.newPage();
await p.goto('http://127.0.0.1:8765/', { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1000));

const results = [];
for (const name of names) {
  const b64 = fs.readFileSync(`/downloads/zeko-scanner/test/quads/${name}.jpg`).toString('base64');
  const got = await p.evaluate(async (b64) => {
    const img = new Image();
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
      img.src = 'data:image/jpeg;base64,' + b64;
    });
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    c.getContext('2d').drawImage(img, 0, 0);
    return window.__zs.detectPageQuad(c, [[0.03, 0.03], [0.97, 0.03], [0.97, 0.97], [0.03, 0.97]]);
  }, b64);
  const t = truth[name];
  let worst = 0;
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const dx = (got[i][0] - t[i][0]) * 100;
    const dy = (got[i][1] - t[i][1]) * 100;
    const e = Math.sqrt(dx * dx + dy * dy);
    sum += e;
    worst = Math.max(worst, e);
  }
  results.push({ name, mean: +(sum / 4).toFixed(2), worst: +worst.toFixed(2), got });
  console.log(`${name}: mean ${(sum / 4).toFixed(2)}% of diagonal, worst ${worst.toFixed(2)}%`);
}
const overall = results.reduce((a, r) => a + r.mean, 0) / results.length;
const overallWorst = Math.max(...results.map((r) => r.worst));
console.log(`OVERALL mean ${overall.toFixed(2)}% worst ${overallWorst.toFixed(2)}%`);
fs.writeFileSync('/tmp/detect-bench.json', JSON.stringify({ results, overall, overallWorst }, null, 1));
await br.close();
