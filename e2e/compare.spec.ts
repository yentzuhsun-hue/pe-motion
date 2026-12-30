// 驗收（第四階段 P1-8）：比較工具——依動作階段對齊、只動一邊（逐格與播放）、畫面上量角量線（2D）、關節軌跡、疊上參考骨架、
// 同一階段的數值；規則設定不同的兩段：畫面可以並排，數值不並列。用公開影片當鏡頭，示範與學生是同一支影片的不同下。
import type { Page } from '@playwright/test';
import { expect, hasVideo, openFile, tapProblems, test, text, toSetup, waitState } from './helpers';

const SQUAT = 'kb_goblet_squat.webm';
test.skip(() => !hasVideo(SQUAT), '沒有測試影片');
test.use({ viewport: { width: 1366, height: 900 } });

/** 錄一段老師示範、再做一下學生的動作；between = 兩段之間要做的事（例：改設定） */
async function demoThenStudent(page: Page, baseURL: string, between?: () => Promise<void>) {
  await page.goto(baseURL);
  await toSetup(page, '#go-compare'); // 練習設定最上面選「動作比較」
  await openFile(page, SQUAT);
  await page.click('#btn-demo-clip');
  await page.click('#btn-primary');
  await page.waitForFunction(() => document.querySelectorAll('#ref-pick optgroup[label=老師示範] option').length === 1, null, { timeout: 90_000 });
  await waitState(page, 'align');
  await between?.();
  await page.click('#btn-primary');
  await page.waitForFunction(() => document.querySelectorAll('#clip-pick optgroup[label=這位同學] option').length >= 1, null, { timeout: 90_000 });
  await page.click('#btn-primary'); // 暫停
  const id = await page.locator('#clip-pick optgroup[label=這位同學] option').first().getAttribute('value');
  await page.selectOption('#clip-pick', id!);
  await page.click('#an-play'); // 打開片段會自動播放：先停住
  const demo = await page.locator('#ref-pick optgroup[label=老師示範] option').first().getAttribute('value');
  if ((await page.inputValue('#ref-pick')) !== demo) await page.selectOption('#ref-pick', demo!);
  await expect(page.locator('#ref-phase')).toBeHidden(); // 只有標準示範才寫姿勢的名稱
}
const idx = (page: Page, sel: string) => page.evaluate((s) => Number(/第 (\d+) 格/.exec(document.querySelector(s)!.getAttribute('aria-label')!)![1]), sel);
/** 畫布內容的簡單雜湊：看畫面有沒有變 */
const sum = (page: Page, sel: string) => page.evaluate((s) => { const c = document.querySelector<HTMLCanvasElement>(s)!; const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) >>> 0; return h; }, sel);
/** 在畫布像素 (x, y) 的位置點一下（畫布是 contain 縮放） */
async function tapCanvas(page: Page, sel: string, fx: number, fy: number) {
  const p = await page.evaluate(([s, x, y]) => {
    const c = document.querySelector<HTMLCanvasElement>(s as string)!, r = c.getBoundingClientRect(), k = Math.min(r.width / c.width, r.height / c.height);
    return { x: r.left + (r.width - c.width * k) / 2 + (x as number) * c.width * k, y: r.top + (r.height - c.height * k) / 2 + (y as number) * c.height * k, w: c.width, h: c.height };
  }, [sel, fx, fy] as const);
  await page.mouse.click(p.x, p.y);
  return p;
}

