// 驗收：不用影片、不開鏡頭的畫面，12 種 CSS viewport 都檢查（CI 也跑，截圖上傳成 artifact）。
// 首頁、練習設定（站位圖、其他選項）、選動作、設定、說明、課堂紀錄（有資料）、課堂與資料：按得到（≥44×44、在畫面內、沒被蓋住）、不捲動、對話框不超出。
// 有影片時 layout.spec.ts 另外檢查對位、進行中、教師與比較模式。
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, noOverflow, screen, tapProblems, test, toHome, toSetup, VIEWPORTS } from './helpers';

const OUT = process.env.E2E_SHOTS ?? 'node_modules/.e2e-shots/static';
const seeded = Object.entries(JSON.parse(readFileSync('e2e/fixtures/report.json', 'utf8')) as Record<string, string>).map(([k, v]) => {
  const d = JSON.parse(v) as { at: number };
  if ('at' in d) d.at = Date.now();
  return [k, JSON.stringify(d)] as const;
});

for (const [kind, w, h] of VIEWPORTS) {
  test(`靜態畫面 ${kind} ${w}×${h}`, async ({ page, browserName }) => {
    const shot = (n: string) => page.screenshot({ path: `${OUT}/${browserName}-${w}x${h}-${n}.png` });
    await page.setViewportSize({ width: w, height: h });
    await page.addInitScript((kv) => { for (const [k, v] of kv) sessionStorage.setItem(k, v); }, seeded);
    await page.goto('./');
    // 首頁：三個入口、常用動作、下方導覽
    await expect(page.locator('#home .start-card')).toHaveCount(3);
    await expect(page.locator('#home-actions [data-quick]').first()).toBeVisible();
    await noOverflow(page);
    expect(await tapProblems(page), '首頁').toEqual([]);
    await shot('home');
    // 練習設定：動作、站位圖、誰在練習、組數次數；「開啟相機」黏在下面
    await toSetup(page);
    await expect(page.locator('#setup-fig .setup-fig')).toBeVisible();
    await noOverflow(page);
    expect(await tapProblems(page), '練習設定').toEqual([]);
    await shot('setup');
    await page.locator('details.more-settings summary').click();
    expect(await tapProblems(page), '練習設定（其他選項展開）').toEqual([]);
    await page.click('#btn-action'); await expect(page.locator('#picker-dialog')).toBeVisible();
    await checkPage(page, '#picker-dialog'); await shot('picker');
    await page.keyboard.press('Escape'); await expect(page.locator('#picker-dialog')).toBeHidden();
    await toHome(page);
    for (const [btn, dlg, n] of [['#btn-settings', '#settings-dialog', 'settings'], ['#btn-help', '#help-dialog', 'help'], ['#btn-report', '#report-dialog', 'report'], ['#btn-class', '#class-dialog', 'class']] as const) {
      await page.click(btn);
      await expect(page.locator(dlg)).toBeVisible();
      await checkPage(page, dlg);
      await shot(n);
      await page.keyboard.press('Escape');
      await expect(page.locator(dlg)).toBeHidden();
      expect(await screen(page)).toBe('home');
    }
  });
}

/** 整頁或對話框：內容不超出寬度、不超出畫面、按鈕按得到 */
async function checkPage(page: Page, dlg: string): Promise<void> {
  await page.waitForTimeout(200);
  const o = await page.evaluate((s) => { const d = document.querySelector<HTMLElement>(s)!, r = d.getBoundingClientRect(); return { over: d.scrollWidth - d.clientWidth, side: Math.min(r.left, innerWidth - r.right), page: d.classList.contains('page'), edge: Math.min(r.left, r.top, innerWidth - r.right, innerHeight - r.bottom) }; }, dlg);
  expect(o.over, `${dlg} 內容超出寬度`).toBeLessThanOrEqual(1);
  // 整頁的畫面跟著頁面上下捲，只看左右；彈出的對話框四邊都不能超出
  expect(o.page ? o.side : o.edge, `${dlg} 超出畫面`).toBeGreaterThanOrEqual(-0.5);
  await noOverflow(page);
  expect(await tapProblems(page, dlg), dlg).toEqual([]);
}
