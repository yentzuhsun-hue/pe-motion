// 驗收：每個畫面 × 手機直橫、平板的尺寸，沒有被擋到、被切掉、跑出按鈕、疊在一起的字（檢查方法在 textcheck.mjs）。
// 2026-12-23 擁有者：「如果介面的字有明顯被擋到的地方 即時就修改掉」。模擬瀏覽器，不是實機。
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, fakeCamera, hasVideo, linuxWebkit, openFile, openPage, pickAction, test, toSetup, V } from './helpers';
// @ts-expect-error 純 JS 模組，一次性的檢查腳本共用
import { findTextProblems } from './textcheck.mjs';

const SIZES: [number, number][] = [[320, 568], [360, 740], [375, 667], [411, 890], [667, 375], [740, 360], [844, 390], [820, 1180], [1280, 800]];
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

test('檢查方法本身抓得到：切掉、跑出框外、被蓋住、選單放不下、圖示太大、疊在一起、要左右捲才看得到、字太小、黏住的欄位旁邊放不下；只是框疊到、字沒碰到的不報', async ({ page, baseURL }) => {
  await page.goto(baseURL!);
  const r = await page.evaluate(`(() => {
    // 網站開著 Trusted Types，不能用 innerHTML
    const add = (tag, txt, css, inner = {}) => { const d = document.createElement('div'); if (tag) { const e = document.createElement(tag); if (tag === 'select') { const o = document.createElement('option'); o.textContent = txt; e.append(o); } else e.textContent = txt; Object.assign(e.style, inner); d.append(e); } Object.assign(d.style, { position: 'fixed', left: '10px', zIndex: 99, background: 'white' }, css); document.body.append(d); return d; };
    add('span', '這行字會被切掉一半', { top: '100px', width: '40px', overflow: 'hidden', whiteSpace: 'nowrap' });
    add('button', '回即時', { top: '160px' }, { width: '20px', padding: 0, whiteSpace: 'nowrap', overflow: 'visible' });
    add('b', '被蓋住的字', { top: '220px', width: '100px' }); add('', '', { top: '215px', width: '60px', height: '40px', background: 'black', zIndex: 100 });
    add('select', '第 1 組第 1 下・已達成', { top: '300px' }, { width: '60px' });
    // 可以捲的區塊裡，第二行往上疊到第一行
    const box = add('div', '', { top: '420px', width: '200px', height: '40px', overflowY: 'auto' }).firstChild;
    for (const [t, m] of [['量出來的數字', '0'], ['下面那張表的標題', '-14px'], ['其他內容', '60px']]) { const p = document.createElement('p'); p.textContent = t; Object.assign(p.style, { margin: m + ' 0 0' }); box.append(p); }
    // 右邊那一段要捲才看得到，旁邊又沒寫可以滑
    const wide = document.createElement('p'); wide.textContent = '這一欄要往右滑才看得到'; wide.style.width = '400px';
    add('div', '', { top: '500px', width: '120px', overflowX: 'auto' }).firstChild.append(wide);
    add('span', '', { top: '360px' }, { width: '300px', height: '150px', display: 'inline-flex' }).firstChild.setAttribute('data-icon', '');
    // 圖裡的字跟著圖縮小：寫 20，在螢幕上只有 5
    const el = (tag, at) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
    const svg = el('svg', { viewBox: '0 0 400 80', width: 100, height: 20 }), small = el('text', { y: 40, 'font-size': 20 }); small.textContent = '圖裡的小字'; svg.append(small);
    add('div', '', { top: '560px' }).firstChild.append(svg);
    // 很大的數字：框比字高很多。下面那行離數字 8 點（只有框疊到）不報，往上疊進數字 12 點要報
    const g = document.createElement('canvas').getContext('2d');
    for (const [left, txt, gap] of [['600px', '大字下面沒碰到', 8], ['900px', '大字下面真的疊到', -12]]) {
      const n = add('span', '10', { top: '100px', left, lineHeight: '1' }, { fontSize: '94px', fontWeight: '900' }).firstChild, c = getComputedStyle(n), box = n.getBoundingClientRect();
      g.font = c.fontWeight + ' ' + c.fontSize + ' ' + c.fontFamily; const m = g.measureText('10');
      add('span', txt, { top: box.bottom - (m.fontBoundingBoxDescent - m.actualBoundingBoxDescent) + gap + 'px', left, background: 'none', whiteSpace: 'nowrap' });
    }
    // 三個並排的字，外面有一層藏起來的框、再外面可以捲：捲到中間再量會變成同一個位置
    const row = document.createElement('div'), clip = document.createElement('div'); Object.assign(clip.style, { width: '300px', height: '120px', overflow: 'hidden' }); Object.assign(row.style, { width: '600px', display: 'flex' }); clip.append(row);
    for (const t of ['並排的甲', '並排的乙', '並排的丙']) { const p = document.createElement('span'); p.textContent = t; p.style.width = '90px'; row.append(p); }
    add('div', '', { top: '620px', width: '300px', height: '40px', overflowY: 'auto' }).firstChild.append(clip);
    // 左邊一欄黏住不動的表：捲到中間時字會躲到它後面。往回捲就看得到的不報；旁邊真的放不下的要報
    const tb = document.createElement('table'); Object.assign(tb.style, { width: '600px', tableLayout: 'fixed' });
    for (const t of ['旁邊看得到', '這格的字太長怎麼捲都看不到全部']) {
      const tr = tb.insertRow();
      for (const [x, width] of [['座號', '100px'], [t, '260px'], ['後面的欄位', '240px']]) { const td = tr.insertCell(); td.textContent = x; Object.assign(td.style, { width, padding: 0, whiteSpace: 'nowrap' }); }
      Object.assign(tr.cells[0].style, { position: 'sticky', left: 0, background: 'white', zIndex: 1 });
    }
    add('div', '', { top: '300px', left: '600px', width: '240px', overflowX: 'auto' }).firstChild.append(tb);
    return (${findTextProblems})('body');
  })()`) as string[];
  for (const k of ['左右被切掉 「這行字會被切掉一半」', '跑出框外 「回即時」', '被蓋住', '選單放不下', '圖示太大（300×150）', '疊到「下面那張表的標題」', '要左右捲才看得到（120／400） 「這一欄要往右滑才看得到」', '字太小（5.0 點） 「圖裡的小字」', '疊到「大字下面真的疊到」', '黏住的那一欄旁邊放不下 「這格的字太長怎麼捲都看不到全部」']) expect(r.join('\n')).toContain(k);
  expect(r.filter((x) => /(被蓋住.*|放不下) 「旁邊看得到/.test(x))).toEqual([]);
  expect(r.filter((x) => /疊到「(大字下面沒碰到」 「10|並排的)/.test(x))).toEqual([]);
});

