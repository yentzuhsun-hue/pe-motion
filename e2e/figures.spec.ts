// 驗收（模擬手機 375×812 與 320×568，不是實機）：全部 27 個動作的「怎麼做」——
// 關鍵姿勢圖都畫得出來、不撐破畫面；圖上的度數字在手機上至少約 10 像素高、互相不重疊；
// 點一下圖放大成整排寬（度數跟著變大），再點一次縮回。
// 圖上的姿勢和度數是不是「對的」由 src/ui/howToPoses.test.ts 用系統的量法檢查；這裡只看排版和看不看得清楚。
import { expect, noOverflow, test, toSetup } from './helpers';

const SIZES: [number, number][] = [[375, 812], [320, 568]];

for (const [w, h] of SIZES) {
  test(`怎麼做的示意圖：全部動作 ${w}×${h}`, async ({ page, baseURL }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: w, height: h });
    await page.goto(baseURL!);
    await toSetup(page);
    const ids = await page.evaluate(async () => {
      await (document.getElementById('btn-action') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 200));
      const list = [...document.querySelectorAll<HTMLElement>('.a-card[data-id]')].map((e) => e.dataset.id!);
      (document.querySelector('dialog[open]') as HTMLDialogElement | null)?.close();
      return [...new Set(list)];
    });
    expect(ids.length).toBe(27);
    const problems: string[] = [];
    for (const id of ids) {
      await page.click('#btn-action');
      await page.locator(`.a-card[data-id="${id}"]`).first().click();
      await page.waitForFunction(() => document.body.dataset.screen === 'setup');
      await page.click('#btn-howto');
      const dlg = page.locator('#howto-dialog');
      await expect(dlg).toBeVisible();
      await noOverflow(page);
      await dlg.locator('#howto-why').click(); // 細部講解平常收著
      const r = await page.evaluate(() => {
        const d = document.getElementById('howto-dialog')!;
        const tags = [...d.querySelectorAll('.pf-arc-t')].map((t) => t.getBoundingClientRect());
        const small = tags.filter((t) => t.height < 10).map((t) => +t.height.toFixed(1));
        let overlap = 0;
        for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) {
          const a = tags[i], b = tags[j];
          if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) overlap++;
        }
        const wide = [...d.querySelectorAll('.pose-svg')].filter((s) => s.getBoundingClientRect().right > innerWidth + 1).length;
        // 細部講解：每一步都有做法和原因，參考資料打開也不能撐破
        const li = [...d.querySelectorAll('.howto-steps > li')], bare = li.filter((x) => !x.querySelector('.st-more') || !x.querySelector('.st-why')).length;
        const det = [...d.querySelectorAll('details')]; det.forEach((x) => { x.open = true; });
        const out = [...d.querySelectorAll('.howto-steps *, .howto-mistakes *, .howto-src *')].filter((x) => x.getBoundingClientRect().right > innerWidth + 1).length;
        det.forEach((x) => { x.open = false; });
        return { cards: d.querySelectorAll('.pose-card').length, tags: tags.length, small, overlap, wide, steps: li.length, bare, out };
      });
      if (!r.cards) problems.push(`${id}：沒有示意圖`);
      if (r.steps < 3 || r.bare) problems.push(`${id}：${r.steps} 步裡有 ${r.bare} 步沒有細部講解`);
      if (r.out) problems.push(`${id}：細部講解有 ${r.out} 處超出畫面`);
      if (r.small.length) problems.push(`${id}：度數字太小 ${r.small.join('、')} 像素`);
      if (r.overlap) problems.push(`${id}：${r.overlap} 組度數標籤重疊`);
      if (r.wide) problems.push(`${id}：${r.wide} 張圖超出畫面`);
      // 點第一張圖：放大成整排寬，度數變大；再點一次縮回
      const zoom = dlg.locator('.pose-zoom').first();
      const before = (await zoom.boundingBox())!.width;
      await zoom.click();
      await expect(zoom).toHaveAttribute('aria-expanded', 'true');
      const after = (await zoom.boundingBox())!.width;
      if (!(after > before + 20 || after >= w - 60)) problems.push(`${id}：點圖沒有放大（${Math.round(before)} → ${Math.round(after)}）`);
      await noOverflow(page);
      await zoom.click();
      await expect(zoom).toHaveAttribute('aria-expanded', 'false');
      await page.click('#howto-close');
      await expect(dlg).toBeHidden();
    }
    expect(problems).toEqual([]);
  });
}
