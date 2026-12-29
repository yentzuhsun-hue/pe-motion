// 驗收：標準示範（電腦畫的動畫）——「怎麼做」裡會動、可以暫停、換角度、慢動作；動作比較不用老師錄就有參考、不擠小影像區。
// 動畫合不合系統的規則在 src/ui/stdDemo.test.ts。模擬瀏覽器，不是實機。
import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, hasVideo, noOverflow, openFile, shotDir, test, text, toSetup, waitState } from './helpers';

const SQUAT = 'squat_demo_side.webm';
/** 畫布現在的樣子（縮小成一串數字比對有沒有在動） */
const look = (page: Page, sel: string) => page.evaluate((s) => {
  const cv = document.querySelector<HTMLCanvasElement>(s)!, t = document.createElement('canvas');
  t.width = 48; t.height = 48;
  const g = t.getContext('2d')!; g.drawImage(cv, 0, 0, 48, 48);
  return [...g.getImageData(0, 0, 48, 48).data].filter((_, i) => i % 4 === 0).join(',');
}, sel);
/** 畫布上有幾種明顯不同的深淺（空白的畫布只有一種） */
const tones = async (page: Page, sel: string) => new Set((await look(page, sel)).split(',').map((v) => Math.round(Number(v) / 40))).size;

test('怎麼做：標準示範會動、能暫停、換角度、慢動作，關掉就停', async ({ page, baseURL, browserName }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(baseURL!);
  await toSetup(page);
  await page.click('#btn-howto');
  const dlg = page.locator('#howto-dialog');
  await expect(dlg.locator('.howto-std')).toBeVisible();
  await expect(dlg.locator('.howto-std')).toContainText('不是真人');
  expect(await tones(page, '#std-canvas')).toBeGreaterThan(1);
  const a = await look(page, '#std-canvas');
  await expect.poll(() => look(page, '#std-canvas'), { timeout: 10_000 }).not.toBe(a);
  await expect.poll(() => text(page, 'std-phase'), { timeout: 10_000 }).toBe('最低點');
  await dlg.locator('#std-play').click();
  await expect(dlg.locator('#std-play')).toHaveText('播放');
  const b = await look(page, '#std-canvas');
  await page.waitForTimeout(400);
  expect(await look(page, '#std-canvas')).toBe(b);
  await dlg.getByRole('radio', { name: '側面' }).click();
  expect(await look(page, '#std-canvas')).not.toBe(b);
  await dlg.locator('#std-slow').click();
  await expect(dlg.locator('#std-slow')).toHaveAttribute('aria-pressed', 'false');
  for (const h of await dlg.locator('.std-ctl button').evaluateAll((e) => e.map((x) => x.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44);
  await noOverflow(page);
  mkdirSync(shotDir(browserName), { recursive: true });
  await page.screenshot({ path: `${shotDir(browserName)}/std-demo-howto-phone.png` });
  await dlg.locator('#howto-close').click();
  await expect(dlg).toBeHidden();
});

test('怎麼做：轉體的動作有「從上面看」的小圖，先寫髖部、再寫肩膀；不擋到人、不把人縮小', async ({ page, baseURL }) => {
  for (const [width, height] of [[375, 812], [1366, 768]]) {
    await page.setViewportSize({ width, height });
    await page.goto(baseURL!);
    await page.locator('#home-actions [data-quick=bs_pitch]').click();
    await page.locator('#setup-page').waitFor();
    await page.click('#btn-howto');
    await expect(page.locator('#std-top')).toBeVisible();
    // 播一輪，記下寫過的字
    await page.evaluate(() => { const w = window as unknown as { said: string[] }, el = document.querySelector('#std-turn')!; w.said = []; new MutationObserver(() => { const t = el.textContent!; if (t && w.said.at(-1) !== t) w.said.push(t); }).observe(el, { childList: true, characterData: true, subtree: true }); });
    await expect.poll(() => page.evaluate(() => (window as unknown as { said: string[] }).said.join('、')), { timeout: 25_000 }).toContain('髖部先轉、肩膀跟上');
    await expect(page.locator('#std-twist')).toHaveText(/^差 \d+ 度$/);
    const m = await page.evaluate(() => {
      const box = (q: string) => { const r = document.querySelector(q)!.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width }; };
      const c = box('#std-canvas'), t = box('.std-top'), p = document.querySelector<HTMLElement>('.std-top')!, stage = box('.std-stage');
      p.style.display = 'none'; const alone = box('#std-canvas').w; p.style.display = '';
      return { c, t, stage, alone, small: [...p.querySelectorAll('small, i, b, em')].filter((e) => parseFloat(getComputedStyle(e).fontSize) < 13).length, cut: p.scrollWidth > p.clientWidth + 1 || [...p.querySelectorAll<HTMLElement>('small, span, b')].some((e) => e.getBoundingClientRect().height > 30 || e.getBoundingClientRect().right > stage.r) };
    });
    expect(m.c.r <= m.t.l + 1 || m.c.b <= m.t.t + 1, `${width}：小圖碰到人`).toBe(true);
    expect(m.t.r <= m.stage.r + 1 && m.t.b <= m.stage.b + 1, `${width}：小圖跑出去`).toBe(true);
    expect(Math.abs(m.c.w - m.alone), `${width}：人被縮小`).toBeLessThan(1);
    expect(m.small).toBe(0); expect(m.cut).toBe(false);
    await noOverflow(page);
  }
  // 沒有轉體的動作不放
  await page.goto(baseURL!); await page.locator('#home-actions [data-quick=squat]').click(); await page.locator('#setup-page').waitFor(); await page.click('#btn-howto');
  await expect(page.locator('#std-canvas')).toBeVisible(); await expect(page.locator('#std-top')).toHaveCount(0);
});

test('怎麼做：關節角度打開才列，跟著動畫變，畫面不變小', async ({ page, baseURL, browserName }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(baseURL!);
  await toSetup(page);
  await page.click('#btn-howto');
  const box = page.locator('#std-joints'), size = () => page.locator('#std-canvas').evaluate((c) => { const r = c.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
  await expect(page.locator('#std-canvas')).toBeVisible();
  await expect(box.locator('table')).toHaveCount(0);
  const before = await size();
  await box.locator('summary').click();
  await expect(box.locator('tbody tr')).toHaveCount(7);
  await expect(box).not.toContainText('腕');
  expect(await size()).toEqual(before);
  expect(await box.locator('summary').evaluate((e) => e.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  // 深蹲：膝的度數會跟著變，蹲下去到 100 度以內
  const knee = async () => Number(/(\d+)°/.exec(await box.locator('tbody tr', { hasText: '膝' }).locator('td').first().innerText())?.[1]);
  await expect.poll(knee, { timeout: 15_000, intervals: [60] }).toBeLessThanOrEqual(100);
  await expect.poll(knee, { timeout: 15_000, intervals: [60] }).toBeGreaterThanOrEqual(165);
  await noOverflow(page);
  mkdirSync(shotDir(browserName), { recursive: true });
  await box.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shotDir(browserName)}/std-demo-joints-phone.png` });
  await box.locator('summary').click();
  await expect(box.locator('table')).toBeHidden();
});

test('怎麼做：系統設定「減少動態效果」時先停在關鍵姿勢，按了才播', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(baseURL!);
  await toSetup(page);
  await page.click('#btn-howto');
  await expect(page.locator('#std-play')).toHaveText('播放');
  await expect(page.locator('#std-phase')).toHaveText('最低點');
  const a = await look(page, '#std-canvas');
  await page.waitForTimeout(500);
  expect(await look(page, '#std-canvas')).toBe(a);
  await page.click('#std-play');
  await expect.poll(() => look(page, '#std-canvas'), { timeout: 10_000 }).not.toBe(a);
});

test('動作比較：沒有老師示範也有參考，自己重複播、不擠影像；看學生片段時並排、數值不並列', async ({ page, baseURL, browserName }) => {
  test.skip(!hasVideo(SQUAT), '沒有測試影片');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseURL!);
  await toSetup(page, '#go-compare');
  await openFile(page, SQUAT);
  await expect(page.locator('#ref-pick')).toHaveValue('-1');
  await expect(page.locator('#transport')).toBeHidden(); // 不佔影像的位置
  // 現在做到哪個姿勢：用一般文字寫在示範下面（畫在畫布上，手機會縮到讀不到），畫布有留位置給它
  await expect(page.locator('#ref-phase')).toHaveText(/./);
  const cap = await page.evaluate(() => { const r = (s: string) => document.querySelector(s)!.getBoundingClientRect(), p = document.querySelector('#ref-phase')!; return { px: parseFloat(getComputedStyle(p).fontSize), room: r('#ref').bottom - r('#ref-canvas').bottom, over: r('#ref-canvas').bottom - r('#ref-phase').top }; });
  expect(cap.px).toBeGreaterThanOrEqual(14);
  expect(cap.room).toBeGreaterThanOrEqual(12);
  expect(cap.over).toBeLessThanOrEqual(6); // 只疊到畫布最下面的留白
  const a = await look(page, '#ref-canvas');
  await expect.poll(() => look(page, '#ref-canvas'), { timeout: 10_000 }).not.toBe(a);
  await page.click('#ref-loop');
  await expect(page.locator('#ref-loop')).toHaveAttribute('aria-label', '播放標準示範');
  const b = await look(page, '#ref-canvas');
  await page.waitForTimeout(400);
  expect(await look(page, '#ref-canvas')).toBe(b);
  // 影片不是自拍鏡頭：示範不翻轉，和影片裡的人面向同一邊
  await page.click('#ref-loop');
  await expect(page.locator('#ref-mirror')).toHaveAttribute('aria-pressed', 'false');
  mkdirSync(shotDir(browserName), { recursive: true });
  await page.screenshot({ path: `${shotDir(browserName)}/std-demo-compare-live.png` });

  await page.click('#btn-primary');
  await page.waitForFunction(() => document.querySelectorAll('#clip-pick optgroup[label=這位同學] option').length >= 1, null, { timeout: 90_000 });
  await page.click('#btn-primary');
  await waitState(page, 'paused');
  const id = await page.locator('#clip-pick optgroup[label=這位同學] option').first().getAttribute('value');
  await page.selectOption('#clip-pick', id!);
  await expect(page.locator('#transport')).toBeVisible();
  await expect(page.locator('#ref-loop')).toBeHidden();
  await expect(page.locator('#an-warn')).toBeHidden(); // 不多佔一列
  await page.evaluate(() => { const s = document.querySelector<HTMLInputElement>('#an-seek')!; s.value = '0'; s.dispatchEvent(new Event('input')); });
  expect(((await text(page, 'an-values')).match(/\d+°/g) ?? []).length).toBeLessThanOrEqual(1); // 只有這一次的數值
  await page.screenshot({ path: `${shotDir(browserName)}/std-demo-compare-clip.png` });
  // 工具 → 全身關節角度：只列這一次的（標準示範的度數不並列）；曲線可以選任何一個關節
  await page.click('#an-more');
  await page.locator('.an-joints summary').click();
  await expect(page.locator('#an-joints tbody tr')).toHaveCount(7);
  await expect(page.locator('#an-joints')).not.toContainText('｜');
  expect(((await text(page, 'an-joints')).match(/\d+°/g) ?? []).length).toBeGreaterThanOrEqual(6);
  await page.selectOption('#an-metric', 'joint:left_knee');
  await page.locator('.an-joints').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shotDir(browserName)}/std-demo-compare-joints.png` });
  await noOverflow(page);
  await page.locator('.an-joints summary').click();
  await page.click('#an-more');
  await noOverflow(page);
  // 選「不要參考」：不會自己跑回來
  await page.selectOption('#ref-pick', '');
  await page.selectOption('#clip-pick', ''); // 手機上「即時畫面」在選單裡
  await expect(page.locator('#ref-pick')).toHaveValue('');
  await expect(page.locator('#ref')).toHaveClass(/empty/);
});