// 紀錄要在「有資料」時檢查：真的跑過一組的紀錄（e2e/make-report.mjs），複製成 6 位同學
const seeded = Object.entries(JSON.parse(readFileSync('e2e/fixtures/report.json', 'utf8')) as Record<string, string>).map(([k, v]) => {
  const d = JSON.parse(v) as { at: number; students?: { label: string }[] };
  if (d.students) { d.at = Date.now(); d.students = Array.from({ length: 6 }, (_, i) => ({ ...structuredClone(d.students![0]), label: `體育一甲 ${i + 21}號` })); }
  return [k, JSON.stringify(d)] as const;
});

test('有資料的課堂紀錄、設定的每一頁', async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(20_000);
  await setup(page, 'student');
  await page.addInitScript((kv) => { for (const [k, v] of kv) sessionStorage.setItem(k, v); }, seeded);
  await watchCanvas(page);
  await page.goto(baseURL!);
  await page.click('#btn-report');
  await expect(page.locator('table.students tbody tr')).toHaveCount(6);
  const bad = await check(page, '紀錄（有資料）', '#report-dialog');
  // 時間軸是畫在畫布上的：座號要夠大，轉了方向也一樣
  for (const [width, height] of [[360, 740], [844, 390], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);
    expect(new Map(await canvasText(page)).get('timeline「體育一甲 21號」'), `時間軸的座號 ${width}×${height}`).toBeGreaterThanOrEqual(12);
  }
  await page.goto(baseURL!);
  await page.click('#btn-settings');
  for (const t of await page.locator('#settings-dialog [data-tab]').all()) {
    await t.click();
    bad.push(...await check(page, `設定・${await t.innerText()}`, '#settings-dialog', [[320, 568], [411, 890], [844, 390], [1280, 800]]));
  }
  expect(bad).toEqual([]);
});

