// 驗收：錄下整組、存影片、分享。
//   打開才錄、錄的時候看得到「錄影中」、存出來的檔案真的播得動而且張數夠、暫停的時間不會錄進去；
//   沒存就換人會先問；開「只看骨架」丟掉有影像的；鎖定時不錄；全程沒有任何資料離開自己的網站。
// 分享選單是系統的，測試裡換成假的，只看交出去的檔案對不對；真的分享要在手機上試（docs/FIELD-TEST.md）。
import { statSync, readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, fakeCamera, hasVideo, openCamera, openFile, test, text, toSetup, V, waitState } from './helpers';

const CLIP = 'ho_wm_back_squat.webm';
test.skip(() => !hasVideo(CLIP), '沒有測試影片');
test.skip(({ browserName }) => browserName === 'webkit' && process.platform === 'linux', 'Linux 版 WebKit 沒有錄影功能（MediaRecorder）；App 在這種瀏覽器會把錄影的開關藏起來');
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const reps = (page: Page, n: number) => page.waitForFunction((k) => Number(document.getElementById('reps')!.textContent) >= k, n, { timeout: 90_000 });
/** 打開「錄下整組」→ 開影片 → 開始 */
async function startRecorded(page: Page, base: string): Promise<void> {
  await page.goto(base);
  await toSetup(page);
  await page.tap('#record-field');
  await expect(page.locator('#set-record')).toBeChecked();
  await openFile(page, CLIP);
  await page.tap('#btn-primary');
}
async function endSet(page: Page): Promise<void> {
  if (await page.evaluate(() => document.body.dataset.state) === 'running') await page.tap('#btn-primary');
  await page.tap('#btn-end');
  await expect(page.locator('#res-video')).toBeVisible();
}
/** 影片真的播得動：讀長度、寬高，並數一數有幾張不同的畫面 */
const probe = (page: Page) => page.evaluate(async () => {
  const v = document.querySelector<HTMLVideoElement>('#vd-video')!;
  if (v.readyState < 1) await new Promise((r) => { v.onloadedmetadata = r; });
  return { d: v.duration, w: v.videoWidth, h: v.videoHeight, err: v.error?.message ?? '' };
});

test('錄下整組 → 結果頁存影片：檔案播得動、暫停不算、換段、分享；存過就不再問', async ({ page, baseURL, browserName }) => {
  const outside: string[] = [];
  page.context().on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.origin !== new URL(baseURL!).origin) outside.push(r.url()); });
  await page.addInitScript(() => {
    const w = window as unknown as { __shared: { name: string; type: string; size: number }[] };
    w.__shared = [];
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d: { files?: File[] }) => !!d.files?.length });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: { files: File[]; title?: string; text?: string; url?: string }) => { if (d.title || d.text || d.url) throw new Error('只交檔案，不附文字'); w.__shared.push(...d.files.map((f) => ({ name: f.name, type: f.type, size: f.size }))); } });
    // 數一數交給錄影機幾張
    const p = HTMLCanvasElement.prototype, cs = p.captureStream;
    (window as unknown as { __pushed: number }).__pushed = 0;
    p.captureStream = function (f?: number) { const st = cs.call(this, f), t = st.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack, rf = t.requestFrame?.bind(t); if (rf) t.requestFrame = () => { (window as unknown as { __pushed: number }).__pushed++; rf(); }; return st; };
  });
  await startRecorded(page, baseURL!);
  await expect(page.locator('#live-status')).toHaveText('錄影中');
  await reps(page, 1);
  await page.tap('#btn-primary'); // 暫停 3 秒：不錄
  await expect(page.locator('#live-status')).toHaveText('暫停');
  const pushed = () => page.evaluate(() => (window as unknown as { __pushed: number }).__pushed);
  const n0 = await pushed();
  await page.waitForTimeout(3000);
  expect(await pushed()).toBe(n0);
  await page.tap('#btn-primary');
  await expect(page.locator('#live-status')).toHaveText('錄影中');
  await reps(page, 2);
  const n1 = await pushed();
  expect(n1).toBeGreaterThan(n0);
  await endSet(page);

  await page.tap('#res-video');
  await expect(page.locator('#vd-save')).toBeEnabled({ timeout: 30_000 });
  await expect(page.locator('#vd-pick option').first()).toContainText('第 1 組整組');
  // 無障礙：自動檢查沒有問題；三種手機大小都不用捲就按得到「儲存」，視窗不超出畫面
  const axe = await new AxeBuilder({ page }).include('#video-dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.map((v) => `${v.id}：${v.nodes.map((n) => n.target.join(' ')).join('、')}`)).toEqual([]);
  for (const [width, height] of [[375, 667], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('#vd-save'), `${width}×${height}`).toBeInViewport({ ratio: 1 });
    const box = (await page.locator('#video-dialog').boundingBox())!, end = await page.evaluate(() => document.querySelector('#video-dialog .vd')!.getBoundingClientRect().bottom);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    expect(box.y + box.height - end, '下面沒有空一塊').toBeLessThan(4);
  }
  const m = await probe(page), said = /^(\d+):(\d\d)/.exec(await text(page, 'vd-info'))!;
  expect(m.err).toBe('');
  expect(m.h / m.w).toBeCloseTo(1280 / 720, 1); // 直的影片錄出來也是直的
  const shownSec = Number(said[1]) * 60 + Number(said[2]);
  expect(shownSec).toBeGreaterThan(2);
  expect(Math.abs(m.d - shownSec), '寫的長度和檔案一樣，暫停的 3 秒沒有算進去').toBeLessThan(1.6);

  const [dl] = await Promise.all([page.waitForEvent('download'), page.tap('#vd-save')]);
  expect(dl.suggestedFilename()).toMatch(/^PE-MOTION_深蹲_1號_第1組整組_\d{8}-\d{4}\.(mp4|webm)$/);
  const f = (await dl.path())!, head = readFileSync(f).subarray(0, 12);
  expect(statSync(f).size).toBeGreaterThan(50_000);
  if (dl.suggestedFilename().endsWith('mp4')) expect(head.subarray(4, 8).toString()).toBe('ftyp');
  await expect(page.locator('#vd-msg')).not.toBeEmpty();

  // 單一下：現做，做好才能存；一樣能分享
  await page.selectOption('#vd-pick', (await page.locator('#vd-pick option').nth(1).getAttribute('value'))!);
  await expect(page.locator('#vd-save')).toBeDisabled();
  await expect(page.locator('#vd-save')).toBeEnabled({ timeout: 30_000 });
  await page.tap('#vd-share');
  await expect(page.locator('#vd-msg')).toHaveText('已經交給你選的 App。');
  const shared = await page.evaluate(() => (window as unknown as { __shared: { name: string; type: string; size: number }[] }).__shared);
  expect(shared).toHaveLength(1);
  expect(shared[0].name).toMatch(/^PE-MOTION_深蹲_1號_第1組第\d下_/);
  expect(shared[0].type).toMatch(/^video\//);
  expect(shared[0].size).toBeGreaterThan(5_000);
  await page.tap('#vd-close');

  // 存過了：換人直接換，影片清掉
  await page.tap('#btn-next');
  await waitState(page, 'align');
  await expect(page.locator('#ask-dialog')).toBeHidden();
  expect(outside, `${browserName}：有請求離開自己的網站`).toEqual([]);
});

