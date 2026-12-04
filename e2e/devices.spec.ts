// 驗收：用 Playwright 的裝置設定（螢幕大小、像素密度、觸控、使用者代理字串）走主要流程。
// 重要：這是「模擬」，不是實機。真的 iPhone、iPad、Android 還沒有測過（docs/FIELD-TEST.md）。
import { devices } from '@playwright/test';
import { expect, fakeCamera, hasVideo, test, text, V, waitState } from './helpers';

const CAM = 'cdc_half_squat.webm';
const LIST: [string, 'webkit' | 'chromium'][] = [['iPhone 15', 'webkit'], ['iPhone 15 landscape', 'webkit'], ['iPad Pro 11', 'webkit'], ['iPad Pro 11 landscape', 'webkit'], ['Pixel 7', 'chromium'], ['Pixel 7 landscape', 'chromium'], ['Galaxy Tab S9', 'chromium']];
for (const [name, engine] of LIST) test(`模擬 ${name}`, async ({ browser, baseURL }) => {
  test.skip(browser.browserType().name() !== engine || !devices[name] || !hasVideo(CAM), '不是這個瀏覽器引擎');
  const { defaultBrowserType: _d, ...dev } = devices[name], ctx = await browser.newContext({ ...dev, serviceWorkers: 'block' }), page = await ctx.newPage(), errs: string[] = []; page.on('pageerror', (e) => errs.push(String(e)));
  await fakeCamera(page, V(CAM), baseURL!, { deny: 1 }); await page.goto(baseURL!);
  expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0]);
  await page.tap('#btn-primary'); await waitState(page, 'error'); expect(await text(page, 'align-title')).toBe('請允許使用鏡頭');
  await page.tap('#btn-primary'); await waitState(page, 'align'); await page.waitForFunction(() => /開始/.test(document.getElementById('btn-primary')!.textContent!), null, { timeout: 60_000 });
  for (const b of ['#btn-settings', '#btn-class', '#btn-report', '#btn-help']) { await page.tap(b); const d = page.locator('dialog[open]'); await d.waitFor({ timeout: 15_000 }); expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth), b).toBeLessThanOrEqual(1); await page.keyboard.press('Escape'); }
  await page.waitForTimeout(400); await page.screenshot({ path: `docs/audit/security/device-${name.replace(/ /g, '-')}.jpg`, type: 'jpeg', quality: 70, scale: 'css' });
  await page.tap('#btn-primary'); await waitState(page, 'running'); await page.tap('#btn-camera'); if (await page.locator('#ask-dialog[open]').isVisible()) await page.locator('#ask-dialog button').first().tap(); await waitState(page, 'off');
  expect(await page.evaluate(() => (window as any).__stream.getVideoTracks()[0].readyState)).toBe('ended'); expect(errs).toEqual([]); await ctx.close();
});

test('模型下載不到（沒有網路、伺服器錯誤）：說明原因，網路好了可以再試', async ({ page, baseURL }) => {
  test.skip(!hasVideo(CAM), '沒有測試影片'); let down = true;
  await page.route('**/models/*.task', (r) => (down ? r.abort() : r.continue())); await fakeCamera(page, V(CAM), baseURL!); await page.goto(baseURL!);
  await page.click('#btn-primary'); await expect(page.locator('#align-title')).toHaveText('分析用的檔案下載不到', { timeout: 30_000 });
  down = false; await page.click('#btn-primary'); await waitState(page, 'align');
});