test('首頁、練習設定、選動作、怎麼做、說明、紀錄、設定', async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await setup(page, 'student');
  await page.goto(baseURL!);
  const bad = await check(page, '首頁');
  for (const [btn, name] of [['#btn-help', '說明'], ['#btn-class', '課堂'], ['#btn-report', '紀錄'], ['#btn-settings', '設定']] as const) {
    await page.goto(baseURL!);
    await openPage(page, btn);
    await page.waitForTimeout(300);
    bad.push(...await check(page, name, (await page.locator('dialog[open]').count()) ? 'dialog[open]' : 'body'));
  }
  await page.goto(baseURL!);
  await toSetup(page);
  bad.push(...await check(page, '練習設定'));
  await page.locator('details.more-settings summary').click();
  bad.push(...await check(page, '其他選項'));
  await page.click('#btn-observe');
  await page.click('#o-bad');
  bad.push(...await check(page, '老師觀察記錄', '#observe-dialog'));
  await page.click('#o-close');
  await page.click('#btn-howto');
  bad.push(...await check(page, '怎麼做', '#howto-dialog'));
  await page.click('#howto-why');
  bad.push(...await check(page, '怎麼做（看詳細）', '#howto-dialog'));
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

// 2026-12-26：從下方的「設定」按「開始拍攝校正」時相機沒有開，以前只跳回首頁，沒說接下來要做什麼
test('拍攝校正：從設定開始，帶到練習設定，開相機做完 3 次看到結果', async ({ page, baseURL }) => {
  test.skip(!hasVideo(CAM), '沒有測試影片');
  test.setTimeout(180_000);
  page.setDefaultTimeout(20_000);
  await setup(page, 'student');
  await fakeCamera(page, V(CAM), baseURL!);
  await page.goto(baseURL!);
  await page.click('#btn-settings');
  await page.click('#settings-dialog [data-tab=checks]');
  await page.check('#settings-dialog [name=s-tol][value=advanced]'); // 同時改了別的設定：以前校正會被「套用設定」悄悄取消
  await page.click('#s-demo');
  await expect(page.locator('#setup-notice')).toContainText('拍攝校正');
  expect(await page.evaluate(() => [document.body.dataset.screen, document.body.dataset.state, (window as unknown as { __gum?: number }).__gum ?? 0]), '還沒按就開了相機').toEqual(['setup', 'off', 0]);
  const bad = await check(page, '拍攝校正・練習設定');
  await page.click('#btn-open');
  await page.waitForFunction(() => document.body.dataset.state === 'align' && /按「開始」/.test(document.getElementById('align-status')!.textContent ?? ''), null, { timeout: 90_000 });
  await expect(page.locator('#align-hint')).toContainText('拍攝校正');
  await page.click('#btn-primary');
  await expect(page.locator('#live-text')).toContainText('老師示範：第');
  await expect(page.locator('#reps-target')).toContainText('/3');
  await expect(page.locator('#demo-dialog')).toBeVisible({ timeout: 90_000 });
  bad.push(...await check(page, '拍攝校正・結果', '#demo-dialog'));
  await page.click('#d-cancel');
  await expect(page.locator('#align-hint')).not.toContainText('拍攝校正');
  // 沒有開相機就去別的地方：不再等著校正
  await page.click('#btn-live-back');
  await page.waitForFunction(() => document.body.dataset.state === 'off');
  await expect(page.locator('#setup-notice')).toBeHidden();
  expect(bad).toEqual([]);
});

for (const [mode, name] of [['student', '學生練習'], ['compare', '動作比較'], ['teacher', '教師數據']]) test(`${name}：分析中、暫停、看片段、工具、結果`, async ({ page, baseURL, browserName }) => {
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
    // 2026-12-27：做到第 10 下、又是「無法判定」時名稱最長，最後兩個字變成「…」。這支影片只有兩下，把選項換成最長的寫法再看
    const names = page.locator(':is(#clip-pick, #ref-pick) optgroup[label=這位同學] option');
    expect(await names.first().textContent()).toMatch(/^第1組第\d下 (已達成|待改善|無法判定)$/);
    await names.evaluateAll((os) => { for (const o of os) o.textContent = '第1組第10下 無法判定'; });
    bad.push(...await check(page, '看片段'));
    await page.click('#an-more');
    bad.push(...await check(page, '工具'));
    // 在畫面上量一個角：多出一行數字，不能壓到下面的表
    await page.click('#an-tools [data-tool=angle]');
    const c = (await page.locator('#clip-canvas').boundingBox())!;
    for (const [x, y] of [[0.4, 0.3], [0.4, 0.6], [0.6, 0.6]]) await page.mouse.click(c.x + c.width * x, c.y + c.height * y);
    await expect(page.locator('#an-notes')).toContainText('角');
    bad.push(...await check(page, '工具（量了角度）'));
    await page.selectOption('#clip-pick', '');
  }
  await page.click('#btn-end');
  await expect(page.locator('#result')).toBeVisible();
  bad.push(...await check(page, '結果'));
  if (mode === 'student') {
    if (!linuxWebkit(browserName)) { // 沒有錄影功能，結果頁不會有「存影片」
      await page.click('#res-video');
      await expect(page.locator('#vd-save')).toBeEnabled({ timeout: 60_000 });
      bad.push(...await check(page, '存影片', '#video-dialog'));
      await page.click('#vd-close');
    }
    await page.click('#btn-who');
    await expect(page.locator('#who-sheet')).toBeVisible();
    bad.push(...await check(page, '換人', '#who-sheet'));
  }
  expect(bad).toEqual([]);
});

