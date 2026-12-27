// 驗收：不用影片、不開鏡頭的畫面，12 種 CSS viewport 都檢查（CI 也跑，截圖上傳成 artifact）。
// 首頁、練習設定（站位圖、其他選項）、選動作、設定、說明、課堂紀錄（有資料）、課堂與資料：按得到（≥44×44、在畫面內、沒被蓋住）、不捲動、對話框不超出。
// 有影片時 layout.spec.ts 另外檢查對位、進行中、教師與比較模式。
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, noOverflow, openPage, screen, tapProblems, test, toSetup, VIEWPORTS } from './helpers';
import { PILL } from '../src/ui/pill';

const OUT = process.env.E2E_SHOTS ?? 'node_modules/.e2e-shots/static';
const seeded = Object.entries(JSON.parse(readFileSync('e2e/fixtures/report.json', 'utf8')) as Record<string, string>).map(([k, v]) => {
  const d = JSON.parse(v) as { at: number };
  if ('at' in d) d.at = Date.now();
  return [k, JSON.stringify(d)] as const;
});

for (const [kind, w, h] of VIEWPORTS) {
  test(`靜態畫面 ${kind} ${w}×${h}`, async ({ page, browserName }) => {
    const shot = (n: string) => page.screenshot({ path: `${OUT}/${browserName}-${w}x${h}-${n}.png` });
    await page.setViewportSize({ width: w, height: h });
    await page.addInitScript((kv) => { for (const [k, v] of kv) sessionStorage.setItem(k, v); }, seeded);
    await page.goto('./');
    // 首頁：標誌、標題、每個動作一張卡片、下方導覽
    await expect(page.locator('#home-title')).toHaveText('選擇動作');
    await expect(page.locator('#home-actions [data-quick]')).toHaveCount(28);
    await noOverflow(page);
    expect(await tapProblems(page), '首頁').toEqual([]);
    await shot('home');
    // 練習設定：動作、站位圖、誰在練習、組數次數；「開啟相機」黏在下面
    await toSetup(page);
    await expect(page.locator('#setup-fig .setup-fig')).toBeVisible();
    await noOverflow(page);
    expect(await tapProblems(page), '練習設定').toEqual([]);
    await shot('setup');
    await page.locator('details.more-settings summary').click();
    expect(await tapProblems(page), '練習設定（其他選項展開）').toEqual([]);
    await page.click('#btn-action'); await expect(page.locator('#picker-dialog')).toBeVisible();
    await checkPage(page, '#picker-dialog'); await shot('picker');
    await page.keyboard.press('Escape'); await expect(page.locator('#picker-dialog')).toBeHidden();
    for (const [btn, dlg, n] of [['#btn-settings', '#settings-dialog', 'settings'], ['#btn-help', '#help-dialog', 'help'], ['#btn-report', '#report-dialog', 'report'], ['#btn-class', '#class-dialog', 'class']] as const) {
      await openPage(page, btn);
      await expect(page.locator(dlg)).toBeVisible();
      await checkPage(page, dlg);
      await shot(n);
      await page.keyboard.press('Escape');
      await expect(page.locator(dlg)).toBeHidden();
      expect(await screen(page)).toBe(btn === '#btn-class' ? 'records' : 'home'); // 回到打開它的那一頁
    }
  });
}

