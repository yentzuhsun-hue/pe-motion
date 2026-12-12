// 負責：瀏覽器測試共用——假鏡頭（測試影片）、打開到某個狀態、幾何檢查。
/// <reference types="node" />
import { existsSync } from 'node:fs';
import { expect, test as base, type Page } from '@playwright/test';
// @ts-expect-error 純 JS 模組，給一次性的截圖腳本共用
import { fakeCamera as fake, VIEWPORTS as VP } from './viewports.mjs';

/** 每個測試都收集頁面錯誤：有未處理的例外就算失敗；測試失敗時印出 console 方便查 */
export const test = base.extend<{ logs: string[] }>({
  logs: [async ({ page }, use, info) => {
    const logs: string[] = [], errors: string[] = [];
    page.on('console', (m) => { const t = m.text(); if (!/gl_context|landmark_projection|Graph successfully|OpenGL|XNNPACK/.test(t)) logs.push(`${m.type()} ${t.slice(0, 300)}`); });
    page.on('pageerror', (e) => errors.push(String(e.stack).slice(0, 600)));
    await use(logs);
    if (info.status !== info.expectedStatus || errors.length) console.log([...new Set([...errors, ...logs])].slice(0, 20).join('\n'));
    expect(errors, '頁面有未處理的錯誤').toEqual([]);
  }, { auto: true }],
});
export { expect };

export const VIEWPORTS = VP as ['phone' | 'tablet' | 'desktop', number, number][];
export const V = (n: string) => `dev/videos/${n}`;
/** E2E_NO_VIDEOS=1：假裝沒有測試影片（在本機模擬 CI：影片不進版本庫，CI 上本來就沒有） */
export const hasVideo = (n: string) => !process.env.E2E_NO_VIDEOS && existsSync(V(n));
export const fakeCamera = fake as (page: Page, file: string, base: string, o?: { deny?: number; canvas?: boolean }) => Promise<void>;

/** 截圖放哪：Chrome 的進版本庫（AUDIT.md 引用），WebKit 的只留在本機 */
export const shotDir = (browser: string) => (browser === 'webkit' ? 'node_modules/.e2e-shots/webkit' : 'docs/audit/after');
export const state = (page: Page) => page.evaluate(() => document.body.dataset.state);
export const waitState = (page: Page, s: string, timeout = 60_000) => page.waitForFunction((x) => document.body.dataset.state === x, s, { timeout });
export const text = (page: Page, id: string) => page.evaluate((i) => document.getElementById(i)?.textContent?.trim() ?? '', id);

/** 用影片檔走到「準備好了」（用到慣用手的動作會停在先選哪隻手） */
export async function openFile(page: Page, name: string): Promise<void> {
  await page.setInputFiles('#video-file', V(name));
  await waitState(page, 'align');
  await page.waitForFunction(() => /按「開始」|先選/.test(document.getElementById('align-status')!.textContent ?? ''), null, { timeout: 60_000 });
}

/** 手機直放時，其他操作鈕收在「更多」裡；要按它們之前先展開（其他尺寸「更多」不出現，什麼都不做）。回傳有沒有展開 */
export async function openMore(page: Page): Promise<boolean> {
  const more = page.locator('#btn-more');
  if (!(await more.isVisible()) || (await more.getAttribute('aria-expanded')) === 'true') return false;
  await more.click(); await expect(more).toHaveAttribute('aria-expanded', 'true'); return true;
}

