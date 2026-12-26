// 投籃出手後的手腕（src/hands/）：手部模型只在需要時下載、在背景執行緒跑、不對外連線；下載不到時其他項目照常。
// 影片是研究用的真人投籃。這裡驗的是「整條路走得通」，不是手腕量得準不準（準度見 docs/HANDS.md）。
import type { Page } from '@playwright/test';
import { expect, hasVideo, openFile, pickAction, test, text, waitState } from './helpers';

// s009：出手前手有先放低，每秒只分析 5 張也數得到（s001、s005、s006 剪得太短，手一開始就舉著，慢的電腦會數不到）
const SHOT = 'bbshot_s009.webm', HAND = /\/models\/hand_landmarker\.task/;
const names = (page: Page) => Promise.all(page.workers().map((w) => w.evaluate(() => (self as unknown as { name: string }).name)));

/** 選投籃 → 選右手 → 放影片 → 投到影片播完 → 結束這組 */
async function shoot(page: Page, base: string): Promise<void> {
  await page.goto(base);
  await pickAction(page, 'basketball_shot');
  await openFile(page, SHOT);
  await page.locator('#align-hand [data-hand=right]').click();
}
async function finish(page: Page): Promise<void> {
  await page.click('#btn-primary');
  await waitState(page, 'running');
  // 數到 1 下，或影片播完了（播完還是 0 下時沒有「結束這組」，要直接說沒數到，不要等到逾時）
  await page.waitForFunction(() => document.getElementById('reps')!.textContent !== '0' || document.body.dataset.state !== 'running', null, { timeout: 90_000 });
  expect(await text(page, 'reps'), '這支影片有 1 次出手').toBe('1');
  if (await page.evaluate(() => document.body.dataset.state) === 'running') await page.click('#btn-primary');
  await page.click('#btn-end');
  await expect(page.locator('#result')).toBeVisible();
}

test('投籃：手部模型在背景執行緒跑、不對外連線；一組做完說手腕看清楚幾下', async ({ page, baseURL, logs }) => {
  test.skip(!hasVideo(SHOT), '沒有測試影片');
  const outside: string[] = [], got: string[] = [];
  page.context().on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.origin !== new URL(baseURL!).origin) outside.push(r.url()); if (HAND.test(r.url())) got.push(r.url()); });
  await shoot(page, baseURL!);
  await expect.poll(() => names(page), { timeout: 60_000 }).toContain('handWorker');
  expect(page.workers().every((w) => w.url().startsWith('blob:')), '背景執行緒都要受網頁的 CSP 管').toBe(true);
  await expect.poll(() => got.length, { timeout: 60_000 }).toBeGreaterThan(0);
  await finish(page);
  expect(await text(page, 'reps')).toBe('1');
  await expect(page.locator('#res-wrist')).toBeVisible();
  // 太慢的電腦會自動降到最省的模式，這時不看手腕，要照實說；沒有降級就一定要說看清楚幾下
  const said = await text(page, 'res-wrist'), slow = logs.some((l) => /效能降級至第,? ?[23]/.test(l));
  expect(said).toMatch(slow ? /^手腕(：這台裝置這次沒有看手腕，其他項目照常。|：這組沒看清楚|（不算進評等）：1 下裡看清楚 1 下)/ : /^手腕(：這組沒看清楚|（不算進評等）：1 下裡看清楚 1 下)/);
  expect(outside, '有請求離開自己的網站').toEqual([]);
});

test('手部模型下載不到：投籃照樣算，結果頁說這次沒有看手腕', async ({ page, baseURL }) => {
  test.skip(!hasVideo(SHOT), '沒有測試影片');
  await page.context().route(HAND, (r) => r.abort());
  await shoot(page, baseURL!);
  await expect.poll(() => names(page), { timeout: 60_000 }).not.toContain('handWorker');
  await finish(page);
  expect(await text(page, 'reps')).toBe('1');
  expect(await text(page, 'res-wrist')).toBe('手腕：這台裝置這次沒有看手腕，其他項目照常。');
});

test('不是投籃：不下載手部模型，結果頁沒有手腕那一句', async ({ page, baseURL }) => {
  const SQUAT = 'ho_wm_back_squat.webm'; test.skip(!hasVideo(SQUAT), '沒有測試影片');
  const got: string[] = [];
  page.context().on('request', (r) => { if (HAND.test(r.url())) got.push(r.url()); });
  await page.goto(baseURL!);
  await openFile(page, SQUAT);
  await page.click('#btn-primary');
  await page.waitForFunction(() => Number(document.getElementById('reps')!.textContent) >= 1, null, { timeout: 90_000 });
  await page.click('#btn-primary'); await page.click('#btn-end');
  await expect(page.locator('#result')).toBeVisible();
  await expect(page.locator('#res-wrist')).toBeHidden();
  expect(await names(page)).not.toContain('handWorker');
  expect(got).toEqual([]);
});

test('計數旁邊的「手腕 再往下壓」和結果頁那句話：各種大小都沒有被切掉、沒有疊到別的字', async ({ page, baseURL }) => {
  test.skip(!hasVideo(SHOT), '沒有測試影片');
  await shoot(page, baseURL!);
  await page.click('#btn-primary');
  await waitState(page, 'running');
  await page.click('#btn-primary');
  await waitState(page, 'paused');
  const bad: string[] = [];
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [768, 1024], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    // 直接把最長的字放進去量（同一個時間點放、同一個時間點量，畫面來不及改回去）
    bad.push(...await page.evaluate(([w, h]) => {
      const el = document.getElementById('rep-num')!, out: string[] = [], r = (e: Element) => e.getBoundingClientRect();
      el.className = 'rep-num no'; el.replaceChildren();
      ['上一下', '手腕', '再往下壓'].forEach((t, i) => { const s = document.createElement('span'); s.className = ['rn-head', 'rn-k', 'rn-v'][i]; s.textContent = t; el.append(s, ' '); });
      const g = document.getElementById('rep-grade')!; g.className = 'rep-grade g-B'; g.querySelector('.rg-letter')!.textContent = 'B'; g.querySelector('.rg-text b')!.textContent = '大致做到';
      // 量看得到的字，不量外框：平板以上，數字收在評等方塊裡，外框本來就和方塊疊在一起
      const seen = [...el.children].map(r).filter((b) => b.width), a = { left: Math.min(...seen.map((b) => b.left)), right: Math.max(...seen.map((b) => b.right)), top: Math.min(...seen.map((b) => b.top)), bottom: Math.max(...seen.map((b) => b.bottom)) };
      const hit = (b: DOMRect) => b.width && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      const inside = (b: DOMRect) => a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
      if (a.left < 0 || a.right > w + 1 || a.bottom > h + 1 || a.top < 0) out.push(`${w}×${h} 跑出畫面`);
      for (const x of el.children) if (r(x).right > r(el).right + 1 || r(x).bottom > r(el).bottom + 1) out.push(`${w}×${h}「${x.textContent}」被切掉`);
      if (a.right > r(document.querySelector('.count')!).right + 1) out.push(`${w}×${h} 跑出計數卡`);
      for (const q of ['#reps', '#reps-target', '#rep-grade .rg-letter', '#rep-grade .rg-text b', '#count-chips']) if (hit(r(document.querySelector(q)!))) out.push(`${w}×${h} 疊到 ${q}`);
      if (hit(r(g)) && !inside(r(g))) out.push(`${w}×${h} 壓在評等方塊的邊上`);
      return out;
    }, [width, height] as const));
  }
  expect(bad).toEqual([]);
});
