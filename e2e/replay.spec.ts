// 驗收（手機直放 412×690，模擬）：重看一次時，選片段的選單和建議都不蓋在影像上；建議一定有內容；
// 直拍的片段（720×1280）建議放在影像旁邊，橫拍的放在播放區上面；回即時後片段和建議都收起來。
// 模擬瀏覽器不等於實機：這裡只驗證版面不重疊、不出錯。
import type { Page } from '@playwright/test';
import { expect, hasVideo, openFile, tapProblems, test, toSetup } from './helpers';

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

// 2026-12-26：手機上重看「待改善」的一下，稱讚的話排在前面，「下一次怎麼做」被擠到看不見的地方。
// 用老師的門檻讓同一支影片變成待改善（只改設定，不改影片、不改判定程式）
const TIGHT = { squat: { trunk_lean: [null, 20], depth: [null, 70] } };
for (const [mode, name, entry] of [['student', '學生練習', '#go-file'], ['compare', '動作比較', '#go-compare']] as const) {
  test(`${name}：「最需要改善」一打開就看得完整；清單停在完整的一項，沒露出來的寫還有幾項`, async ({ page, baseURL }) => {
    test.skip(!hasVideo('cdc_half_squat.webm'), '沒有測試影片');
    test.setTimeout(150_000);
    await page.addInitScript(([m, o]) => localStorage.setItem('pe-motion.settings', JSON.stringify({ themeVersion: 2, ruleDefaultsVersion: 2, mode: m, actionId: 'squat', overrides: o })), [mode, TIGHT] as const);
    await page.goto(baseURL!);
    await toSetup(page, entry);
    await openFile(page, 'cdc_half_squat.webm');
    await page.tap('#btn-primary');
    const first = page.locator('#clip-pick optgroup[label=這位同學] option').first();
    await expect(first).toBeAttached({ timeout: 90_000 });
    if (await page.evaluate(() => document.body.dataset.state === 'running')) await page.tap('#btn-primary');
    await page.selectOption('#clip-pick', (await first.getAttribute('value'))!);
    await expect(page.locator('#an-feedback .fb-line.focus')).toBeAttached();
    for (const [width, height] of [[390, 844], [360, 740], [412, 690], [844, 390], [740, 360], [667, 375], [820, 1180], [1180, 820], [1366, 768]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(250); // 建議搬位置、量高度是在下一個畫面更新
      const r = await page.evaluate(() => {
        const el = document.getElementById('an-feedback')!, b = el.getBoundingClientRect(), from = b.top + el.clientTop, to = from + el.clientHeight;
        const play = document.getElementById('transport')!.getBoundingClientRect().bottom, value = document.getElementById('an-values')!.getBoundingClientRect().bottom;
        const items = Array.from(el.querySelectorAll('li'), (li) => ({ text: li.textContent!, focus: li.classList.contains('focus'), r: li.getBoundingClientRect() }));
        return {
          切到一半: items.filter((x) => x.r.top < to - 1 && x.r.bottom > to + 1).map((x) => x.text),
          最需要改善: items.filter((x) => x.focus && x.r.top >= from - 1 && x.r.bottom <= to + 1).length,
          沒露出來: items.filter((x) => x.r.top >= to - 1).length,
          寫著還有: Number(/還有 (\d+) 項/.exec(el.querySelector('.fb-more')?.textContent ?? '')?.[1] ?? 0),
          數值那一列看得到: value <= play,
        };
      });
      expect(r, `${width}×${height}`).toEqual({ 切到一半: [], 最需要改善: 1, 沒露出來: r.沒露出來, 寫著還有: r.沒露出來, 數值那一列看得到: true });
      expect(await tapProblems(page, '#live'), `${width}×${height}：按鈕`).toEqual([]);
    }
  });
}
