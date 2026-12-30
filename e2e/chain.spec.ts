// 動力鏈（慢動作分解）：從選動作到結果頁、重看走一次。
// 畫面是一位成人投球的慢動作（Pexels）：髖和肩幾乎一起轉過去、再慢慢轉回來，所以系統要說「髖和肩一起轉」，不能說做對了。
// 影片是手拿著拍的、會晃，對位時先停在同一格。
// 沒有「慢慢做髖 → 肩 → 手」的真人影片，做對時會不會說對還沒有驗證（AUDIT.md 第 70 節）。
import { expect, hasVideo, openCamera, pickAction, shotDir, stillsCamera, tapProblems, test, text, waitState } from './helpers';

const CLIP = 'pxs_bs_5182923.mp4';

test('動力鏈：髖和肩一起轉的真人影片 → 數到一下、說一起轉；結果頁列出順序，重看標出髖、肩', async ({ page, baseURL, browserName }) => {
  test.skip(!hasVideo(CLIP) || browserName !== 'chromium', '沒有測試影片，或不是 Chrome');
  await page.setViewportSize({ width: 390, height: 844 });
  await stillsCamera(page, baseURL!, CLIP, [[9.4, 9.4, 40], [2.9, 9.4]], 360, 640);
  await page.goto(baseURL!);
  await pickAction(page, 'kinetic_chain');
  await openCamera(page);
  await page.waitForFunction(() => (window as unknown as { __ready: boolean }).__ready, null, { timeout: 90_000 });
  await page.locator('#align-hand [data-hand=right]').click(); // 用到慣用手的動作要先選
  await page.waitForFunction(() => /按「開始」/.test(document.getElementById('align-status')!.textContent ?? ''), null, { timeout: 90_000 });
  await page.click('#btn-primary');
  await waitState(page, 'running');
  await expect(page.locator('#rep-num')).toBeVisible({ timeout: 120_000 });
  expect((await text(page, 'rep-num')).replace(/\s+/g, ' ')).toMatch(/^上一下 肩 (同時|早約 \d\.\d 秒)$/);
  for (const [w, h, n] of [[390, 844, 'phone'], [320, 568, 'small'], [844, 390, 'landscape'], [820, 1180, 'tablet'], [1366, 768, 'desktop']] as const) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(250);
    await page.screenshot({ path: `${shotDir(browserName)}/chain-live-${n}.jpg`, quality: 80 });
    // 上下差不到 1 點是四捨五入，看不出來（2026-12-30 在 320×568 看過截圖）
    expect(await page.evaluate(() => {
      const num = document.getElementById('rep-num')!, v = num.querySelector('.rn-v'); if (!v || num.classList.contains('hidden')) return [];
      const q = v.getBoundingClientRect(), c = document.querySelector('.count')!.getBoundingClientRect();
      return ([['左', q.left - c.left, 4], ['右', c.right - q.right, 4], ['上', q.top - c.top, -1], ['下', c.bottom - q.bottom, -1]] as const).filter(([, d, min]) => d < min);
    }), `${n}：超出計數卡`).toEqual([]);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#btn-primary'); await page.click('#btn-end');
  await expect(page.locator('#result')).toBeVisible();
  expect(await text(page, 'res-reps-title')).toBe('每一下的順序（約）');
  await expect(page.locator('#res-reps-chart .ch-list li').first()).toHaveAttribute('aria-label', /^第 1 下：肩(同時|早 \d\.\d 秒)、手/);
  // 字不能被切、不能疊在一起：真的那幾下，再換成三種最長的樣子（都沒看到、都晚、都先）
  for (const extra of [false, true]) {
    if (extra) await page.evaluate(() => {
      const li = document.querySelector('.ch-list li')!, ol = li.parentElement!;
      ol.replaceChildren(...[['沒看到', '沒看到', 0], ['晚 1.5 秒', '晚 0.2 秒', 1.5], ['早 0.3 秒', '晚 1.5 秒', 0]].map(([a, b, w], i) => { const x = li.cloneNode(true) as HTMLElement, g = x.querySelectorAll<HTMLElement>('.ch-gap'); g[0].style.setProperty('--w', String(w)); g[1].style.setProperty('--w', i === 2 ? '1.5' : '0.2'); g[0].firstElementChild!.textContent = String(a); g[1].firstElementChild!.textContent = String(b); x.firstElementChild!.textContent = String(i + 8); return x; }));
    });
    for (const [w, h] of [[320, 568], [390, 844], [667, 375], [820, 1180], [1366, 768]]) {
      await page.setViewportSize({ width: w, height: h });
      expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.ch-list li')].flatMap((li) => {
        const box = document.getElementById('res-reps')!.getBoundingClientRect(), xs = [...li.querySelectorAll<HTMLElement>('i, b, em')].map((e) => e.getBoundingClientRect());
        return [...xs.flatMap((r, i) => (i && r.left < xs[i - 1].right - 0.5 ? [`第 ${i} 個疊到前一個 ${(xs[i - 1].right - r.left).toFixed(1)}`] : [])), ...(xs.some((r) => r.right > box.right - 4) ? ['超出右邊'] : [])];
      })), `${w}×${h}`).toEqual([]);
      if (w !== 667) { await page.locator('#res-reps').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shotDir(browserName)}/chain-result-${extra ? 'long' : 'real'}-${w}.jpg`, quality: 80 }); }
    }
  }
  expect(await tapProblems(page, '#result')).toEqual([]);
  // 重看：時間軸標出量到的時刻
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#res-detail');
  await expect(page.locator('#clip-layer')).toBeVisible();
  await expect(page.locator('#an-feedback')).toContainText('髖和肩一起轉');
  await page.click('#an-more');
  await expect(page.locator('#an-chart')).toHaveAttribute('aria-label', /(髖轉.*肩轉|肩轉.*髖轉)/);
  await page.locator('#an-chart').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shotDir(browserName)}/chain-replay.jpg`, quality: 80 });
});