test('同一次拍攝：依階段對齊、只動一邊、量角量線、軌跡、疊骨架、同一階段的數值', async ({ page, baseURL }) => {
  await demoThenStudent(page, baseURL!);
  await expect(page.locator('#an-warn')).toBeHidden();
  await page.click('#an-more');
  await expect(page.locator('#an-more')).toHaveAttribute('aria-expanded', 'true');
  // 同一階段的數值：兩欄都有，最低點的膝角兩邊都有數字
  const table = page.locator('.an-phase-t');
  await expect(table.locator('caption')).toContainText('每格：參考 ｜ 這一次');
  await expect(table.locator('thead th').first()).toHaveText('階段');
  await expect(table.locator('thead th').nth(1)).toHaveText('膝角');
  const low = table.locator('tbody tr', { has: page.locator('th', { hasText: '最低點' }) });
  // 蹲到底時換算的膝角最低只給到 45 度，寫「≤ 45°」（這支影片就是）
  await expect(low.locator('td').first()).toHaveText(/^(≤ 45|\d+)° ｜ (≤ 45|\d+)°$/);

  // 依階段對齊
  await expect(page.locator('#an-align option', { hasText: '階段：最低點' })).toHaveCount(1);
  await page.selectOption('#an-align', 'mark:最低點');
  expect(await text(page, 'an-time')).toBe('+0.00 秒');

  // 只動這一次：右邊走一格、左邊不動；回到對齊點
  await page.waitForTimeout(300);
  const ra = await idx(page, '#ref-canvas'), rb = await idx(page, '#clip-canvas');
  await page.selectOption('#an-target', 'b');
  await page.click('#an-next'); await page.click('#an-next'); await page.waitForTimeout(300);
  expect(await idx(page, '#clip-canvas')).toBe(rb + 2);
  expect(await idx(page, '#ref-canvas')).toBe(ra);
  expect(await text(page, 'an-time')).toMatch(/手動移過：這一次 \+0\.\d\d 秒/);
  await expect(page.locator('#an-play')).toHaveText(/播放這一次/);
  await page.click('#an-unnudge'); await page.waitForTimeout(300);
  expect(await idx(page, '#clip-canvas')).toBe(rb);
  await expect(page.locator('#an-unnudge')).toBeHidden();
  await page.selectOption('#an-target', 'both');

  // 量角：畫面左上角沒有關節（不吸附），直角
  await page.click('#an-tools [data-tool=angle]');
  await tapCanvas(page, '#clip-canvas', 0.06, 0.08); await tapCanvas(page, '#clip-canvas', 0.06, 0.4); await tapCanvas(page, '#clip-canvas', 0.2, 0.4);
  await expect(page.locator('#an-notes')).toHaveText(/這一次：角 (89|90|91)°/);
  // 量線：和水平的夾角 = atan(dy/dx)（畫布像素）
  await page.click('#an-tools [data-tool=line]');
  const p = await tapCanvas(page, '#ref-canvas', 0.05, 0.9); await tapCanvas(page, '#ref-canvas', 0.2, 0.75);
  const want = Math.round(Math.atan((0.15 * p.h) / (0.15 * p.w)) * 180 / Math.PI);
  const got = Number(/參考：線與水平 (\d+)°/.exec(await text(page, 'an-notes'))![1]);
  expect(Math.abs(got - want)).toBeLessThanOrEqual(1);
  expect(await page.getAttribute('#clip-canvas', 'aria-label')).toMatch(/標註：角 \d+°/);
  await page.click('#an-tools [data-tool=line]'); // 關掉工具
  await expect(page.locator('body')).not.toHaveClass(/annotating/);

  // 軌跡、疊上參考骨架：畫面有變
  const s0 = await sum(page, '#clip-canvas');
  await page.selectOption('#an-track', 'wrist'); await page.waitForTimeout(300);
  const s1 = await sum(page, '#clip-canvas');
  expect(s1).not.toBe(s0);
  await page.click('#an-ghost'); await page.waitForTimeout(300);
  await expect(page.locator('#an-ghost')).toHaveAttribute('aria-pressed', 'true');
  expect(await sum(page, '#clip-canvas')).not.toBe(s1);
  await page.screenshot({ path: 'docs/audit/compare-tools-1366.jpg', type: 'jpeg', quality: 72 });

  await page.click('#an-clear');
  await expect(page.locator('#an-notes')).toBeHidden();
});

test('規則設定不同的兩段：畫面並排，數值不並列（曲線只畫這一次、同階段表沒有參考欄）', async ({ page, baseURL }) => {
  await demoThenStudent(page, baseURL!, async () => {
    // 錄好示範後改寬鬆度：之後的片段規則指紋不同。即時分析中從「工具 → 規則與門檻」打開，設定蓋在上面、不關相機
    await page.click('#an-more');
    await page.click('#an-rules');
    await expect(page.locator('#settings-dialog')).toBeVisible();
    expect(await page.evaluate(() => document.body.dataset.screen)).toBe('live');
    await page.click('#settings-dialog [role=tab][data-tab=checks]');
    await page.locator('#settings-dialog [data-panel=checks] .seg label', { hasText: '初學' }).first().click();
    await page.click('#s-save');
    await expect(page.locator('#settings-dialog')).not.toBeVisible();
    expect(await page.evaluate(() => document.body.dataset.screen), '關掉設定回到即時分析').toBe('live');
  });
  await expect(page.locator('#an-warn')).toBeVisible();
  await expect(page.locator('#an-warn')).toContainText('規則或門檻設定不同');
  await page.waitForTimeout(300);
  expect(await text(page, 'an-values')).not.toContain('參考');
  if ((await page.getAttribute('#an-more', 'aria-expanded')) !== 'true') await page.click('#an-more'); // 工具可能還開著（改設定時打開的）
  await expect(page.locator('.an-phase-t caption')).toContainText('只列這一次');
  await expect(page.locator('.an-phase-t caption')).toContainText('不並列');
  await expect(page.locator('.an-phase-t tbody tr', { has: page.locator('th', { hasText: '最低點' }) }).locator('td').first()).toHaveText(/^(≤ 45|\d+)°$/);
  await page.screenshot({ path: 'docs/audit/compare-blocked-1366.jpg', type: 'jpeg', quality: 72 });
});