test('沒存就換人：先問；回去還在、先存影片接著換人、不用存就清掉', async ({ page, baseURL }) => {
  await startRecorded(page, baseURL!);
  await reps(page, 1);
  await endSet(page);
  await page.tap('#btn-next');
  await expect(page.locator('#ask-title')).toHaveText('影片還沒存');
  await page.getByRole('button', { name: '回去' }).tap();
  await expect(page.locator('#res-video')).toBeVisible();
  expect(await text(page, 'live-who')).toBe('1號');

  await page.tap('#btn-next');
  await page.getByRole('button', { name: '先存影片' }).tap();
  await expect(page.locator('#vd-save')).toBeEnabled({ timeout: 30_000 });
  await Promise.all([page.waitForEvent('download'), page.tap('#vd-save')]);
  await page.tap('#vd-close');
  await waitState(page, 'align'); // 存好就接著換人，不用再按一次
  expect(await text(page, 'live-who')).toBe('2號');

  // 做到一半就停止相機：保留這一組，錄到的部分也問；不用存就清掉
  await page.waitForFunction(() => /按「開始」/.test(document.getElementById('align-status')!.textContent ?? ''), null, { timeout: 60_000 });
  await page.tap('#btn-primary');
  await reps(page, 1);
  await page.tap('#btn-camera');
  await page.getByRole('button', { name: '保留這一組' }).tap();
  await expect(page.locator('#ask-title')).toHaveText('影片還沒存');
  await page.getByRole('button', { name: '不用存，清掉' }).tap();
  await waitState(page, 'off');
  await expect(page.locator('#off-text')).toHaveText('只在這台裝置處理，不上傳。錄影沒按儲存就清掉。');
});

