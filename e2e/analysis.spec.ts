// 驗收：老師示範、逐格、時間軸、曲線、兩段對齊比較、鏡像、只看骨架；手機轉向；隱私（沒有任何請求離開自己的網站）。
import type { Page } from '@playwright/test';
import { expect, fakeCamera, hasVideo, leaveLive, linuxWebkit, openCamera, openFile, pickAction, shotDir, test, text, toSetup, V, waitState } from './helpers';

const SQUAT = 'kb_goblet_squat.webm';
test.skip(() => !hasVideo(SQUAT), '沒有測試影片');
test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

test('示範 → 學生動作 → 對齊並排、逐格、時間軸、曲線、鏡像 → 回即時', async ({ page, baseURL, browserName }) => {
  const outside: string[] = [];
  page.context().on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.origin !== new URL(baseURL!).origin) outside.push(r.url()); });
  await page.goto(baseURL!);
  await toSetup(page, '#go-compare'); // 練習設定最上面選「動作比較」
  await openFile(page, SQUAT);
  await page.tap('#btn-demo-clip');
  expect(await text(page, 'btn-primary')).toBe('開始示範');
  await page.tap('#btn-primary');
  await page.waitForFunction(() => document.querySelectorAll('#ref-pick optgroup[label=老師示範] option').length === 1, null, { timeout: 90_000 });
  await waitState(page, 'align'); // 示範錄好自動回到對位，不列入學生紀錄
  await expect(page.locator('#transport')).toBeVisible();

  await page.tap('#btn-primary');
  await page.waitForFunction(() => document.querySelectorAll('#clip-pick optgroup[label=這位同學] option').length >= 1, null, { timeout: 90_000 });
  await page.tap('#btn-primary'); // 暫停
  const id = await page.locator('#clip-pick optgroup[label=這位同學] option').first().getAttribute('value');
  await page.selectOption('#clip-pick', id!);
  await page.tap('#an-play'); // 停住
  await page.evaluate(() => { const s = document.querySelector<HTMLInputElement>('#an-seek')!; s.value = '0'; s.dispatchEvent(new Event('input')); });
  expect(await text(page, 'an-time')).toBe('+0.00 秒');
  await page.waitForTimeout(400);
  // 兩邊都停在最低點：膝角幾乎相同（這裡示範和學生是同一支影片的同一下，所以可以直接比）
  const v = (await text(page, 'an-values')).match(/(\d+)°/g)!.map(parseFloat);
  expect(v).toHaveLength(2);
  expect(Math.abs(v[0] - v[1])).toBeLessThanOrEqual(8);

  // 工具 → 全身關節角度：兩邊都是真人影片，每格「參考｜這一次」；同一支影片的同一下，膝角要差不多
  await page.tap('#an-more');
  await page.locator('.an-joints summary').tap();
  await expect(page.locator('#an-joints tbody tr')).toHaveCount(7);
  const knee = (await page.locator('#an-joints tbody tr', { hasText: '膝' }).locator('td').first().locator('b').allInnerTexts()).map(parseFloat);
  expect(knee).toHaveLength(2);
  expect(Math.abs(knee[0] - knee[1])).toBeLessThanOrEqual(10);
  await page.locator('.an-joints summary').tap();
  await page.tap('#an-more');

  const idx = () => page.evaluate(() => Number(/第 (\d+) 格/.exec(document.getElementById('clip-canvas')!.getAttribute('aria-label')!)![1]));
  const i0 = await idx();
  await page.tap('#an-next'); await page.waitForTimeout(200);
  expect(await idx()).toBe(i0 + 1);
  await page.tap('#an-prev'); await page.tap('#an-prev'); await page.waitForTimeout(200);
  expect(await idx()).toBe(i0 - 1);

  const px = (sel: string) => page.evaluate((s) => { const c = document.querySelector<HTMLCanvasElement>(s)!; return [...c.getContext('2d')!.getImageData(Math.round(c.width * 0.15), Math.round(c.height * 0.3), 1, 1).data]; }, sel);
  const before = await px('#clip-canvas');
  await page.tap('#clip-mirror'); await page.waitForTimeout(300);
  expect(await px('#clip-canvas')).not.toEqual(before);
  expect(await page.getAttribute('#clip-mirror', 'aria-pressed')).toBe('true');
  await page.tap('#clip-mirror');
  await page.screenshot({ path: `${shotDir(browserName)}/compare-1180x820.jpg`, type: 'jpeg', quality: 72 });

  await page.tap('#btn-detail'); await page.waitForTimeout(500); // 比較 → 教師數據：一下
  expect(await page.evaluate(() => document.body.dataset.mode)).toBe('teacher');
  await page.screenshot({ path: `${shotDir(browserName)}/teacher-clip-1180x820.jpg`, type: 'jpeg', quality: 72 });
  await page.locator('#detail summary', { hasText: '全身關節角度' }).tap();
  await expect(page.locator('#t-joints tbody tr')).toHaveCount(7);
  await page.locator('#detail summary', { hasText: '全身關節角度' }).tap();

  // 只看骨架：所有片段的影像立刻丟掉，骨架和曲線還在
  await page.locator('#detail summary', { hasText: '效能' }).tap();
  await page.tap('#an-close'); await page.waitForTimeout(300);
  await page.tap('#btn-skeleton'); await page.tap('#btn-primary'); await page.waitForTimeout(500);
  expect(await text(page, 't-perf')).toContain('影像 0 MB');
  await page.tap('#btn-skeleton');

  // 換同學：學生片段沒了，老師示範還在；關掉影片後全部清掉
  await page.tap('#btn-next');
  if (await page.locator('#ask-dialog').isVisible()) await page.getByRole('button', { name: '保留這一組' }).tap();
  expect(await page.locator('#ref-pick optgroup').evaluateAll((e) => e.map((x) => (x as HTMLOptGroupElement).label))).toEqual(['老師示範']); // 這時是教師數據，標準示範只在動作比較列出（std-demo.spec.ts）
  await page.tap('#btn-camera');
  await waitState(page, 'off');
  expect(await page.locator('#ref-pick optgroup').evaluateAll((e) => e.map((x) => (x as HTMLOptGroupElement).label))).toEqual([]);
  expect(outside, '有請求離開自己的網站').toEqual([]);
});

