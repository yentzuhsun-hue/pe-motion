// 驗收：每個畫面 × 手機直橫、平板的尺寸，沒有被擋到、被切掉、跑出按鈕、疊在一起的字（檢查方法在 textcheck.mjs）。
// 2026-12-23 擁有者：「如果介面的字有明顯被擋到的地方 即時就修改掉」。模擬瀏覽器，不是實機。
import type { Page } from '@playwright/test';
import { expect, fakeCamera, hasVideo, openFile, test, toSetup, V } from './helpers';
// @ts-expect-error 純 JS 模組，一次性的檢查腳本共用
import { findTextProblems } from './textcheck.mjs';

const SIZES: [number, number][] = [[320, 568], [360, 740], [411, 890], [667, 375], [844, 390], [820, 1180], [1280, 800]];
const CAM = 'cdc_half_squat.webm', FILE = 'squat_demo_side.webm';
/** 班名、座號、次數用比較長的 */
const setup = (page: Page, mode: string) => page.addInitScript((m) => localStorage.setItem('pe-motion.settings', JSON.stringify({ themeVersion: 2, ruleDefaultsVersion: 2, mode: m, actionId: 'squat', reps: 12, sets: 3, classes: [{ name: '體育一甲', size: 40 }], currentClass: '體育一甲', classesUsedAt: Date.now() })), mode);

async function check(page: Page, tag: string, root = 'body', sizes = SIZES): Promise<string[]> {
  const bad: string[] = [];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);
    for (const x of await page.evaluate(`(${findTextProblems})(${JSON.stringify(root)})`) as string[]) bad.push(`${tag} ${width}×${height}：${x}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  return bad;
}

test('檢查方法本身抓得到：切掉、跑出框外、被蓋住、選單放不下', async ({ page, baseURL }) => {
  await page.goto(baseURL!);
  const r = await page.evaluate(`(() => {
    // 網站開著 Trusted Types，不能用 innerHTML
    const add = (tag, txt, css, inner = {}) => { const d = document.createElement('div'); if (tag) { const e = document.createElement(tag); if (tag === 'select') { const o = document.createElement('option'); o.textContent = txt; e.append(o); } else e.textContent = txt; Object.assign(e.style, inner); d.append(e); } Object.assign(d.style, { position: 'fixed', left: '10px', zIndex: 99, background: 'white' }, css); document.body.append(d); return d; };
    add('span', '這行字會被切掉一半', { top: '100px', width: '40px', overflow: 'hidden', whiteSpace: 'nowrap' });
    add('button', '回即時', { top: '160px' }, { width: '20px', padding: 0, whiteSpace: 'nowrap', overflow: 'visible' });
    add('b', '被蓋住的字', { top: '220px', width: '100px' }); add('', '', { top: '215px', width: '60px', height: '40px', background: 'black', zIndex: 100 });
    add('select', '第 1 組第 1 下・已達成', { top: '300px' }, { width: '60px' });
    return (${findTextProblems})('body');
  })()`) as string[];
  for (const k of ['左右被切掉 「這行字會被切掉一半」', '跑出框外 「回即時」', '被蓋住', '選單放不下']) expect(r.join('\n')).toContain(k);
});

test('首頁、練習設定、選動作、怎麼做、說明、紀錄、設定', async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await setup(page, 'student');
  await page.goto(baseURL!);
  const bad = await check(page, '首頁');
  for (const [btn, name] of [['#btn-help', '說明'], ['#btn-class', '課堂'], ['#btn-report', '紀錄'], ['#btn-settings', '設定']]) {
    await page.goto(baseURL!);
    await page.click(btn);
    await page.waitForTimeout(300);
    bad.push(...await check(page, name, (await page.locator('dialog[open]').count()) ? 'dialog[open]' : 'body'));
  }
  await page.goto(baseURL!);
  await toSetup(page);
  bad.push(...await check(page, '練習設定'));
  await page.locator('details.more-settings summary').click();
  bad.push(...await check(page, '其他選項'));
  await page.click('#btn-howto');
  bad.push(...await check(page, '怎麼做', '#howto-dialog'));
  await page.click('#howto-why');
  bad.push(...await check(page, '怎麼做（看為什麼）', '#howto-dialog'));
  await page.click('#howto-close');
  await page.click('#btn-action');
  bad.push(...await check(page, '選動作', '#picker-dialog'));
  expect(bad).toEqual([]);
});

test('開著相機：等相機、對位', async ({ page, baseURL }) => {
  test.skip(!hasVideo(CAM), '沒有測試影片');
  await setup(page, 'student');
  await fakeCamera(page, V(CAM), baseURL!);
  await page.goto(baseURL!);
  await toSetup(page);
  await page.click('#btn-open');
  const bad = await check(page, '等相機', 'body', [[320, 568], [411, 890]]);
  await page.waitForFunction(() => document.body.dataset.state === 'align', null, { timeout: 60_000 });
  await page.waitForTimeout(1000);
  bad.push(...await check(page, '對位'));
  expect(bad).toEqual([]);
});

for (const [mode, name] of [['student', '學生練習'], ['compare', '動作比較'], ['teacher', '教師數據']]) test(`${name}：分析中、暫停、看片段、工具、結果`, async ({ page, baseURL }) => {
  test.skip(!hasVideo(FILE), '沒有測試影片');
  test.setTimeout(240_000);
  await setup(page, mode);
  await page.goto(baseURL!);
  await toSetup(page, mode === 'compare' ? '#go-compare' : '#go-live');
  await openFile(page, FILE);
  const bad = await check(page, '準備好了');
  await page.click('#btn-primary');
  await page.waitForFunction(() => Number(document.getElementById('reps')!.textContent) >= 1, null, { timeout: 90_000 });
  bad.push(...await check(page, '分析中', 'body', [[320, 568], [411, 890], [667, 375]]));
  if (await page.evaluate(() => document.body.dataset.state === 'running')) await page.click('#btn-primary');
  bad.push(...await check(page, '暫停'));
  if (mode !== 'student') {
    const id = await page.locator('#clip-pick optgroup[label=這位同學] option').first().getAttribute('value');
    await page.selectOption('#clip-pick', id!);
    bad.push(...await check(page, '看片段'));
    await page.click('#an-more');
    bad.push(...await check(page, '工具'));
    await page.selectOption('#clip-pick', '');
  }
  await page.click('#btn-end');
  await expect(page.locator('#result')).toBeVisible();
  bad.push(...await check(page, '結果'));
  expect(bad).toEqual([]);
});
