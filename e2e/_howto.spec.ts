// 暫時：「怎麼做」視窗在 Linux 版 WebKit 上一直動，每一格記下位置，看是誰在動。試完就刪掉
import { fakeCamera, test, toSetup, V, waitState } from './helpers';
import type { Page } from '@playwright/test';
test.use({ viewport: { width: 412, height: 690 }, hasTouch: true });
const watch = (page: Page, tag: string, ms = 2500) => page.evaluate(async ([t, limit]) => {
  const q = (s: string) => document.querySelector<HTMLElement>(s), r = (e: Element | null) => { const b = e?.getBoundingClientRect(); return b ? [b.top, b.left, b.width, b.height].map((x) => Math.round(x * 100) / 100).join(',') : '無'; };
  const read = () => { const d = q('#howto-dialog')!, c = q('#std-canvas') as HTMLCanvasElement | null; return { 視窗: r(d), 捲動: `${d.scrollTop}/${d.scrollHeight}/${d.clientWidth}`, 標題: r(d.querySelector('.dlg-head')), 畫布: r(c), 像素: c ? `${c.width}×${c.height}` : '', 比例: c?.style.cssText ?? '', 姿勢: `${r(q('#std-phase'))}「${q('#std-phase')?.textContent ?? ''}」`, 按鈕: r(d.querySelector('[data-watch], #howto-record')), 頁: `${innerWidth}×${innerHeight} ${scrollY} ${visualViewport?.height}` } as Record<string, string>; };
  const seen: Record<string, Map<string, number>> = {}, t0 = performance.now(); let n = 0, moved = 0, last = '';
  while (performance.now() - t0 < (limit as number)) { await new Promise((k) => requestAnimationFrame(k)); const x = read(); n++; if (last && x.按鈕 !== last) moved++; last = x.按鈕; for (const [k, v] of Object.entries(x)) { (seen[k] ??= new Map()).set(v, (seen[k].get(v) ?? 0) + 1); } }
  return `結果 ${t}：${n} 格，按鈕動了 ${moved} 次\n` + Object.entries(seen).map(([k, m]) => `結果    ${k}（${m.size} 種）${[...m].slice(0, 6).map(([v, c]) => `${v} ×${c}`).join(' ｜ ')}`).join('\n');
}, [tag, ms] as [string, number]).then((x) => console.log(x));
test('怎麼做視窗', async ({ page, baseURL }) => {
  await fakeCamera(page, V('ho_wm_back_squat.webm'), baseURL!); await page.goto(baseURL!); await toSetup(page);
  await page.tap('#btn-howto'); await watch(page, '設定頁'); await page.locator('#howto-close').tap();
  await page.tap('#btn-open'); await waitState(page, 'align'); await page.tap('#align-howto'); await watch(page, '對位，還沒有示範');
  await page.locator('#howto-record').tap(); await page.waitForFunction(() => /開始示範/.test(document.getElementById('btn-primary')?.textContent ?? ''), null, { timeout: 30_000 }); await page.tap('#btn-primary');
  await page.locator('#clip-layer').waitFor({ state: 'visible', timeout: 90_000 }); await page.tap('#an-close'); await waitState(page, 'align'); await page.tap('#align-howto');
  await watch(page, '有示範，剛打開'); await watch(page, '有示範，再看一次');
  console.log('結果 支援 overflow-anchor：' + await page.evaluate(() => CSS.supports('overflow-anchor', 'none') + ' ' + getComputedStyle(document.querySelector('#howto-dialog')!).getPropertyValue('overflow-anchor') + ' ' + navigator.userAgent));
  const css = (sel: string, k: string, v: string) => page.evaluate(([a, b, c]) => { document.querySelectorAll<HTMLElement>(a).forEach((e) => e.style.setProperty(b, c)); }, [sel, k, v]);
  const at = (y: number) => page.evaluate((v) => { document.querySelector('#howto-dialog')!.scrollTop = v; }, y);
  await css('.std-stage', 'overflow-anchor', 'none'); await watch(page, '只有動畫那塊不修正'); await css('.std-stage', 'overflow-anchor', '');
  await watch(page, '改回來'); await css('#howto-dialog', 'overflow-anchor', 'none'); await watch(page, '整個視窗不修正'); await css('#howto-dialog', 'overflow-anchor', '');
  for (const y of [0, 100, 300, 466, 467, 900, 1500]) { await at(y); await watch(page, `捲到 ${y}`, 1200); }
  await css('#howto-dialog', 'overflow-anchor', 'none'); for (const y of [100, 300, 467, 900]) { await at(y); await watch(page, `不修正，捲到 ${y}`, 1200); }
});
