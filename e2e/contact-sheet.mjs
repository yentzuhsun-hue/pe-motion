// 開發用：產生逐格圖（每格左上角標秒數），給人核對 validation/dataset.json 的逐下時間標註。圖不進版本庫。
// 需要 npm run dev（5174）。用法：node e2e/contact-sheet.mjs <輸出.jpg> <影片檔名> <從> <到> <間隔秒> <每列幾格> <每格寬> [裁切 x0,y0,x1,y1]
import { chromium } from '@playwright/test';
const [out, src, from, to, step, cols, w, crop] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto('http://localhost:5174/dev/bench.html');
const r = await p.evaluate(async ([src, from, to, step, cols, w, crop]) => {
  const m = await import('/dev/videoBench.js');
  const c = await m.contactSheet(src, { from, to, step, cols, w, crop });
  const cv = document.getElementById('__sheet');
  return { ...c, url: cv.toDataURL('image/jpeg', 0.8) };
}, [`/dev/videos/${src}`, +from, +to, +step, +cols, +w, (crop ?? '0,0,1,1').split(',').map(Number)]);
const fs = await import('node:fs');
fs.writeFileSync(out, Buffer.from(r.url.split(',')[1], 'base64'));
console.log(out, r.width, r.height, r.frames, r.duration);
await b.close();
