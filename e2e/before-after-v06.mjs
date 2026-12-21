// v0.6 修正前後截圖（模擬手機 390×844，不是實機）：前 = 正式網站（v0.5.3），後 = 本機建置（dist，先 npm run build 並開 4373）。
// 用假鏡頭放公開真人影片、只開網頁和按選單，不輸入任何資料。用法：node e2e/before-after-v06.mjs before|after
import { chromium } from '@playwright/test';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { fakeCamera } from './viewports.mjs';

const which = process.argv[2];
if (!['before', 'after'].includes(which)) throw new Error('用法：node e2e/before-after-v06.mjs before|after');
const base = which === 'before' ? 'https://yentzuhsun-hue.github.io/pe-motion/' : 'http://127.0.0.1:4373/';
const dir = 'docs/ui-v0.6'; mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });

/** 開一頁：手機尺寸、觸控、不用 Service Worker（避免拿到快取的舊版） */
async function phone(video) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  if (video) await fakeCamera(page, path.resolve('dev/videos', video), base);
  await page.goto(base); await page.waitForTimeout(800);
  return { ctx, page };
}
const shot = (page, n) => page.screenshot({ path: `${dir}/${which}-${n}.jpg`, type: 'jpeg', quality: 75 });
async function pick(page, id) {
  await page.click('#go-live');
  await page.waitForFunction(() => document.body.dataset.screen === 'setup');
  await page.click('#btn-action'); await page.click(`.a-card[data-id="${id}"]`);
  await page.waitForFunction(() => document.body.dataset.screen === 'setup');
}

// 1. 對位：人佔滿畫面（轉體影片）、人太小（高腳杯深蹲影片）
// 這台 Mac 的顯示卡常被 Chrome 收走（畫面出現「系統正在恢復」）：換一個新頁面重來，最多 4 次
for (const [video, id, n] of [['pxs_twist_7746665.mp4', 'twist_shoulders', '1-align-too-close'], ['kb_goblet_squat.webm', 'squat', '2-align-too-far']]) {
  for (let i = 1; i <= 4; i++) {
    const { ctx, page } = await phone(video);
    await pick(page, id);
    await page.click('#btn-open');
    await page.waitForFunction(() => document.body.dataset.state === 'align' || /開始/.test(document.getElementById('btn-primary')?.textContent ?? ''), null, { timeout: 90_000 }).catch(() => {});
    await page.waitForTimeout(6000);
    const lost = /恢復/.test(await page.evaluate(() => document.body.innerText));
    if (!lost || i === 4) { await shot(page, n); console.log(n, lost ? '顯示卡一直沒恢復' : `第 ${i} 次`); }
    await ctx.close();
    if (!lost) break;
  }
}

// 2. 深蹲「怎麼做」：示意圖與每一項的說明
{
  const { ctx, page } = await phone(null);
  await pick(page, 'squat');
  await page.click('#btn-howto');
  await page.waitForSelector('#howto-dialog[open]');
  await page.waitForTimeout(800); // 等對話框淡入完
  await page.locator('#howto-dialog .pose-card').first().scrollIntoViewIfNeeded();
  await shot(page, '3-howto-figures');
  const wrong = page.locator('#howto-dialog .pose-card.wrong').first();
  if (await wrong.count()) { await wrong.scrollIntoViewIfNeeded(); await shot(page, '4-howto-wrong'); }
  // 放大「最低點」那張（有標度數）
  const zoom = page.locator('#howto-dialog .pose-zoom').nth(1);
  if (await zoom.count()) { await zoom.click(); await page.waitForTimeout(400); await shot(page, '5-howto-zoom'); await zoom.click(); }
  const pts = page.locator('#howto-dialog .pt-meta').first();
  if (await pts.count()) { await pts.scrollIntoViewIfNeeded(); await shot(page, '6-howto-points'); }
  await ctx.close();
}
await b.close();
console.log('done', which);
