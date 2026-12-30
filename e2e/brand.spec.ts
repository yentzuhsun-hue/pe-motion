// 驗收：標誌、打開就是首頁、首頁卡片、分頁與主畫面圖示。量的是真的畫出來的位置和樣式，不是只看程式碼。
//   打開網址、重新整理、從診斷頁回來都直接是首頁，中間沒有別的畫面，按一下卡片就進練習設定。
//   標誌：每一頁左上角都有，用 <img>、維持比例、四周留白、底色配對；一天換一個。
/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Browser, Page } from '@playwright/test';
import { expect, hasVideo, openFile, openPage, test, toHome, toSetup, VIEWPORTS, noOverflow } from './helpers';

const SQUAT = 'kb_goblet_squat.webm';
/** 第一次來的人：全新的分頁，什麼都沒存過 */
const fresh = async (browser: Browser, url: string, o: Parameters<Browser['newContext']>[0] = {}) => { const ctx = await browser.newContext({ serviceWorkers: 'block', ...o }), page = await ctx.newPage(); await page.goto(url); return page; };
const loaded = (page: Page, sel: string) => page.waitForFunction((s) => { const i = document.querySelector<HTMLImageElement>(s); return !!i && i.complete && i.naturalWidth > 0; }, sel);

test('打開就是首頁：不用先按任何東西；重新整理、從診斷頁回來也一樣；不下載開場圖', async ({ browser, baseURL }) => {
  const page = await fresh(browser, baseURL!), got: string[] = []; page.on('request', (r) => got.push(r.url()));
  const atHome = async (tag: string) => {
    await expect(page.locator('#home-actions [data-quick]').first(), tag).toBeVisible();
    // 每個角落和正中間都是首頁自己的東西，沒有別的畫面蓋著；後面的東西也沒有被鎖住
    const r = await page.evaluate(() => ({ cover: [[0.5, 0.5], [0.02, 0.02], [0.98, 0.02], [0.02, 0.98], [0.98, 0.98]].map(([x, y]) => document.elementFromPoint(innerWidth * x, innerHeight * y)).filter((e) => !e || (e !== document.body && e !== document.documentElement && !e.closest('#topbar, #home, #tabbar'))).map((e) => e?.outerHTML.slice(0, 80)), inert: document.querySelectorAll('[inert]').length, dialog: document.querySelectorAll('dialog[open]').length }));
    expect(r, tag).toEqual({ cover: [], inert: 0, dialog: 0 });
  };
  for (const [w, h] of [[390, 844], [1366, 768]]) { await page.setViewportSize({ width: w, height: h }); await page.reload(); await atHome(`${w}×${h}`); }
  await page.locator('#home-actions [data-quick=bb_layup]').click(); // 第一下就進得去
  await expect(page.locator('#action-name')).toHaveText('上籃');
  await page.goto(new URL('diag.html', baseURL!).href);
  await page.getByRole('link', { name: /回到上課畫面/ }).click();
  await atHome('從診斷頁回來');
  expect(got.filter((u) => /brand\/(opening|word-white)/.test(u))).toEqual([]);
  await page.context().close();
});