/** 畫面上看得到、可以按的東西：太小、跑出畫面、被別的東西蓋住的清單 */
export async function tapProblems(page: Page, root = 'body'): Promise<string[]> {
  return page.evaluate((sel) => {
    const out: string[] = [];
    const vw = innerWidth, vh = innerHeight;
    const scope = document.querySelector(sel)!;
    for (const el of scope.querySelectorAll<HTMLElement>('button, select, summary, input:not([type=file]):not([type=radio]):not([type=checkbox]), .switch, .seg label')) {
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const name = el.id || el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 12) || el.tagName;
      if (r.width < 43.5 || r.height < 43.5) out.push(`太小 ${name} ${r.width.toFixed(0)}×${r.height.toFixed(0)}`);
      // 在可以捲動的面板或對話框裡，捲出去的不算
      let p = el.parentElement, scrolled = false;
      while (p && p !== document.body) { const o = getComputedStyle(p); if (/(auto|scroll)/.test(o.overflowY + o.overflowX)) { const q = p.getBoundingClientRect(); if (r.bottom > q.bottom + 1 || r.top < q.top - 1 || r.right > q.right + 1 || r.left < q.left - 1) scrolled = true; } p = p.parentElement; }
      if (scrolled) continue;
      const outside = (q: DOMRect) => q.left < -0.5 || q.top < -0.5 || q.right > vw + 0.5 || q.bottom > vh + 0.5;
      const coveredBy = (q: DOMRect) => { const top = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return top && !el.contains(top) && !top.contains(el) ? top : null; };
      let q = r;
      // 整頁可以上下捲（手機直向還沒開相機時）：在畫面外、或被黏在下面的操作區蓋住的，捲到畫面中間再看一次；捲過去還是看不到或被蓋住才算問題。
      // 左右超出不在這裡放過（整頁不該左右捲，noOverflow 另外檢查）。
      // body 的 overflow 會轉給整個視窗，所以捲的是 document.scrollingElement，不是 body（body.scrollTop 一直是 0）
      const se = document.scrollingElement!, pageScrolls = se.scrollHeight > innerHeight + 1;
      if (pageScrolls && q.left >= -0.5 && q.right <= vw + 0.5 && (outside(q) || coveredBy(q))) { const y = se.scrollTop; el.scrollIntoView({ block: 'center' }); q = el.getBoundingClientRect(); const c = coveredBy(q), o = outside(q); se.scrollTop = y; if (o) { out.push(`捲動後仍超出畫面 ${name}`); continue; } if (c) out.push(`捲動後仍被蓋住 ${name}（上面是 ${c.id || c.className}）`); continue; }
      if (outside(q)) { out.push(`超出畫面 ${name}`); continue; }
      const top = coveredBy(q);
      if (top) out.push(`被蓋住 ${name}（上面是 ${top.id || top.className}）`);
    }
    return out;
  }, root);
}

/** 整頁不捲動。例外只有兩種，都在手機直放（styles.css「手機好用一點」）：
 *  1. 學生模式、還沒開相機：上課步驟比畫面長；
 *  2. 比較模式：兩個畫面有最低高度，矮的手機（360×600）放不下。
 *  這時大按鈕要一打開就整顆看得到，捲到最下面也還看得到（操作區黏在畫面底部）。
 *  學生模式的對位、上課中、暫停，教師模式，橫放，照舊一律不能捲。 */
export async function noOverflow(page: Page): Promise<void> {
  const o = await page.evaluate(() => {
    const x = document.documentElement.scrollWidth - innerWidth, y = document.documentElement.scrollHeight - innerHeight;
    const { mode, state } = document.body.dataset;
    const idle = matchMedia('(max-width: 600px) and (orientation: portrait)').matches && ((mode === 'student' && state === 'off') || mode === 'compare');
    if (!idle || y <= 0) return { x, y, idle: false, top: true, bottom: true };
    const se = document.scrollingElement!, keep = se.scrollTop, b = document.getElementById('btn-primary')!;
    const seen = () => { const r = b.getBoundingClientRect(); return r.height > 0 && r.top >= -0.5 && r.bottom <= innerHeight + 0.5; };
    se.scrollTop = 0; const top = seen();
    se.scrollTop = se.scrollHeight; const bottom = seen();
    se.scrollTop = keep;
    return { x, y, idle: true, top, bottom };
  });
  expect(o.x, '水平捲動').toBeLessThanOrEqual(0);
  if (!o.idle) { expect(o.y, '整頁垂直捲動').toBeLessThanOrEqual(0); return; }
  expect(o.top, '手機直放、整頁可以捲時：一打開就要看得到大按鈕').toBe(true);
  expect(o.bottom, '手機直放、整頁可以捲時：捲到最下面也要看得到大按鈕').toBe(true);
}