test('需要球的動作：球體偵測在背景執行緒跑，而且不對外連線', async ({ page, baseURL }) => {
  const outside: string[] = [];
  page.context().on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.origin !== new URL(baseURL!).origin) outside.push(r.url()); });
  await page.goto(baseURL!);
  await pickAction(page, 'bb_dribble');
  await page.setInputFiles('#video-file', V(SQUAT));
  await waitState(page, 'align');
  await page.tap('#btn-detail');
  await page.locator('#detail summary', { hasText: '效能' }).tap();
  await page.waitForFunction(() => /球體推論\s*[1-9]/.test(document.getElementById('t-perf')!.textContent!.replace(/\s+/g, ' ')), null, { timeout: 60_000 });
  expect(await Promise.all(page.workers().map((w) => w.evaluate(() => (self as unknown as { name: string }).name)))).toContain('ballWorker');
  expect(page.workers().every((w) => w.url().startsWith('blob:')), '背景執行緒都要受網頁的 CSP 管').toBe(true);
  for (const k of ['相機', '姿態推論', '畫面']) await expect.poll(async () => Number(new RegExp(`${k}(\\d+) FPS`).exec((await text(page, 't-perf')).replace(/\s+/g, ' '))?.[1]), { message: `${k} FPS`, timeout: 30_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(3000);
  expect(outside).toEqual([]);
});

/** 等到畫面上出現這句提示，並檢查字完整留在手機寬度裡 */
async function seeCue(page: Page, words: string): Promise<void> {
  await expect(page.locator('#cue')).toContainText(words, { timeout: 60_000 });
  const [left, right, over] = await page.locator('#cue').evaluate((e) => { const r = e.getBoundingClientRect(), t = e.querySelector('.cue-text')!; return [r.left, r.right, t.scrollWidth - t.clientWidth]; });
  expect(left).toBeGreaterThanOrEqual(0);
  expect(right).toBeLessThanOrEqual(390);
  expect(over, '字被切到').toBeLessThanOrEqual(1);
}
/** 用深蹲的影片（沒有排球）練「舉球高度」 */
async function setWithoutBall(page: Page): Promise<void> {
  await openFile(page, SQUAT);
  await page.tap('#btn-primary');
  await waitState(page, 'running');
}

