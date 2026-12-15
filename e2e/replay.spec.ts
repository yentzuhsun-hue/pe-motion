// 驗收（手機直放 412×690，模擬）：重看一次時，選片段的選單和建議都不蓋在影像上；建議一定有內容；
// 直拍的片段（720×1280）建議放在影像旁邊，橫拍的放在播放區上面；回即時後片段和建議都收起來。
// 模擬瀏覽器不等於實機：這裡只驗證版面不重疊、不出錯。
import type { Page } from '@playwright/test';
import { expect, hasVideo, openFile, test, toSetup } from './helpers';

test.use({ viewport: { width: 412, height: 690 }, hasTouch: true });

type Box = { x: number; y: number; width: number; height: number };
const box = async (page: Page, sel: string): Promise<Box> => (await page.locator(sel).boundingBox())!;
/** 兩個框有沒有重疊（容許 1 像素的邊） */
const overlap = (a: Box, b: Box) => a.x + 1 < b.x + b.width && b.x + 1 < a.x + a.width && a.y + 1 < b.y + b.height && b.y + 1 < a.y + a.height;

for (const [file, side] of [['squat_demo_side.webm', false], ['ho_wm_back_squat.webm', true]] as const) {
  test(`${file}：選單、建議不蓋住影像；建議${side ? '在影像旁邊' : '在播放區上面'}`, async ({ page, baseURL }) => {
    test.skip(!hasVideo(file), '沒有測試影片');
    await page.goto(baseURL!);
    await toSetup(page, '#go-file');
    await openFile(page, file);
    await page.tap('#btn-primary');
    await page.waitForFunction(() => document.querySelectorAll('#clip-pick optgroup[label=這位同學] option').length >= 1, null, { timeout: 90_000 });
    const id = await page.locator('#clip-pick optgroup[label=這位同學] option').first().getAttribute('value');
    await page.selectOption('#clip-pick', id!);
    await page.tap('#an-play'); // 打開片段會自動播放：先停住
    await expect(page.locator('#an-feedback li').first()).toBeVisible();
    await expect(page.locator('#an-close')).toBeVisible();
    // 建議搬到旁邊是在下一個畫面更新：先等它搬好再量
    await expect.poll(() => page.evaluate(() => document.querySelector('.stage')!.classList.contains('fb-side'))).toBe(side);
    const layer = await box(page, '#clip-layer');
    expect(overlap(await box(page, '#clip-tools'), layer), '選單蓋到影像').toBe(false);
    expect(overlap(await box(page, '#an-feedback'), layer), '建議蓋到影像').toBe(false);
    // 學生看得到的字
    const words = await page.locator('#an-feedback').innerText();
    for (const w of ['推估', '偵測失敗', '辨識失敗', '信心', '可信度', '看不清楚']) expect(words).not.toContain(w);
    await page.tap('#an-close');
    await expect(page.locator('#clip-layer')).toBeHidden();
    await expect(page.locator('#an-feedback')).toBeHidden();
    await expect.poll(() => page.evaluate(() => document.querySelector('.stage')!.classList.contains('fb-side'))).toBe(false);
  });
}