// 選動作：清單有 28 個，打開時會捲到目前的動作。以前捲到標題列後面，卡片上緣被蓋住（橫放的手機最明顯）
test('選動作：打開時目前的動作整張看得到，換分類從第一個看起，標題在返回鍵旁邊', async ({ page }) => {
  await page.goto('./');
  await toSetup(page); await page.click('#btn-action');
  const all = await page.locator('#picker-dialog .a-card').evaluateAll((xs) => xs.map((x) => (x as HTMLElement).dataset.id!));
  expect(all.length).toBeGreaterThan(20);
  const bad: string[] = [];
  await page.keyboard.press('Escape');
  for (const id of [all[0], all[1], all[Math.floor(all.length / 2)], all[all.length - 1]]) {
    await page.click('#btn-action'); await page.locator(`#picker-dialog .a-card[data-id=${id}]`).click(); await expect(page.locator('#picker-dialog')).toBeHidden();
    for (const [width, height] of [[320, 568], [390, 844], [667, 375], [740, 360], [844, 390], [820, 1180], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      await page.click('#btn-action'); await expect(page.locator('#picker-dialog .a-card.current')).toHaveAttribute('data-id', id);
      const o = await page.evaluate(() => {
        const q = (s: string) => document.querySelector(`#picker-dialog ${s}`)!.getBoundingClientRect(), c = q('.a-card.current'), h = q('.dlg-head');
        return { top: c.top - h.bottom, bottom: innerHeight - c.bottom, title: q('h2').left - q('#pk-close').right };
      });
      if (o.top < 0) bad.push(`${id} ${width}×${height}：上緣在標題列後面 ${(-o.top).toFixed(0)} 點`);
      if (o.bottom < 0) bad.push(`${id} ${width}×${height}：下緣在畫面外 ${(-o.bottom).toFixed(0)} 點`);
      if (o.title > 40) bad.push(`${width}×${height}：標題離返回鍵 ${o.title.toFixed(0)} 點`);
      await page.keyboard.press('Escape'); await expect(page.locator('#picker-dialog')).toBeHidden();
    }
  }
  expect(bad).toEqual([]);
  // 捲到很下面再換分類、搜尋：都從第一個看起
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#btn-action');
  const first = () => page.evaluate(() => { const q = (s: string) => document.querySelector(`#picker-dialog ${s}`)!.getBoundingClientRect(); return q('.pk-sec').top - q('.dlg-head').bottom; });
  await page.evaluate(() => window.scrollTo(0, 99999)); expect(await first()).toBeLessThan(-300);
  await page.click('#picker-dialog .tab[data-tab="體能"]'); expect(await first(), '換分類').toBeGreaterThanOrEqual(0);
  await page.click('#picker-dialog .tab[data-tab="全部"]'); await page.evaluate(() => window.scrollTo(0, 99999));
  await page.fill('#pk-search', '側面'); expect(await first(), '搜尋').toBeGreaterThanOrEqual(0);
});

// 按鈕檢查（helpers.ts 的 tapProblems）自己也要測：抓得到太小、被蓋住、跑出畫面；比畫面高的卡片沒有被蓋住，不能誤報
test('按鈕檢查本身抓得到：太小、被蓋住（連上緣、下緣）、跑出畫面；比畫面高的卡片不誤報', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('./');
  await page.evaluate(() => {
    const box = document.createElement('div'); box.id = 'tap-self'; Object.assign(box.style, { position: 'relative', zIndex: '99', background: 'white' });
    const add = (tag: string, text: string, css: Partial<CSSStyleDeclaration>, to: HTMLElement = box) => { const e = document.createElement(tag); e.textContent = text; Object.assign(e.style, { boxSizing: 'border-box', margin: '0' }, css); to.append(e); return e; };
    // 黏在上面的標題列，和「選動作」一樣高
    add('div', '', { position: 'sticky', top: '0', height: '130px', background: 'gray', zIndex: '3' });
    const row = (text: string, css: Partial<CSSStyleDeclaration>) => { const r = add('div', '', { position: 'relative', margin: '20px 0' }); add('button', text, { display: 'block', width: '300px', ...css }, r); return r; };
    row('好的高卡片', { height: '300px' });
    row('太小的', { width: '60px', height: '30px' });
    add('div', '', { position: 'absolute', left: '0', top: '-4px', width: '300px', height: '14px', background: 'black' }, row('上緣被壓到', { height: '60px' }));
    add('div', '', { position: 'absolute', left: '0', bottom: '-4px', width: '300px', height: '14px', background: 'black' }, row('高卡片下緣被壓到', { height: '300px' }));
    add('div', '', { height: '600px' });
    add('button', '一半在畫面外', { position: 'fixed', right: '0', bottom: '-30px', width: '120px', height: '60px' });
    document.body.append(box); box.scrollIntoView();
  });
  const r = await tapProblems(page, '#tap-self');
  for (const w of ['太小 太小的', '被蓋住 上緣被壓到', '被蓋住 高卡片下緣被壓到', '超出畫面 一半在畫面外']) expect(r.some((x) => x.includes(w)), `沒抓到「${w}」：${r.join('、')}`).toBe(true);
  expect(r.filter((x) => x.includes('好的高卡片')), '誤報').toEqual([]);
});

