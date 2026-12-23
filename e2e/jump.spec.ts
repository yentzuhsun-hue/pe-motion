// 原地跳高：從選動作到結果頁走一次，畫面和語音都要有公分；改身高，公分跟著變；身高不會留在儲存空間。
// 畫面是陸軍示範影片裡的真人（一位成人）。影片裡是跳完才站直，所以把那兩段倒著播、放慢一半，變成「站直 → 跳 → 落地」。
// 放慢是因為不用顯示卡時每秒只分析幾張；高度看的是位置，不受快慢影響。這裡驗的是「整條路走得通」，不是公分準不準（AUDIT.md 第 44 節）。
import type { Page } from '@playwright/test';
import { expect, hasVideo, openCamera, pickAction, shotDir, tapProblems, test, text, V, waitState } from './helpers';

const CLIP = 'army_squat_jump.webm';

/** 假鏡頭：先把兩段的畫面抓成圖，再倒著畫 */
async function reversedCamera(page: Page, base: string): Promise<void> {
  const url = new URL('__cam__.webm', base).href;
  await page.route('**/__cam__.webm', (r) => r.fulfill({ path: V(CLIP), contentType: 'video/webm' }));
  await page.addInitScript((src) => {
    const w = window as unknown as { __said: string[]; __ready: boolean };
    w.__said = [];
    speechSynthesis.speak = (u) => { w.__said.push(u.text); };
    MediaDevices.prototype.getUserMedia = async () => {
      const v = document.createElement('video');
      v.src = URL.createObjectURL(await (await fetch(src)).blob()); v.muted = true;
      await new Promise((ok) => v.addEventListener('loadeddata', ok, { once: true }));
      const W = 640, H = 360, shots: ImageBitmap[] = [];
      for (const [from, to] of [[17.5, 23.2], [28.0, 33.7]]) for (let t = to; t >= from; t -= 1 / 15) {
        v.currentTime = t;
        await new Promise((ok) => v.addEventListener('seeked', ok, { once: true }));
        shots.push(await createImageBitmap(v, { resizeWidth: W, resizeHeight: H }));
      }
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const g = cv.getContext('2d')!, t0 = performance.now();
      const tick = () => { g.drawImage(shots[Math.floor((performance.now() - t0) / (1000 / 7.5)) % shots.length], 0, 0); requestAnimationFrame(tick); };
      tick(); w.__ready = true;
      return cv.captureStream(30);
    };
    MediaDevices.prototype.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'fake', label: '測試影片', groupId: '' } as MediaDeviceInfo];
  }, url);
}
/** 身高的三個數字要整個看得到（數字框自己會把放不下的字切掉，畫面上量不出來，所以比字寬和框寬） */
const cutOff = (page: Page, sel: string) => page.locator(sel).evaluate((i) => {
  const el = i as HTMLInputElement, st = getComputedStyle(el), g = document.createElement('canvas').getContext('2d')!;
  g.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
  return g.measureText('220').width > el.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
});
const cm = (s: string) => Number(/約 (\d+) 公分/.exec(s.replace(/\s+/g, ' '))?.[1] ?? NaN);

test('原地跳高：填身高 → 跳 → 畫面和語音說幾公分 → 結果頁有最高；改身高，公分跟著變', async ({ page, baseURL, browserName }) => {
  test.skip(!hasVideo(CLIP) || browserName !== 'chrome' && browserName !== 'chromium', '沒有測試影片，或不是 Chrome');
  await page.setViewportSize({ width: 390, height: 844 });
  await reversedCamera(page, baseURL!);
  await page.goto(baseURL!);
  await pickAction(page, 'squat');
  await expect(page.locator('#body-field'), '別的動作不問身高').toBeHidden();
  await pickAction(page, 'vertical_jump');
  await expect(page.locator('#body-field')).toBeVisible();
  await page.fill('#body-cm', '175'); await page.locator('#body-cm').blur();
  await page.locator('#body-field').scrollIntoViewIfNeeded();
  expect(await tapProblems(page)).toEqual([]);
  expect(await cutOff(page, '#body-cm'), '設定頁的身高被切掉').toBe(false);
  await page.screenshot({ path: `${shotDir(browserName)}/jump-setup.jpg`, quality: 80 });
  await openCamera(page);
  await page.waitForFunction(() => (window as unknown as { __ready: boolean }).__ready, null, { timeout: 90_000 });
  await page.waitForFunction(() => /按「開始」/.test(document.getElementById('align-status')!.textContent ?? ''), null, { timeout: 90_000 });
  await page.click('#btn-primary');
  await waitState(page, 'running');
  await expect(page.locator('#rep-num')).toBeVisible({ timeout: 90_000 });
  const first = cm(await text(page, 'rep-num'));
  // 規則測試裡這兩下是 0.20、0.183 個身高 → 35、32 公分；瀏覽器裡每秒張數少，放寬到 ±4
  expect(first).toBeGreaterThanOrEqual(28); expect(first).toBeLessThanOrEqual(39);
  expect((await page.evaluate(() => (window as unknown as { __said: string[] }).__said)).some((s) => s.startsWith(`約 ${first} 公分`)), '語音要唸公分').toBe(true);
  for (const [w, h, n] of [[390, 844, 'phone'], [844, 390, 'landscape'], [820, 1180, 'tablet'], [1366, 768, 'desktop']] as const) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(250);
    await page.screenshot({ path: `${shotDir(browserName)}/jump-live-${n}.jpg`, quality: 80 });
    // 公分要整個在計數卡裡面：左右離卡片邊至少 4，上下不超出（手機直拿時計數區沒有外框，上緣貼著是正常的）。下一次跳完可能剛好換掉，看不到時不算
    expect(await page.evaluate(() => {
      const num = document.getElementById('rep-num')!, v = num.querySelector('.rn-v'); if (!v || num.classList.contains('hidden')) return [];
      const q = v.getBoundingClientRect(), c = document.querySelector('.count')!.getBoundingClientRect();
      return ([['左', q.left - c.left, 4], ['右', c.right - q.right, 4], ['上', q.top - c.top, 0], ['下', c.bottom - q.bottom, 0]] as const).filter(([, d, min]) => d < min);
    }), `${n}：公分超出計數卡`).toEqual([]);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => Number(document.getElementById('reps')!.textContent) >= 2 || document.body.dataset.state !== 'running', null, { timeout: 90_000 });
  if (await page.evaluate(() => document.body.dataset.state) === 'running') { await page.click('#btn-primary'); await page.click('#btn-end'); }
  await expect(page.locator('#result')).toBeVisible();
  const best = cm(await text(page, 'res-reps-title'));
  expect(best).toBeGreaterThanOrEqual(first);
  expect(await text(page, 'res-body-note')).toContain('175 公分');
  expect(await cutOff(page, '#res-body .body-cm'), '結果頁的身高被切掉').toBe(false);
  await page.locator('#res-body').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shotDir(browserName)}/jump-result.jpg`, quality: 80 });
  // 結果頁改身高：馬上重算
  await page.fill('#res-body .body-cm', '200'); await page.locator('#res-body .body-cm').blur();
  await expect.poll(async () => cm(await text(page, 'res-reps-title'))).toBeGreaterThan(best + 2);
  expect(await tapProblems(page, '#result')).toEqual([]);
  // 身高不留在這台裝置上
  const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  expect(kept).not.toMatch(/bodyCm|body-cm|"175"|:175\b|:200\b/);
});