// 2026-12-26：示範的姿勢名稱、旋轉標籤、量到的度數是畫在畫布上的，跟著影像縮小，手機上只剩 4–8 點。上面的檢查只看得到一般文字，看不到這些
type CanvasText = { clear(): void; read(): [string, number][] };
/** 每次在畫布上寫字都記下來（畫布自己的像素），讀的時候才換算成現在在螢幕上是幾點：換了大小卻沒有重畫的也抓得到 */
const watchCanvas = (page: Page) => page.addInitScript(() => {
  const seen = new Map<string, { c: HTMLCanvasElement; px: number }>(), draw = CanvasRenderingContext2D.prototype.fillText;
  const now = ({ c, px }: { c: HTMLCanvasElement; px: number }) => { const r = c.getBoundingClientRect(); return px * Math.min(r.width / c.width, r.height / c.height); };
  Object.assign(window, { canvasText: { clear: () => seen.clear(), read: () => Array.from(seen, ([k, v]) => [k, now(v)]) } });
  CanvasRenderingContext2D.prototype.fillText = function (s: string, x: number, y: number, w?: number) {
    if (this.canvas.clientWidth) seen.set(`${this.canvas.id}「${s}」`, { c: this.canvas, px: Number(/([\d.]+)px/.exec(this.font)![1]) * Math.abs(this.getTransform().d) });
    if (w === undefined) draw.call(this, s, x, y); else draw.call(this, s, x, y, w);
  };
});
const canvasText = (page: Page) => page.evaluate(() => (window as unknown as { canvasText: CanvasText }).canvasText.read());

test('畫在畫布上的字，手機上也夠大：標準示範的「外旋」「內旋」', async ({ page, baseURL }) => {
  test.skip(!hasVideo(FILE), '沒有測試影片');
  test.setTimeout(90_000);
  await watchCanvas(page);
  await page.goto(baseURL!);
  await toSetup(page, '#go-compare');
  await pickAction(page, 'bd_clear');
  await openFile(page, FILE);
  await expect(page.locator('#ref-pick')).toHaveValue('-1');
  for (const [width, height] of [[360, 740], [667, 375]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);
    await page.evaluate(() => (window as unknown as { canvasText: CanvasText }).canvasText.clear());
    // 示範自己重複播：等到兩個標籤都出現過
    for (const word of ['外旋', '內旋']) await expect.poll(async () => (await canvasText(page)).map(([k]) => k), { timeout: 15_000 }).toContain(`ref-canvas「${word}」`);
    for (const [k, px] of await canvasText(page)) expect(px, `${width}×${height} ${k}`).toBeGreaterThanOrEqual(10.5);
  }
});

test('畫在畫布上的字，手機上也夠大：量角的度數，換方向也一樣', async ({ page, baseURL }) => {
  test.skip(!hasVideo(FILE), '沒有測試影片');
  test.setTimeout(120_000);
  await watchCanvas(page);
  await setup(page, 'compare');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseURL!);
  await toSetup(page, '#go-compare');
  await openFile(page, FILE);
  await page.click('#btn-primary');
  const first = page.locator('#clip-pick optgroup[label=這位同學] option').first();
  await expect(first).toBeAttached({ timeout: 90_000 });
  if (await page.evaluate(() => document.body.dataset.state === 'running')) await page.click('#btn-primary');
  await page.selectOption('#clip-pick', (await first.getAttribute('value'))!);
  if (/暫停/.test(await page.locator('#an-play').innerText())) await page.click('#an-play');
  await page.click('#an-more');
  await page.click('#an-tools [data-tool=angle]');
  const c = (await page.locator('#clip-canvas').boundingBox())!;
  for (const [x, y] of [[0.45, 0.45], [0.45, 0.68], [0.6, 0.9]]) await page.mouse.click(c.x + c.width * x, c.y + c.height * y);
  const deg = `clip-canvas「${/角 (\d+°)/.exec(await page.locator('#an-notes').innerText())![1]}」`;
  for (const [width, height] of [[390, 844], [320, 568], [667, 375], [740, 360], [844, 390], [360, 740]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(250);
    const px = new Map(await canvasText(page)).get(deg);
    expect(px, `${width}×${height} ${deg}`).toBeGreaterThanOrEqual(11);
  }
});
