// 修正前後截圖：同樣的畫面、同樣的尺寸，前 = 正式網站（目前是 v0.3.1），後 = 本機建置（dist，先 npm run build 並開 4173）。
// 只開網頁、按選單，不開鏡頭、不輸入任何資料。用法：node e2e/before-after.mjs before|after
import { chromium } from '@playwright/test';

const which = process.argv[2];
const url = which === 'before' ? 'https://yentzuhsun-hue.github.io/pe-motion/' : 'http://localhost:4173/';
if (!['before', 'after'].includes(which)) throw new Error('用法：node e2e/before-after.mjs before|after');
const b = await chromium.launch({ channel: 'chrome' });
for (const [w, h] of [[1366, 768], [390, 844]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(url); await page.waitForTimeout(1500);
  const shot = (n) => page.screenshot({ path: `docs/audit/v0.4/${which}-${w}x${h}-${n}.jpg`, type: 'jpeg', quality: 72 });
  await shot('off');
  await page.click('#btn-action'); await page.waitForTimeout(500);
  await shot('picker');
  await page.keyboard.press('Escape');
  await page.click(await page.locator('#go-compare').count() ? '#go-compare' : '#mode [data-mode=compare]'); await page.waitForTimeout(500);
  await shot('compare');
  await ctx.close();
}
await b.close();
console.log(`${which}：完成`);
