// 驗收：用 Playwright 的裝置設定（螢幕大小、像素密度、觸控、使用者代理字串）走主要流程。
// 重要：這是「模擬」，不是實機。真的 iPhone、iPad、Android 還沒有測過（docs/FIELD-TEST.md）。
import { devices } from '@playwright/test';
import { expect, fakeCamera, hasVideo, linuxWebkit, noOpening, noOverflow, openCamera, openPage, pinVideos, test, text, V, waitState } from './helpers';

const CAM = 'cdc_half_squat.webm';
const LIST: [string, 'webkit' | 'chromium'][] = [['iPhone 15', 'webkit'], ['iPhone 15 landscape', 'webkit'], ['iPad Pro 11', 'webkit'], ['iPad Pro 11 landscape', 'webkit'], ['Pixel 7', 'chromium'], ['Pixel 7 landscape', 'chromium'], ['Galaxy Tab S9', 'chromium']];
for (const [name, engine] of LIST) test(`模擬 ${name}`, async ({ browser, baseURL }) => {
  test.skip(browser.browserType().name() !== engine || !devices[name] || !hasVideo(CAM), '不是這個瀏覽器引擎');
  const { defaultBrowserType: _d, ...dev } = devices[name], ctx = await browser.newContext({ ...dev, serviceWorkers: 'block' }), page = await ctx.newPage(), errs: string[] = []; await noOpening(ctx); page.on('pageerror', (e) => errs.push(String(e)));
  if (linuxWebkit(engine)) await pinVideos(ctx);
  await fakeCamera(page, V(CAM), baseURL!, { deny: 1 }); await page.goto(baseURL!);
  await noOverflow(page); // 首頁可以上下捲、不能左右捲；即時分析整個畫面固定（helpers.ts）
  for (const b of ['#btn-settings', '#btn-class', '#btn-report', '#btn-help'] as const) { await openPage(page, b); const d = page.locator('dialog[open]'); await d.waitFor({ timeout: 15_000 }); expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth), b).toBeLessThanOrEqual(1); await page.keyboard.press('Escape'); }
  await openCamera(page); await waitState(page, 'error'); expect(await text(page, 'align-title')).toBe('請允許使用鏡頭');
  await page.tap('#btn-primary'); await waitState(page, 'align'); await page.waitForFunction(() => /^開始/.test(document.getElementById('btn-primary')!.textContent!.trim()), null, { timeout: 60_000 });
  await noOverflow(page);
  await page.waitForTimeout(400); await page.screenshot({ path: `docs/audit/security/device-${name.replace(/ /g, '-')}.jpg`, type: 'jpeg', quality: 70, scale: 'css' });
  // 假鏡頭的影片循環播放，人在框裡站好的時間很短：按鈕變成「開始」時按下去，那一瞬間剛好又離開就再按一次（真人也是這樣）
  await expect(async () => {
    if (await page.evaluate(() => document.body.dataset.state) === 'align') { await page.waitForFunction(() => { const b = document.getElementById('btn-primary') as HTMLButtonElement; return !b.disabled && /^開始/.test(b.textContent!.trim()); }, null, { timeout: 30_000 }); await page.tap('#btn-primary', { timeout: 6000 }); }
    await waitState(page, 'running', 1500);
  }).toPass({ timeout: 90_000 });
  await page.tap('#btn-camera'); // 停止相機：每種尺寸都在下方，一下就關
  if (await page.locator('#ask-dialog[open]').isVisible()) await page.locator('#ask-dialog button').first().tap();
  await waitState(page, 'off');
  expect(await page.evaluate(() => (window as any).__stream.getVideoTracks()[0].readyState)).toBe('ended'); expect(errs).toEqual([]); await ctx.close();
});

test('模型下載不到（沒有網路、伺服器錯誤）：說明原因，網路好了可以再試', async ({ page, baseURL }) => {
  // 模型網址帶 ?sha256=（第四階段），萬用字元 **/models/*.task 對不到，要用正規表示式連查詢字串一起擋
  test.skip(!hasVideo(CAM), '沒有測試影片'); let down = true;
  await page.route(/\/models\/[^/?]+\.task(\?|$)/, (r) => (down ? r.abort() : r.continue())); await fakeCamera(page, V(CAM), baseURL!); await page.goto(baseURL!);
  await openCamera(page); await expect(page.locator('#align-title')).toHaveText('分析用的檔案下載不到', { timeout: 30_000 });
  down = false; await page.click('#btn-primary'); await waitState(page, 'align');
});