test('預設不錄；開「只看骨架」時有影像的丟掉、只錄骨架', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    const MR = window.MediaRecorder; (window as unknown as { __recs: number }).__recs = 0;
    window.MediaRecorder = class extends MR { constructor(s: MediaStream, o?: MediaRecorderOptions) { super(s, o); (window as unknown as { __recs: number }).__recs++; } };
  });
  const recs = () => page.evaluate(() => (window as unknown as { __recs: number }).__recs);
  await page.goto(baseURL!);
  await toSetup(page);
  await expect(page.locator('#set-record')).not.toBeChecked();
  await openFile(page, CLIP);
  await page.tap('#btn-primary');
  await expect(page.locator('#live-status')).toHaveText('分析中');
  await reps(page, 1);
  expect(await recs(), '沒打開就完全不錄').toBe(0);
  await page.tap('#btn-camera');
  await page.getByRole('button', { name: '保留這一組' }).tap();
  await waitState(page, 'off');

  await page.tap('#record-field');
  await openFile(page, CLIP);
  await page.tap('#btn-primary');
  await expect(page.locator('#live-status')).toHaveText('錄影中');
  await page.waitForTimeout(1500);
  await page.tap('#btn-skeleton'); // 前面有影像的丟掉，從現在起只錄骨架
  // 影片裡第一次深蹲 2.5 秒就做完：電腦慢的時候，可能在按下去之前就數到了。要等「之後」再做一次，錄到的才夠長（不到 0.5 秒的不留）
  await reps(page, Number(await text(page, 'reps')) + 1);
  expect(await recs()).toBe(2);
  await endSet(page);
  await page.tap('#res-video');
  await expect(page.locator('#vd-pick')).toContainText('第 1 組整組');
  await expect(page.locator('#vd-who')).toContainText('只有「1號」的骨架，沒有影像');
  await page.tap('#vd-close');
  await page.tap('#btn-camera');
  await page.getByRole('button', { name: '不用存，清掉' }).tap();
  await waitState(page, 'off');
});

test('開相機也能錄整組；鎖定時開關關著、不能改，也不錄', async ({ page, baseURL, browserName }) => {
  test.skip(browserName === 'webkit', '假鏡頭用 canvas 串流，Playwright 的 WebKit 給不出真人影片的畫面');
  await fakeCamera(page, V(CLIP), baseURL!);
  const start = async () => {
    await openCamera(page);
    await page.waitForFunction(() => /按「開始」/.test(document.getElementById('align-status')?.textContent ?? ''), null, { timeout: 60_000 });
    await page.tap('#btn-primary');
  };
  await page.goto(baseURL!);
  await toSetup(page);
  await page.tap('#record-field');
  await start();
  await expect(page.locator('#live-status')).toHaveText('錄影中');
  await reps(page, 1);
  await endSet(page);
  await page.tap('#res-video');
  await expect(page.locator('#vd-save')).toBeEnabled({ timeout: 30_000 });
  expect((await probe(page)).d).toBeGreaterThan(1);
  await page.tap('#vd-close');
  await page.tap('#btn-camera');
  await page.getByRole('button', { name: '不用存，清掉' }).tap();
  await waitState(page, 'off');

  // 鎖定之前開關是開的：鎖定後照樣不錄，學生也打不開
  await page.evaluate(() => localStorage.setItem('pe-motion.lock', JSON.stringify({ salt: '0'.repeat(32), hash: 'none' })));
  await page.reload();
  await toSetup(page);
  await expect(page.locator('#set-record')).toBeDisabled();
  await expect(page.locator('#set-record')).not.toBeChecked();
  await expect(page.locator('#record-note')).toHaveText('課堂鎖定時不錄影');
  await start();
  await expect(page.locator('#live-status')).toHaveText('分析中');
  await reps(page, 1);
  await page.tap('#btn-primary');
  await page.tap('#btn-end');
  await expect(page.locator('#result')).toBeVisible();
  await expect(page.locator('#res-video')).toBeHidden();
});

test('存影片的視窗開著時離開太久：視窗關掉、影片清掉，不會自己換人', async ({ page, baseURL }) => {
  await startRecorded(page, baseURL!);
  await reps(page, 1);
  await endSet(page);
  await page.tap('#btn-next');
  await page.getByRole('button', { name: '先存影片' }).tap();
  await expect(page.locator('#vd-save')).toBeEnabled({ timeout: 30_000 });
  const url = await page.evaluate(() => document.querySelector<HTMLVideoElement>('#vd-video')!.src);
  // 假裝切到別的分頁；只把「2 分鐘」那個計時器縮短，其他照舊
  await page.evaluate(() => {
    const st = window.setTimeout.bind(window);
    window.setTimeout = ((f: () => void, ms?: number, ...a: unknown[]) => st(f, ms === 120_000 ? 300 : ms, ...a)) as typeof window.setTimeout;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await waitState(page, 'off');
  await expect(page.locator('#video-dialog')).toBeHidden();
  await expect(page.locator('#video-dialog > *')).toHaveCount(0);
  await expect.poll(() => page.evaluate((u) => fetch(u).then(() => 'still there', () => 'gone'), url), '影片的網址也收回了').toBe('gone');
  await expect(page.locator('#align-status')).toContainText('沒存的影片已經清掉');
  expect(await page.evaluate(() => document.body.dataset.state)).toBe('off');
});
