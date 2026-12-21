// 示意圖改畫法的前後截圖（模擬手機 390×844，不是實機）：前 = 測試網址（v0.6.0），後 = 本機建置（dist，先 npm run build 並開 4373）。
// 只開網頁、按「怎麼做」，不輸入任何資料。用法：node e2e/before-after-figures.mjs before|after
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const which = process.argv[2];
if (!['before', 'after'].includes(which)) throw new Error('用法：node e2e/before-after-figures.mjs before|after');
const base = which === 'before' ? 'https://pe-motion.pages.dev/' : 'http://127.0.0.1:4373/';
const dir = 'docs/ui-v0.6'; mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ channel: 'chrome' });
for (const id of ['squat', 'lunge', 'volleyball_set']) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(base); await page.waitForTimeout(800);
  await page.click('#go-live'); await page.waitForFunction(() => document.body.dataset.screen === 'setup');
  await page.click('#btn-action'); await page.click(`.a-card[data-id="${id}"]`);
  await page.waitForFunction(() => document.body.dataset.screen === 'setup');
  await page.click('#btn-howto'); await page.waitForSelector('#howto-dialog[open]'); await page.waitForTimeout(800);
  await page.locator('#howto-dialog .pose-card').first().scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  await page.screenshot({ path: `${dir}/${which}-fig-${id}.jpg`, type: 'jpeg', quality: 80 });
  // 點第 1、2 張圖放大，只拍那張卡片（放大後才看得出手腳的形狀）
  for (const n of [0, 1]) {
    const z = page.locator('#howto-dialog .pose-zoom').nth(n); await z.click(); await page.waitForTimeout(500);
    await page.locator('#howto-dialog .pose-card.zoomed svg').screenshot({ path: `${dir}/${which}-zoom-${id}-${n}.jpg`, type: 'jpeg', quality: 85 });
    await z.click(); await page.waitForTimeout(300);
  }
  await ctx.close();
}
await b.close();
