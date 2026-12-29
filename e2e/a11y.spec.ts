// 驗收：WCAG 2.2 自動檢查（axe）、文字放大 200%、整頁放大 200%／400%、戶外高對比的對比度、鍵盤焦點看得到。
// 自動檢查只能抓到一部分問題；不等於通過無障礙認證，也沒有用真的報讀軟體測過。
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, hasVideo, noOverflow, openFile, openPage, setMode, test, toHome, toSetup } from './helpers';

/** 首頁打得開的頁面與對話框；選動作（#btn-action）在練習設定頁 */
const DIALOGS = ['#btn-settings', '#btn-report', '#btn-class', '#btn-help', '#btn-action'];
const openDlg = async (page: Page, b: string) => { if (b === '#btn-class') { await openPage(page, b); return; } if (b === '#btn-action') await toSetup(page); else await toHome(page); await page.click(b); };
const axe = async (page: Page) => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}：${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? ''}`.slice(0, 160)).join('｜')}`);
/** 只在第一次打開時寫：重新整理時不能把後來改的設定（setMode）蓋掉 */
const theme = (page: Page, t: string) => page.addInitScript((x) => { const k = 'pe-motion.settings'; if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ themeVersion: 2, theme: x })); }, t);

test.describe('自動無障礙檢查（主畫面與每個對話框）', () => {
  for (const t of ['light', 'outdoor', 'court', 'contrast']) test(`主題 ${t}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1180, height: 820 }); await theme(page, t); await page.goto(baseURL!); expect(await axe(page), '首頁').toEqual([]);
    for (const b of DIALOGS) { await openDlg(page, b); await page.locator('dialog[open] button').first().waitFor(); await page.waitForTimeout(250); await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => 0)))); expect(await axe(page), b).toEqual([]); expect(await page.locator('dialog[open]').innerText(), `${b} 有殘留的標籤文字`).not.toMatch(/<\/?[a-z][^>]*>|\[object|undefined|NaN/); await page.keyboard.press('Escape'); }
    await toSetup(page); expect(await axe(page), '練習設定').toEqual([]);
    await setMode(page, 'teacher');
    if (hasVideo('kb_goblet_squat.webm')) { await openFile(page, 'kb_goblet_squat.webm'); await page.waitForTimeout(300); expect(await axe(page), '即時分析（詳細數字）').toEqual([]); }
  });
});

/** 重要的按鈕：捲得到、沒有被切掉或蓋住、字沒有被裁掉 */
const reach = (page: Page, ids: string[]) => page.evaluate((list) => {
  const out: string[] = [];
  for (const id of list) {
    const el = document.getElementById(id)!;
    if (!el.checkVisibility({ visibilityProperty: true })) { out.push(`${id} 看不到`); continue; }
    el.scrollIntoView({ block: 'center', inline: 'center' }); const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y);
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) out.push(`${id} 捲不到`); else if (!top || (!el.contains(top) && !top.contains(el))) out.push(`${id} 被 ${top?.id || top?.className} 蓋住`);
    if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== 'visible') out.push(`${id} 字被裁掉`);
  }
  return out;
}, ids);
/** 首頁與練習設定頁的主要按鈕（各自在自己的畫面檢查） */
const HOME = ['brand', 'btn-help', 'btn-report', 'btn-settings'], SETUP = ['go-live', 'go-file', 'go-compare', 'btn-action', 'btn-open', 'btn-source'];

test.describe('放大', () => {
  for (const [n, w, h] of [['筆電 1366×768 放大 200%', 683, 384], ['平板 1024×768 放大 200%', 512, 384], ['1280×1024 放大 400%', 320, 256], ['小手機', 320, 568]] as const) test(`整頁放大：${n}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: w, height: h }); await page.goto(baseURL!);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '左右捲動').toBeLessThanOrEqual(0); expect(await reach(page, HOME)).toEqual([]);
    await toSetup(page); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '練習設定左右捲動').toBeLessThanOrEqual(0); expect(await reach(page, SETUP)).toEqual([]);
    for (const b of DIALOGS) { await openDlg(page, b); const d = page.locator('dialog[open]'); await d.locator('button').first().waitFor(); expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth), b).toBeLessThanOrEqual(1); await page.keyboard.press('Escape'); }
    if (page.context().browser()!.browserType().name() === 'chromium') { await page.waitForTimeout(400); await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: `docs/audit/security/zoom-${w}x${h}.jpg`, type: 'jpeg', quality: 72 }); }
  });
  for (const [w, h] of [[390, 844], [820, 1180], [1180, 820], [1366, 768]]) test(`只放大文字 200%：${w}×${h}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: w, height: h }); await page.goto(baseURL!);
    // 模擬 Android 的「文字大小」：每個元素的字級都乘 2（先全部量完再改，才不會重複放大）
    const big = () => page.evaluate(() => { const els = [...document.querySelectorAll<HTMLElement>('body, body *')].filter((e) => !e.dataset.big), fs = els.map((e) => parseFloat(getComputedStyle(e).fontSize)); els.forEach((e, i) => { e.dataset.big = '1'; e.style.setProperty('font-size', `${fs[i] * 2}px`, 'important'); }); });
    await big(); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '左右捲動').toBeLessThanOrEqual(0); expect(await reach(page, HOME)).toEqual([]);
    await toSetup(page); await big(); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '練習設定左右捲動').toBeLessThanOrEqual(0); expect(await reach(page, SETUP)).toEqual([]);
    if (page.context().browser()!.browserType().name() === 'chromium') { await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(300); await page.screenshot({ path: `docs/audit/security/text200-${w}x${h}.jpg`, type: 'jpeg', quality: 72 }); }
  });
  test('正常大小時整頁不捲動', async ({ page, baseURL }) => { await page.setViewportSize({ width: 1180, height: 820 }); await page.goto(baseURL!); await noOverflow(page); });
});

test('鍵盤：Tab 走得到每個按鈕，焦點框看得到；對話框關掉後焦點回來', async ({ page, baseURL, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari 預設 Tab 不停在按鈕上（系統設定）');
  await page.goto(baseURL!); const seen = new Set<string>();
  for (let i = 0; i < 40; i++) { await page.keyboard.press('Tab'); const f = await page.evaluate(() => { const e = document.activeElement as HTMLElement, s = getComputedStyle(e); return { id: e.id || (e.dataset.quick ? `卡片 ${e.dataset.quick}` : ''), ok: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 }; }); if (f.id) { seen.add(f.id); expect(f.ok, `${f.id} 的焦點框`).toBe(true); } }
  for (const id of ['brand', 'btn-help', '卡片 squat', '卡片 vb_spike_jump', '卡片 bs_pitch', 'btn-settings', 'btn-report']) expect(seen).toContain(id);
  // 練習設定頁：動作、班級、座號或暱稱、開啟相機都走得到
  await page.focus('#home-actions [data-quick=vb_spike_jump]'); await page.keyboard.press('Enter'); await page.locator('#setup-page').waitFor(); seen.clear();
  for (let i = 0; i < 30; i++) { await page.keyboard.press('Tab'); const f = await page.evaluate(() => { const e = document.activeElement as HTMLElement, s = getComputedStyle(e); return { id: e.id, ok: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 }; }); if (f.id) { seen.add(f.id); expect(f.ok, `${f.id} 的焦點框`).toBe(true); } }
  for (const id of ['go-live', 'go-file', 'go-compare', 'btn-action', 'klass', 'student', 'btn-observe', 'btn-setup-settings', 'btn-open', 'btn-source']) expect(seen).toContain(id);
  await page.keyboard.press('Escape'); await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement).dataset.quick)).toBe('vb_spike_jump'); // 回首頁：卡片照「最近用過」重排了，焦點還是回到剛剛按的那一張
  await page.click('#btn-report'); await page.focus('#btn-class'); await page.keyboard.press('Enter'); await page.locator('#class-dialog[open]').waitFor(); await page.keyboard.press('Escape'); await expect.poll(() => page.evaluate(() => document.activeElement!.id)).toBe('btn-class');
});
