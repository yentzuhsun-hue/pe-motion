// 驗收：不用影片、不開鏡頭的畫面，12 種 CSS viewport 都檢查（CI 也跑，截圖上傳成 artifact）。
// 相機關著（上課步驟、站位圖）、動作選單、設定、說明、課後報告（有資料）、遠距大字：按得到（≥44×44、在畫面內、沒被蓋住）、不捲動、對話框不超出。
// 有影片時 layout.spec.ts 另外檢查對位、進行中、教師與比較模式。
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { expect, noOverflow, tapProblems, test, VIEWPORTS } from './helpers';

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
    await expect(page.locator('#setup .setup-steps li')).toHaveCount(5);
    await noOverflow(page);
    expect(await tapProblems(page), '相機關著').toEqual([]);
    await shot('off');
    for (const [btn, dlg, n] of [['#btn-action', '#picker-dialog', 'picker'], ['#btn-settings', '#settings-dialog', 'settings'], ['#btn-help', '#help-dialog', 'help'], ['#btn-report', '#report-dialog', 'report']] as const) {
      await page.click(btn);
      await expect(page.locator(dlg)).toBeVisible();
      await page.waitForTimeout(200);
      const o = await page.evaluate((s) => { const d = document.querySelector<HTMLElement>(s)!, r = d.getBoundingClientRect(); return { over: d.scrollWidth - d.clientWidth, edge: Math.min(r.left, r.top, innerWidth - r.right, innerHeight - r.bottom) }; }, dlg);
      expect(o.over, `${dlg} 內容超出寬度`).toBeLessThanOrEqual(1);
      expect(o.edge, `${dlg} 超出畫面`).toBeGreaterThanOrEqual(-0.5);
      expect(await tapProblems(page, dlg), dlg).toEqual([]);
      await shot(n);
      await page.keyboard.press('Escape');
      await expect(page.locator(dlg)).toBeHidden();
    }
    if (await page.locator('#btn-far').isVisible()) {
      await page.click('#btn-far');
      await noOverflow(page);
      expect(await tapProblems(page), '遠距大字').toEqual([]);
      await shot('far');
      await page.click('#btn-far');
    }
  });
}
