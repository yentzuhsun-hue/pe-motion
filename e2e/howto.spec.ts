// 驗收：「怎麼做」的細部講解——先只列步驟、按了才有原因、參考資料、課堂鎖定不能點出去、四種主題的對比度、放大文字。
// 內容齊不齊、根據標得對不對在 src/ui/howToDetail.test.ts；全部動作的排版在 figures.spec.ts。模擬瀏覽器，不是實機。
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, noOverflow, test, toSetup } from './helpers';

async function open(page: Page, base: string): Promise<void> {
  await page.goto(base);
  await toSetup(page);
  await page.click('#btn-howto');
  await expect(page.locator('#howto-dialog')).toBeVisible();
}

test('怎麼做：一打開只列步驟；按「看詳細」才有細部講解和原因，關掉再開又只列步驟', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page, baseURL!);
  const dlg = page.locator('#howto-dialog'), why = dlg.locator('#howto-why');
  await expect(dlg.locator('.st-main')).toHaveCount(4);
  await expect(dlg.locator('.st-main').first()).toBeVisible();
  await expect(dlg.locator('.st-more').first()).toBeHidden();
  await expect(dlg.locator('.st-why').first()).toBeHidden();
  await expect(why).toHaveText('看詳細');
  await expect(dlg.locator('.howto-mistakes li')).toHaveCount(3);
  expect((await why.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const h = async () => (await dlg.locator('.howto-steps').boundingBox())!.height, brief = await h();
  await why.click();
  await expect(why).toHaveAttribute('aria-expanded', 'true');
  await expect(why).toHaveText('收起');
  await expect(dlg.locator('.st-more:visible')).toHaveCount(4);
  await expect(dlg.locator('.st-why:visible')).toHaveCount(4);
  await expect(dlg.locator('.st-why').first()).toContainText('根據：力學原理');
  expect(await h()).toBeGreaterThan(brief * 2);
  await why.click();
  await expect(dlg.locator('.st-why').first()).toBeHidden();
  await why.click();
  await dlg.locator('#howto-close').click();
  await page.click('#btn-howto');
  await expect(dlg.locator('.st-more').first()).toBeHidden();
});

// 2026-12-28 Safari 的核心：視窗記得上次捲到哪裡，再打開時停在中間，示範動畫每播一格，捲動位置就在 467、466 之間跳，整個視窗一直抖
test('怎麼做：捲到中間關掉再打開，從最上面看起，視窗不會抖', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 412, height: 690 });
  await open(page, baseURL!);
  const dlg = page.locator('#howto-dialog');
  await dlg.evaluate((d) => { d.scrollTop = 467; (d as HTMLDialogElement).close(); });
  await page.click('#btn-howto');
  expect(await dlg.evaluate(async (d) => { const s = new Set<number>(); for (let i = 0; i < 30; i++) { await new Promise((k) => requestAnimationFrame(k)); s.add(d.scrollTop); } return [...s]; })).toEqual([0]);
});

test('參考資料：平常收起來，打開是另開分頁的 https 連結；打開講解本身不連外', async ({ page, baseURL }) => {
  const outside: string[] = [];
  page.on('request', (r) => { if (!r.url().startsWith(baseURL!) && /^https?:/.test(r.url())) outside.push(r.url()); });
  await open(page, baseURL!);
  const refs = page.locator('#howto-dialog .howto-refs');
  await expect(refs.locator('ol')).toBeHidden();
  await refs.locator('summary').click();
  await expect(refs.locator('ol')).toBeVisible();
  const links = await refs.locator('a').evaluateAll((l) => (l as HTMLAnchorElement[]).map((a) => [a.protocol, a.target, a.rel]));
  expect(links.length).toBeGreaterThan(2);
  for (const l of links) expect(l).toEqual(['https:', '_blank', 'noreferrer noopener']);
  expect(outside).toEqual([]);
});

test('課堂鎖定：參考資料只列名稱，學生不能點出去', async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem('pe-motion.lock', JSON.stringify({ salt: '0'.repeat(32), hash: 'none' })));
  await open(page, baseURL!);
  const refs = page.locator('#howto-dialog .howto-refs');
  await refs.locator('summary').click();
  expect(await refs.locator('li').count()).toBeGreaterThan(2);
  await expect(page.locator('#howto-dialog a')).toHaveCount(0);
});

for (const t of ['light', 'outdoor', 'court', 'contrast']) test(`怎麼做：自動無障礙檢查（主題 ${t}）`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.addInitScript((x) => localStorage.setItem('pe-motion.settings', JSON.stringify({ themeVersion: 2, theme: x })), t);
  await open(page, baseURL!);
  await page.evaluate(() => { document.getElementById('howto-why')!.click(); document.querySelectorAll<HTMLDetailsElement>('#howto-dialog details').forEach((d) => { d.open = true; }); return Promise.all(document.getAnimations().map((a) => a.finished.catch(() => 0))); });
  const r = await new AxeBuilder({ page }).include('#howto-dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(r.violations.map((v) => `${v.id}：${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? ''}`.slice(0, 200)).join('｜')}`)).toEqual([]);
});

for (const [w, h] of [[320, 568], [390, 844]]) test(`怎麼做：文字放大 200% 不撐破（${w}×${h}）`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: w, height: h });
  await open(page, baseURL!);
  const wide = await page.evaluate(() => {
    const d = document.getElementById('howto-dialog')!;
    document.getElementById('howto-why')!.click(); d.querySelectorAll('details').forEach((x) => { x.open = true; });
    const els = [...d.querySelectorAll<HTMLElement>('*')].filter((e) => !(e instanceof SVGElement)), fs = els.map((e) => parseFloat(getComputedStyle(e).fontSize));
    els.forEach((e, i) => e.style.setProperty('font-size', `${fs[i] * 2}px`, 'important'));
    return [...d.querySelectorAll<HTMLElement>('.howto-steps *, .howto-mistakes *, .howto-src *, .steps-head *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => `${e.className || e.tagName} ${e.textContent!.slice(0, 12)}`).slice(0, 5);
  });
  expect(wide).toEqual([]);
  await noOverflow(page);
});
