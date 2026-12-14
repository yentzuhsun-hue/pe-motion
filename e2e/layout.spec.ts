// 驗收：各種 CSS viewport 的版面。首頁、練習設定、對位、進行中、暫停、教師數據、動作比較、各頁：按得到（≥44×44、在畫面內、沒被蓋住）、
// 即時分析不捲動、影像沒變形、手機直放影像區夠大，並存截圖。
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { expect, fakeCamera, hasVideo, noOverflow, openFile, shotDir, tapProblems, test, toHome, toSetup, V, VIEWPORTS, waitState } from './helpers';

const CAM = 'cdc_half_squat.webm', FILE = 'kb_goblet_squat.webm';
test.skip(() => !hasVideo(CAM) || !hasVideo(FILE), '沒有測試影片');

// 報告要在「有資料」時檢查：真的跑過一組的紀錄（e2e/make-report.mjs），複製成 8 位同學、兩個班
const seeded = Object.entries(JSON.parse(readFileSync('e2e/fixtures/report.json', 'utf8')) as Record<string, string>).map(([k, v]) => {
  const d = JSON.parse(v) as { at: number; students?: { label: string }[] };
  if (d.students) { d.at = Date.now(); d.students = Array.from({ length: 8 }, (_, i) => ({ ...structuredClone(d.students![0]), label: `${i < 4 ? 701 : 702}班 ${(i % 4) + 11}號` })); }
  return [k, JSON.stringify(d)] as const;
});

for (const [kind, w, h] of VIEWPORTS) {
  test(`${kind} ${w}×${h}`, async ({ page, baseURL, browserName }) => {
    const shot = (n: string) => page.screenshot({ path: `${shotDir(browserName)}/${w}x${h}-${n}.jpg`, type: 'jpeg', quality: 72 });
    const check = async (where: string) => { await noOverflow(page); expect(await tapProblems(page), where).toEqual([]); };
    await page.setViewportSize({ width: w, height: h });
    await page.addInitScript((kv) => { for (const [k, v] of kv) sessionStorage.setItem(k, v); }, seeded);
    await fakeCamera(page, V(CAM), baseURL!);
    await page.goto(baseURL!);
    expect(await page.evaluate(() => (window as unknown as { __gum?: number }).__gum ?? 0), '還沒按就開了相機').toBe(0);
    await check('首頁'); await shot('1-home');
    await toSetup(page);
    await check('練習設定'); await shot('1b-setup');

    await page.click('#btn-open');
    await waitState(page, 'align');
    await page.waitForTimeout(800);
    await check('對位'); await shot('2-align');
    // 即時分析時沒有下方導覽
    await expect(page.locator('#tabbar')).toBeHidden();

    await openFile(page, FILE);
    await page.click('#btn-primary');
    await waitState(page, 'running');
    await page.waitForTimeout(2500);
    await check('進行中'); await shot('3-running');
    // 影像等比：畫布的內容比例 = 影片比例，而且用 contain 縮放（骨架與影像在同一張畫布上）
    const g = await page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('#canvas')!, v = document.querySelector<HTMLVideoElement>('#video')!, s = getComputedStyle(c), st = c.parentElement!.getBoundingClientRect(); return { cv: c.width / c.height, vv: v.videoWidth / v.videoHeight, fit: s.objectFit, share: st.height / innerHeight, w: st.width / innerWidth }; });
    expect(g.cv).toBeCloseTo(g.vv, 2);
    expect(g.fit).toBe('contain');
    expect(g.share * g.w, '影像區至少佔畫面三成').toBeGreaterThan(0.3);
    // 一般手機直放（高 ≥ 700）：影像區至少佔畫面高度 65%（改版要求 65–75%）
    if (kind === 'phone' && h > w && h >= 700) expect(g.share, '手機直放影像區高度').toBeGreaterThanOrEqual(0.65);

    await page.click('#btn-primary'); // 暫停
    await waitState(page, 'paused');
    await check('暫停'); await shot('4-paused');
    await page.click('#btn-detail'); // 一下切到教師數據
    await page.waitForTimeout(400);
    await check('教師模式'); await shot('4b-teacher');
    if (await page.locator('#detail-close').isVisible()) await page.click('#detail-close');

    // 動作比較：首頁的入口（停相機 → 首頁 → 動作比較 → 用影片）
    await toSetup(page, '#go-compare');
    await openFile(page, FILE);
    await page.waitForTimeout(400);
    await check('比較模式'); await shot('5-compare');
    await toHome(page);

    for (const [btn, dlg, n] of [['#btn-settings', '#settings-dialog', '6-settings'], ['#btn-report', '#report-dialog', '7-report'], ['#btn-help', '#help-dialog', '8-help'], ['#btn-action', '#picker-dialog', '9-picker']]) {
      if (btn === '#btn-action') await toSetup(page);
      await page.click(btn);
      await page.waitForTimeout(250);
      const o = await page.evaluate((s) => { const d = document.querySelector<HTMLElement>(s)!, r = d.getBoundingClientRect(); return { over: d.scrollWidth - d.clientWidth, page: d.classList.contains('page'), l: r.left, r: innerWidth - r.right, b: innerHeight - r.bottom, t: r.top }; }, dlg);
      expect(o.over, `${dlg} 內容超出寬度`).toBeLessThanOrEqual(1);
      // 整頁的畫面跟著頁面上下捲：只看左右
      expect(o.page ? Math.min(o.l, o.r) : Math.min(o.l, o.r, o.t, o.b), `${dlg} 超出畫面`).toBeGreaterThanOrEqual(-0.5);
      await noOverflow(page);
      expect(await tapProblems(page, dlg), dlg).toEqual([]);
      await shot(n);
      if (dlg === '#report-dialog') {
        expect(await page.locator('table.students tbody tr').count()).toBe(8);
        // 寬表格要在自己的框裡左右捲，捲到底時最後一欄看得到，不會把畫面撐開
        const t = await page.evaluate(() => { const w = document.querySelector('table.students')!.parentElement!; w.scrollIntoView({ block: 'center' }); w.scrollLeft = 9999; const l = w.querySelector('th:last-child')!.getBoundingClientRect(), b = w.getBoundingClientRect(); return { end: l.right - b.right, inside: b.right - innerWidth }; });
        expect(t.end, '最後一欄').toBeLessThanOrEqual(1); expect(t.inside).toBeLessThanOrEqual(0);
        await shot('7b-report-table');
      }
      await page.keyboard.press('Escape');
    }
  });
}