/** 畫面左上角的標誌：在最上面、左邊、載得到、維持比例、四周留白至少是高度的四分之一 */
const logoAt = (page: Page) => page.evaluate(() => {
  const seen = [...document.querySelectorAll<HTMLImageElement>('.logo, .lv-logo, .lv-mark')].filter((i) => { const r = i.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return i.checkVisibility() && r.width > 0 && t !== null && (t === i || i.contains(t) || t.contains(i)); });
  const i = seen[0]; if (!i) return null;
  const r = i.getBoundingClientRect(), n = i.naturalWidth / i.naturalHeight, s = getComputedStyle(i), bar = i.closest('header, .over-brand, .topbar')!.getBoundingClientRect();
  return { count: seen.length, file: i.getAttribute('src')!.replace(/^.*brand\//, ''), left: Math.round(r.left), top: Math.round(r.top), h: Math.round(r.height), ratioOk: Math.abs(r.width / r.height - n) < 0.05, clear: Math.min(r.left, r.top - bar.top, bar.bottom - r.bottom), plain: s.boxShadow === 'none' && s.filter === 'none' && s.borderStyle === 'none' && s.animationName === 'none' && s.transform === 'none' };
});

test.describe('標誌', () => {
  for (const [w, h] of [[390, 844], [320, 568], [1024, 768], [1440, 900]]) test(`每一頁左上角都是標誌（${w}×${h}）`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(baseURL!);
    const height = 32, check = async (name: string) => {
      const l = await logoAt(page);
      expect(l, `${name} 沒有標誌`).not.toBeNull();
      expect(l, name).toMatchObject({ count: 1, h: height, ratioOk: true, plain: true });
      expect(l!.file, name).toMatch(/^(logo|alt\/logo-spike)-light\.svg\?v=[0-9a-f]{8}$/);
      expect(l!.clear, `${name} 四周留白`).toBeGreaterThanOrEqual(height / 4 - 0.5);
      expect([l!.left < 60, l!.top < 30], name).toEqual([true, true]);
    };
    await loaded(page, '#brand .logo');
    await check('首頁');
    // 頁首的實際高度要等於 --bar：固定的導覽、整頁的位置都照它算
    expect(await page.evaluate(() => [document.getElementById('topbar')!.getBoundingClientRect().height, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar'))])).toEqual([57, 57]);
    await toSetup(page); await check('練習設定');
    await page.click('#btn-action'); await page.locator('#picker-dialog[open]').waitFor(); await check('選動作');
    await openPage(page, '#btn-report'); await check('課堂紀錄');
    await openPage(page, '#btn-settings'); await check('設定');
    await openPage(page, '#btn-class'); await check('課堂與資料');
    // 標誌變小了，按得到的範圍還是 44 高：點標誌上面 5 點的地方也算
    const b = (await page.locator('#brand').boundingBox())!;
    expect(await page.evaluate(([x, y0, y1]) => [y0, y1].every((y) => !!document.elementFromPoint(x, y)?.closest('#brand')), [b.x + 60, b.y - 5, b.y + b.height + 5])).toBe(true);
    // 按標誌回首頁，網址不變成別的頁
    await page.click('#brand'); await expect.poll(() => page.evaluate(() => document.body.dataset.screen)).toBe('home');
    await page.goto(new URL('diag.html', baseURL!).href); await loaded(page, '.logo'); await check('裝置診斷');
  });

  test('測量畫面：深色配色、深色底用的標誌，離開就換回淺色；蓋在上面的整頁也有標誌', async ({ page, baseURL }) => {
    test.skip(!hasVideo(SQUAT), '沒有測試影片');
    await page.goto(baseURL!);
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const light = await bg();
    await openFile(page, SQUAT);
    expect(await bg()).toBe('rgb(11, 27, 54)');
    for (const [w, h, sel] of [[1440, 900, '.lv-logo'], [820, 1180, '.lv-logo'], [844, 390, '.lv-logo'], [390, 844, '.lv-mark'], [320, 568, '.lv-mark']] as const) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(150);
      await loaded(page, sel);
      const l = await logoAt(page);
      expect(l, `${w}×${h}`).toMatchObject({ count: 1, ratioOk: true, plain: true });
      expect(l!.file).toMatch(sel === '.lv-logo' ? /^(logo|alt\/logo-spike)-dark\.svg/ : /^favicon\.svg/);
      expect([l!.left < 70, l!.top < 60], `${w}×${h}`).toEqual([true, true]);
    }
    await toHome(page);
    expect(await bg()).toBe(light);
  });

  test('一天換一個標誌：連續兩天不一樣；深色主題用深色底的版本', async ({ page, baseURL }) => {
    const src = async (d: string) => { await page.clock.setFixedTime(new Date(d)); await page.goto(baseURL!); await loaded(page, '#brand .logo'); return (await page.locator('#brand .logo').getAttribute('src'))!.replace(/^.*brand\/|\?.*$/g, ''); };
    const [a, b, c] = [await src('2026-12-28T10:00:00'), await src('2026-12-29T10:00:00'), await src('2026-12-30T10:00:00')];
    expect([a, b].sort()).toEqual(['alt/logo-spike-light.svg', 'logo-light.svg']); expect(c).toBe(a);
    await page.addInitScript(() => localStorage.setItem('pe-motion.settings', JSON.stringify({ themeVersion: 2, theme: 'court' })));
    expect(await src('2026-12-29T10:00:00')).toMatch(/-dark\.svg$/);
  });
});

test.describe('首頁的卡片', () => {
  for (const [w, h, cols] of [[320, 568, 2], [390, 844, 2], [820, 1180, 3], [1024, 768, 3], [1280, 720, 4], [1920, 1080, 4]] as const) test(`${w}×${h}：${cols} 欄，每張只有圖和動作名稱，尺寸照指定的`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(baseURL!);
    await loaded(page, '#home-actions img');
    // 首頁只有標誌、標題、球類按鈕、卡片（右上角的「?」和下面的導覽是全站都有的）
    expect((await page.locator('#home').innerText()).split('\n')[0]).toBe('選擇動作');
    const r = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#home-actions .m-card')].map((c) => {
      const s = getComputedStyle(c), b = c.querySelector('b')!, bs = getComputedStyle(b), i = c.querySelector('img'), q = c.getBoundingClientRect(), t = b.getBoundingClientRect(), ir = i?.getBoundingClientRect();
      const mid = (q.left + q.right) / 2, range = document.createRange(); range.selectNodeContents(b); const text = range.getBoundingClientRect();
      return { left: Math.round(q.left), extra: [...c.querySelectorAll('*')].filter((e) => !/^(IMG|B|SMALL|I|SPAN)$/.test(e.tagName)).length, onlyName: c.textContent === b.textContent, frame: [s.borderTopWidth, s.borderTopLeftRadius, s.paddingTop, s.paddingLeft].join(), font: [bs.fontSize, bs.fontWeight].join(), centred: Math.abs((text.left + text.right) / 2 - mid) < 1.5, fits: t.left >= q.left && t.right <= q.right, art: ir ? [Math.round((ir.width / ir.height) * 100), getComputedStyle(i!).borderRadius].join() : null, tile: c.querySelector('.m-tile') ? getComputedStyle(c.querySelector('.m-tile')!).backgroundImage.startsWith('linear-gradient(135deg') : null };
    }));
    expect(r.length).toBe(28);
    expect(new Set(r.map((x) => x.left)).size).toBe(cols);
    expect(r.filter((x) => x.art).map((x) => x.art)).toEqual(Array(28).fill('176,6px')); // 600:340，每張都有圖
    for (const x of r) expect(x).toMatchObject({ extra: 0, onlyName: true, frame: w < 600 ? '1px,12px,6px,6px' : '1px,12px,8px,8px', font: w < 600 ? '17px,700' : '19px,700', centred: true, fits: true, ...(x.art ? {} : { tile: true }) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
});

test('首頁按球類分：七區都有標題，按上面的球類就跳到那一區；按鈕夠大、字沒被切', async ({ page, baseURL }) => {
  for (const [w, h, rows] of [[320, 568, 2], [390, 844, 2], [820, 1180, 1], [1366, 768, 1], [863, 360, 1], [667, 375, 1], [568, 320, 1]] as const) {
    await page.setViewportSize({ width: w, height: h }); await page.goto(baseURL!); await page.locator('#home-jump button').first().waitFor();
    await noOverflow(page); // 一打開第一張卡片就露出一半以上
    const names = ['籃球', '排球', '羽球', '桌球', '棒壘球', '田徑', '體能'];
    await expect(page.locator('#home-jump button')).toHaveText(names); await expect(page.locator('#home-actions h2')).toHaveText(names);
    const b = await page.locator('#home-jump button').evaluateAll((e) => e.map((x) => { const r = x.getBoundingClientRect(); return { h: r.height, top: Math.round(r.top), cut: x.scrollWidth > x.clientWidth }; }));
    expect(b.filter((x) => x.h < 44 || x.cut), `${w}×${h}`).toEqual([]); expect(new Set(b.map((x) => x.top)).size, `${w}×${h} 幾排`).toBe(rows);
    for (const name of ['桌球', '籃球']) {
      await page.locator('#home-jump button', { hasText: name }).click();
      const head = page.locator('#home-actions h2', { hasText: name });
      await expect(head).toBeFocused(); await expect(head).toBeInViewport({ ratio: 1 });
      // 標題沒有躲在上方固定的標題列後面，那一區的第一張卡片也看得到
      await expect.poll(() => page.evaluate((n) => { const t = [...document.querySelectorAll('#home-actions h2')].find((x) => x.textContent === n)!, r = t.getBoundingClientRect(), e = document.elementFromPoint(r.left + 5, r.top + r.height / 2); return e === t; }, name), `${w}×${h} ${name}`).toBe(true);
      await expect(page.locator('#home-actions section', { has: page.locator('h2', { hasText: name }) }).locator('.m-card').first()).toBeInViewport();
      await page.evaluate(() => scrollTo(0, 0));
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test('首頁的圖：第一列先載，其他的快捲到才載；捲到底 28 張都在，沒有破圖', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const got: string[] = []; page.on('request', (r) => { const m = /brand\/(card-\w+|moves\/\w+)\.svg/.exec(r.url()); if (m) got.push(m[1]); });
  await page.goto(baseURL!); await page.locator('#home-actions img').nth(8).waitFor();
  await expect.poll(() => got.length).toBeGreaterThan(6);
  expect(new Set(got.slice(0, 4)), got.join()).toEqual(new Set(await page.locator('#home-actions [data-quick]').evaluateAll((e) => e.slice(0, 4).map((x) => /brand\/(.+)\.svg/.exec(x.querySelector('img')!.src)![1])))); expect(got.length).toBeLessThan(28);
  await page.locator('#home-actions .m-card').last().scrollIntoViewIfNeeded();
  for (let i = 0; i < 28; i++) await page.locator('#home-actions .m-card').nth(i).scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('#home-actions img')].filter((i) => i.complete && i.naturalWidth === 600).length)).toBe(28);
});

test('分頁圖示、主畫面圖示、manifest：都拿得到，網址帶的版本和檔案內容一致，舊圖示沒有了', async ({ page, baseURL, request }) => {
  await page.goto(baseURL!);
  await page.locator('#home-actions img').first().waitFor();
  const links = await page.evaluate(() => [...document.querySelectorAll<HTMLLinkElement>('link[rel=icon], link[rel=apple-touch-icon], link[rel=manifest]')].map((l) => l.href));
  expect(links.length).toBe(4);
  const manifest = links.find((l) => /manifest\.webmanifest$/.test(l))!, m = await (await request.get(manifest)).json() as { icons: { src: string }[] };
  const og = await page.evaluate(() => document.querySelector<HTMLMetaElement>('meta[property="og:image"]')!.content);
  expect(og).toMatch(/^https:\/\/yentzuhsun-hue\.github\.io\/pe-motion\/brand\/og-image\.png\?v=/);
  const pics = await page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('img')].map((i) => i.src).filter((s) => s && !s.startsWith('blob:')));
  const all = [...links.filter((l) => l !== manifest), ...m.icons.map((i) => new URL(i.src, baseURL!).href), new URL(og.replace(/^.*pe-motion\//, ''), baseURL!).href, ...pics];
  for (const u of new Set(all)) {
    const res = await request.get(u); expect(res.status(), u).toBe(200);
    expect(createHash('sha256').update(await res.body()).digest('hex').slice(0, 8), u).toBe(new URL(u).searchParams.get('v'));
  }
  expect((await request.get(new URL('icon.svg', baseURL!).href)).status()).toBe(404);
  // 圖檔和給的一樣，沒有被改過
  if (!process.env.E2E_URL) for (const f of ['logo-light.svg', 'logo-dark.svg', 'card-layup.svg', 'opening.svg']) expect(readFileSync(`dist/brand/${f}`).equals(readFileSync(`public/brand/${f}`)), f).toBe(true);
});