// 即時分析最上面那一排：每種狀態 × 動作名稱 × 座號，任何一種都不能疊在一起（使用者回報：手機上「等待相機授權」蓋到「1號」）
test('即時分析上方：每種狀態、長的座號和動作名稱，手機到電腦都不重疊、座號看得完整', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => { document.body.dataset.screen = 'live'; });
  const texts = Object.values(PILL).map((p) => p[0]), who = [['', '1號'], ['', '35號'], ['101', '12號'], ['體育一甲', '35號'], ['', '小明的暱稱很長喔']], names = ['上籃', '單腳羅馬尼亞硬舉'];
  // 手機把字放大（系統設定）或字型比較寬時：字可以縮成「…」，但還是不能疊
  for (const zoom of [1, 1.35]) for (const [w, h] of [[320, 568], [344, 882], [360, 640], [360, 800], [375, 667], [390, 844], [411, 890], [430, 932], [568, 320], [667, 375], [844, 390], [768, 1024], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    const r = await page.evaluate(({ texts, who, names, zoom }) => {
      const out = new Set<string>(), $ = (i: string) => document.getElementById(i)!, top = document.querySelector('.live-top')!, lw = $('live-who'), pill = $('live-status');
      const shown = [$('live-action'), pill, ...[...top.children].filter((e) => !e.classList.contains('live-head'))].filter((e) => e.getClientRects().length);
      for (const e of [$('live-action'), pill, lw]) { e.style.fontSize = ''; if (zoom > 1) e.style.fontSize = `${parseFloat(getComputedStyle(e).fontSize) * zoom}px`; }
      for (const n of names) for (const [k, s] of who) for (const t of texts) {
        const at = `${n}/${k}${s}/${t}`, seat = document.createElement('span'); seat.textContent = s;
        $('live-action').textContent = n; pill.querySelector('span')!.textContent = t;
        if (k) { const c = document.createElement('small'); c.textContent = k; lw.replaceChildren(c, ' ', seat); } else lw.replaceChildren(s);
        const box = shown.map((e) => [e.id, e.getBoundingClientRect()] as const);
        box.forEach(([a, A], i) => {
          if (A.left < -0.5 || A.right > innerWidth + 0.5) out.add(`${a} 超出畫面 ${at}`);
          for (const [b, B] of box.slice(i + 1)) if (Math.min(A.right, B.right) - Math.max(A.left, B.left) > 0.5 && Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top) > 0.5) out.add(`${a} 和 ${b} 疊在一起 ${at}`);
        });
        if (zoom > 1) continue;
        const sp = pill.querySelector('span')!, el = k ? seat : lw;
        if (sp.scrollWidth > sp.clientWidth + 1) out.add(`狀態沒顯示完 ${at}`);
        if (/號$/.test(s) && (lw.scrollWidth > lw.clientWidth + 1 || el.getBoundingClientRect().right > $('btn-who').getBoundingClientRect().right)) out.add(`座號沒顯示完 ${at}`);
      }
      return { out: [...out].slice(0, 6), shown: shown.length };
    }, { texts, who, names, zoom });
    expect(r.shown, `${w}×${h} 有量到東西`).toBeGreaterThanOrEqual(5);
    expect(r.out, `${w}×${h} 字放大 ${zoom} 倍`).toEqual([]);
  }
});

/** 整頁或對話框：內容不超出寬度、不超出畫面、按鈕按得到 */
async function checkPage(page: Page, dlg: string): Promise<void> {
  await page.waitForTimeout(200);
  const o = await page.evaluate((s) => { const d = document.querySelector<HTMLElement>(s)!, r = d.getBoundingClientRect(); return { over: d.scrollWidth - d.clientWidth, side: Math.min(r.left, innerWidth - r.right), page: d.classList.contains('page'), edge: Math.min(r.left, r.top, innerWidth - r.right, innerHeight - r.bottom) }; }, dlg);
  expect(o.over, `${dlg} 內容超出寬度`).toBeLessThanOrEqual(1);
  // 整頁的畫面跟著頁面上下捲，只看左右；彈出的對話框四邊都不能超出
  expect(o.page ? o.side : o.edge, `${dlg} 超出畫面`).toBeGreaterThanOrEqual(-0.5);
  await noOverflow(page);
  expect(await tapProblems(page, dlg), dlg).toEqual([]);
}
