// 驗收：評等 A／B／C 與「跟著人放大」。動作來自公開的真人影片檔（不是真的鏡頭，也不是學生）。
// 能證明的：畫面上有評等、一組做完有這組的評等；練習中畫面放大、放大後頁面不會多出捲軸、下面的按鈕看得到；
// 關掉設定就不放大；「一組做完再講」時練習中不顯示等第。
// 不能證明的：等第和老師打的一致、手機實機上看起來順不順（這是模擬瀏覽器）。
import type { Page } from '@playwright/test';
import { expect, hasVideo, openFile, test, text, waitState } from './helpers';

const SQUAT = 'kb_goblet_squat.webm';
test.skip(() => !hasVideo(SQUAT), '沒有測試影片');
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const untilReps = (page: Page, n: number) => page.waitForFunction((k) => Number(document.getElementById('reps')!.textContent) >= k, n, { timeout: 90_000 });
/** 畫布現在放大幾倍（transform 的 scale；沒放大是 1） */
const zoom = (page: Page) => page.evaluate(() => { const m = /scale\(([\d.]+)\)/.exec(document.getElementById('canvas')!.style.transform); return m ? Number(m[1]) : 1; });
const settings = (page: Page, o: object) => page.addInitScript((x) => localStorage.setItem('pe-motion.settings', JSON.stringify({ themeVersion: 2, ...x })), o);

test('練習中：上一下有評等字母、畫面跟著人放大；頁面不會多出捲軸，下面的按鈕都看得到；一組做完有這組的評等', async ({ page, baseURL }) => {
  await page.goto(baseURL!);
  await openFile(page, SQUAT);
  expect(await zoom(page)).toBe(1); // 對位時看整個畫面
  await page.tap('#btn-primary');
  await untilReps(page, 1);
  await expect(page.locator('#rep-grade')).toBeVisible();
  expect(await page.locator('#rep-grade .rg-letter').textContent()).toMatch(/^[ABC—]$/);
  expect(await page.locator('#rep-grade').getAttribute('aria-label')).toMatch(/上一下(評等 [ABC]|沒做完整|無法判定)/); // 深蹲的單位是「下」
  await page.waitForFunction(() => document.body.dataset.zoom === 'on', null, { timeout: 10_000 });
  await page.waitForTimeout(2500);
  expect(await zoom(page)).toBeGreaterThan(1.5);
  const g = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollHeight - innerHeight, btn: document.getElementById('btn-primary')!.getBoundingClientRect().bottom, h: innerHeight }));
  expect(g.scroll).toBeLessThanOrEqual(0);
  expect(g.btn).toBeLessThanOrEqual(g.h);

  // 暫停 → 結束這組：結果有這組的評等（或說明為什麼這組先不評等）和 A／B／C 的意思
  await page.tap('#btn-primary');
  await waitState(page, 'paused');
  await page.tap('#btn-end');
  await waitState(page, 'rest');
  await expect(page.locator('#res-grade')).toBeVisible();
  expect(await text(page, 'res-grade-title')).toMatch(/^這組(評等 [ABC]：(到位|大致做到|再練習)|先不評等)$/);
  await expect(page.locator('#res-grade-legend')).toBeVisible();
  expect(await text(page, 'res-grade-legend')).toContain('不是體育成績');
  // 學生畫面沒有百分比分數、沒有「信心」
  expect(await page.evaluate(() => document.body.innerText)).not.toMatch(/\d+\s*分(?!鐘)|信心|推估/);
});

test('設定關掉「跟著人放大」：練習中也看整個畫面', async ({ page, baseURL }) => {
  await settings(page, { autoFrame: false });
  await page.goto(baseURL!);
  await openFile(page, SQUAT);
  await page.tap('#btn-primary');
  await untilReps(page, 1);
  await page.waitForTimeout(1500);
  expect(await zoom(page)).toBe(1);
  expect(await page.evaluate(() => document.body.dataset.zoom ?? '')).toBe('');
});

test('「形式類提示：一組做完再講」：練習中不顯示上一下的等第（等第會透露哪裡沒做到）', async ({ page, baseURL }) => {
  await settings(page, { formTiming: 'setEnd' });
  await page.goto(baseURL!);
  await openFile(page, SQUAT);
  await page.tap('#btn-primary');
  await untilReps(page, 1);
  await page.waitForTimeout(500);
  await expect(page.locator('#rep-grade')).toBeHidden();
});