test.describe('手機直向 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('比較工具打得開：不超出寬度、按鈕夠大沒被蓋住（捲出面板的不算）', async ({ page, baseURL }) => {
    await demoThenStudent(page, baseURL!);
    await page.click('#an-more');
    await page.locator('#an-tools').scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '水平捲動').toBeLessThanOrEqual(0);
    expect(await tapProblems(page, '#transport')).toEqual([]);
    await expect(page.locator('.an-phase-t')).toBeVisible();
    await page.screenshot({ path: 'docs/audit/compare-tools-390.jpg', type: 'jpeg', quality: 72, fullPage: true });
  });
});

test.describe('比較的版面（v0.5）', () => {
  /** 參考畫面和學生畫面的位置 */
  const boxes = (page: Page) => page.evaluate(() => {
    const r = (s: string) => { const b = document.querySelector(s)!.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, h: b.height, w: b.width }; };
    return { ref: r('#ref'), me: r('.stage'), vh: innerHeight };
  });
  for (const [w, h, side] of [[1366, 900, true], [1024, 768, true], [844, 390, true], [390, 844, false], [820, 1180, false]] as const) test(`${w}×${h}：${side ? '左右並排' : '上下兩個'}；可以只看一邊，再按一次兩邊一起`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(baseURL!);
    await toSetup(page, '#go-compare');
    await openFile(page, SQUAT);
    const b = await boxes(page);
    if (side) { expect(b.ref.r).toBeLessThanOrEqual(b.me.l + 1); expect(Math.abs(b.ref.t - b.me.t)).toBeLessThan(2); }
    else { expect(b.ref.b).toBeLessThanOrEqual(b.me.t + 1); expect(Math.abs(b.ref.l - b.me.l)).toBeLessThan(2); }
    // 標籤寫明哪一邊是參考、哪一邊是學生
    await expect(page.locator('#ref .pane-tag')).toHaveText('參考');
    await expect(page.locator('#clip-tools .pane-tag')).toHaveText('學生');
    await page.click('#ref .pane-solo');
    await expect(page.locator('.stage')).toBeHidden();
    const solo = await boxes(page);
    expect(solo.ref.h * solo.ref.w, '只看參考：畫面變大').toBeGreaterThan(b.ref.h * b.ref.w * 1.3);
    await expect(page.locator('#ref .pane-solo')).toHaveAttribute('aria-pressed', 'true');
    await page.click('#ref .pane-solo');
    await expect(page.locator('.stage')).toBeVisible();
    await page.click('#clip-tools .pane-solo');
    await expect(page.locator('#ref')).toBeHidden();
    await page.click('#clip-tools .pane-solo');
    await expect(page.locator('#ref')).toBeVisible();
    expect(await tapProblems(page, '#live')).toEqual([]);
  });
});

test('提示卡換行時，不會只剩一兩個字自己一行（電腦各種大小）', async ({ page, baseURL }) => {
  await page.goto(baseURL!); await toSetup(page, '#go-compare'); await openFile(page, SQUAT);
  await expect(page.locator('#align-status')).toHaveText('按「開始」，從頭開始數');
  for (const [w, h] of [[1280, 720], [1366, 768], [1440, 900], [1600, 900], [1920, 1080], [2560, 1440]]) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(250);
    const lines = await page.evaluate(() => ['align-title', 'align-status'].flatMap((id) => {
      const t = document.getElementById(id)!.firstChild as Text | null; if (!t || !document.getElementById(id)!.checkVisibility()) return [];
      const out: string[] = []; let y = -1e9;
      for (let i = 0; i < t.length; i++) { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); const b = r.getBoundingClientRect(); if (b.top > y + 4) { out.push(''); y = b.top; } out[out.length - 1] += t.data[i]; }
      return [out];
    }));
    expect(lines.filter((l) => l.length > 1 && l.at(-1)!.length < 3), `${w}×${h} ${JSON.stringify(lines)}`).toEqual([]);
  }
});