test('舉球高度：一直沒看到球 → 畫面上會說怎麼辦，不是只顯示 0 次；字沒有被切到', async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseURL!);
  await pickAction(page, 'vb_set_height');
  await setWithoutBall(page);
  await seeCue(page, '看不到球：手機放穩，球留在畫面裡');
  await page.evaluate(() => document.getElementById('btn-skeleton')!.click()); // 開「只看骨架」：原因不一樣
  await seeCue(page, '看不到球：開著「只看骨架」時常常看不到');
});

test('舉球高度：看球的模型下載不到 → 不會叫人把手機放穩；照提示關掉再開，就會重新載入', async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  let down = true;
  await page.context().route(/efficientdet_lite0\.tflite/, (r) => (down ? r.abort() : r.continue()));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseURL!);
  await pickAction(page, 'vb_set_height');
  await setWithoutBall(page);
  await seeCue(page, '看球的功能沒有載入：請關閉影片，再開一次');
  down = false;
  await leaveLive(page);
  await setWithoutBall(page);
  await seeCue(page, '看不到球：手機放穩');
});

test('手機轉向：鏡頭畫面的寬高對調後，畫布跟著變、不變形，重新對位', async ({ page, baseURL, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright 的 WebKit 不會更新 canvas 串流的尺寸，無法模擬');
  await page.addInitScript(() => {
    const cv = document.createElement('canvas'); cv.width = 480; cv.height = 640;
    (window as unknown as { __rotate: () => void }).__rotate = () => { [cv.width, cv.height] = [cv.height, cv.width]; };
    const g = cv.getContext('2d')!; let n = 0;
    setInterval(() => { g.fillStyle = `hsl(${n++ % 360} 40% 70%)`; g.fillRect(0, 0, cv.width, cv.height); }, 33);
    navigator.mediaDevices.getUserMedia = async () => cv.captureStream(30);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseURL!);
  await openCamera(page);
  await waitState(page, 'align');
  const ratio = () => page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('#canvas')!; return +(c.width / c.height).toFixed(2); });
  await expect.poll(ratio, { timeout: 20_000 }).toBe(0.75);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => (window as unknown as { __rotate: () => void }).__rotate());
  await expect.poll(ratio, { timeout: 20_000 }).toBe(1.33);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('#canvas')!).objectFit)).toBe('contain');
});

test('看片段時存影片：先看得到說明和預覽；關掉就不存', async ({ page, baseURL, browserName }) => {
  test.skip(linuxWebkit(browserName), '沒有錄影功能');
  await fakeCamera(page, V(SQUAT), baseURL!);
  await page.goto(baseURL!);
  await openFile(page, SQUAT);
  await page.tap('#btn-detail');
  await page.tap('#btn-primary');
  await page.waitForFunction(() => document.querySelectorAll('#clip-pick optgroup option').length >= 1, null, { timeout: 90_000 });
  await expect(page.locator('#an-save')).toBeHidden(); // 還沒選片段：沒有東西可以存
  await page.evaluate(() => { const s = document.querySelector<HTMLSelectElement>('#clip-pick')!; s.value = s.querySelector<HTMLOptionElement>('optgroup option')!.value; s.dispatchEvent(new Event('change')); });
  let downloads = 0; page.on('download', () => downloads++);
  await page.tap('#an-save'); // 直接在片段下面，不用再打開「工具」
  await expect(page.locator('#vd-who')).toContainText('App 不會上傳');
  await expect(page.locator('#video-dialog')).toContainText('想存整組'); // 沒開「錄下整組」時告訴他去哪裡開
  await expect(page.locator('#vd-save')).toBeEnabled({ timeout: 30_000 });
  await page.tap('#vd-close');
  await expect(page.locator('#video-dialog')).toBeHidden();
  await expect(page.locator('#video-dialog > *'), '關掉就清空，不留影片').toHaveCount(0); // 瀏覽器晚一點點才送 close 事件，要等
  expect(downloads).toBe(0);
});
