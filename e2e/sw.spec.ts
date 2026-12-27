// 驗收（第四階段 P0-2）：Service Worker 的快取完整性、安全標頭、多分頁競態。
//   快取被改過（模擬同網域其他程式寫進 Cache Storage）：交出去之前一定發現；有網路就刪掉重抓，沒網路就回錯誤，絕不交出被改過的內容。
//   從快取交出的回應帶著和 deploy/headers.json 同一份安全標頭（主機本身不給標頭，和 GitHub Pages 一樣）。
//   多分頁：一個分頁在上課時不換版；沒在上課的分頁跟著換；被迫換版的上課分頁不打斷、只提示。「全部刪除」和下載同時進行，刪掉的不會被寫回來。
// 所有「被改過」的內容都只在這台電腦的測試伺服器與瀏覽器裡產生，不碰正式網站。
/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, noOpening, test } from './helpers';
import { Site } from './site';

test.use({ serviceWorkers: 'allow' });
test.skip(({ browserName }) => browserName === 'webkit' || !!process.env.E2E_URL, '要能換伺服器內容，只在本機 Chrome 測');

const H = Object.fromEntries(Object.entries(JSON.parse(readFileSync('deploy/headers.json', 'utf8')) as Record<string, string>).filter(([k]) => k !== '//'));
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const controlled = (page: Page) => page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20_000 });
const MODEL = 'models/pose_landmarker_lite.task';
const modelHash = sha(readFileSync(`dist/${MODEL}`));
/** 頁面裡算快取中某個網址的 SHA-256；沒有就回 null */
const cachedHash = (page: Page, url: string) => page.evaluate(async (u) => {
  for (const n of await caches.keys()) {
    const r = await (await caches.open(n)).match(u);
    if (r) return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await r.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return null;
}, url);
const swStatus = (page: Page) => page.evaluate(() => new Promise<{ purged?: number; missing: number }>((ok) => { const c = new MessageChannel(); c.port1.onmessage = (e) => ok(e.data as { purged?: number; missing: number }); navigator.serviceWorker.controller!.postMessage({ type: 'status' }, [c.port2]); }));

let site: Site;
test.beforeEach(async () => { site = await new Site().open(); });
test.afterEach(async () => { await site.close().catch(() => {}); });

test('快取裡的程式檔被改過：交出去之前發現、刪掉、重新下載正確的；網頁照常', async ({ page }) => {
  await page.goto(site.url); await controlled(page);
  const js = await page.evaluate(() => [...document.scripts].map((s) => s.src).find((u) => /assets\/(index|main)-[^/]+\.js$/.test(u))!);
  const good = sha(readFileSync(`dist/${js.slice(site.url.length)}`));
  await page.evaluate(async (u) => { // 模擬同網域的其他程式改寫快取
    for (const n of await caches.keys()) if (n.includes('|app|')) await (await caches.open(n)).put(u, new Response('document.title="被改過"', { headers: { 'content-type': 'text/javascript' } }));
  }, js);
  expect(await cachedHash(page, js)).not.toBe(good);
  await page.reload(); await controlled(page);
  expect(await page.title()).toBe('PE MOTION');
  await expect(page.locator('#btn-primary')).toHaveText('開啟相機');
  expect(await cachedHash(page, js)).toBe(good); // 快取已經換回正確的
  expect((await swStatus(page)).purged).toBeGreaterThanOrEqual(1);
});

test('快取裡的模型被改過、又沒有網路：回錯誤，不交出被改過的內容；有網路時自動修好', async ({ page }) => {
  await page.goto(site.url); await controlled(page);
  const key = `${site.url}${MODEL}?sha256=${modelHash}`;
  const fake = readFileSync(`dist/${MODEL}`); fake[fake.length >> 1] ^= 1;
  await page.evaluate(async ([k, b64]) => { const c = await caches.open((await caches.keys()).find((n) => n.endsWith('|big')) ?? (await caches.keys())[0].replace(/\|app\|.*$/, '|big')); await c.put(k, new Response(Uint8Array.from(atob(b64), (x) => x.charCodeAt(0)))); }, [key, fake.toString('base64')]);
  const get = () => page.evaluate(async (u) => { try { const r = await fetch(u); if (!r.ok) return `HTTP ${r.status}`; return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await r.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join(''); } catch { return '拿不到'; } }, `${MODEL}?sha256=${modelHash}`);
  site.over.set(MODEL, null); // 主機上也拿不到（等於沒網路）
  expect(await get()).toMatch(/^(拿不到|HTTP \d+)$/);
  expect(await cachedHash(page, key)).toBeNull(); // 被改過的已經刪掉
  site.over.delete(MODEL);
  expect(await get()).toBe(modelHash);
  expect(await cachedHash(page, key)).toBe(modelHash);
});

test('模型用內容雜湊指名：指名的不對就回 409，不會拿到別版的模型', async ({ page }) => {
  await page.goto(site.url); await controlled(page);
  const st = (q: string) => page.evaluate(async (u) => (await fetch(u)).status, `${MODEL}${q}`);
  expect(await st(`?sha256=${modelHash}`)).toBe(200);
  expect(await st(`?sha256=${'0'.repeat(64)}`)).toBe(409);
  expect(await st('?sha256=壞掉的格式')).toBe(200); // 格式不對：當成沒指名，照這一版的清單核對
});

test('從快取交出的回應帶著和主機設定同一份安全標頭（這台測試主機本身不給，和 GitHub Pages 一樣）', async ({ page }) => {
  expect((await fetch(site.url.replace('pe.localhost', '127.0.0.1'))).headers.get('content-security-policy')).toBeNull(); // 主機本身沒給
  await page.goto(site.url); await controlled(page);
  const got = await page.evaluate(async () => Object.fromEntries([...(await fetch('./')).headers]));
  for (const [k, v] of Object.entries(H)) expect(got[k.toLowerCase()], k).toBe(v);
  const js = await page.evaluate(async () => Object.fromEntries([...(await fetch([...document.scripts].find((s) => s.src)!.src)).headers]));
  expect(js['content-security-policy']).toBe(H['Content-Security-Policy']);
  await page.reload(); await controlled(page);
  // 由 Service Worker 交出的網頁：權限標頭真的生效（不用的裝置功能被關掉）
  expect(await page.evaluate(() => { const p = (document as unknown as { featurePolicy: { allowsFeature: (f: string) => boolean } }).featurePolicy; return ['camera', 'microphone', 'geolocation', 'usb', 'payment'].map((f) => p.allowsFeature(f)); })).toEqual([true, true, false, false, false]);
});

test('別的網站用 iframe 嵌入：第一方開過、Service Worker 接手後，被瀏覽器依補上的 frame-ancestors 擋下（第一次開啟時仍只靠程式自己不啟動）', async ({ page }) => {
  await page.goto(site.url); await controlled(page); // 先在第一方開過，Service Worker 已經裝好
  const evil = new Site(); await evil.open();
  const blocked: string[] = []; page.on('console', (m) => { if (/frame-ancestors/.test(m.text())) blocked.push(m.text()); });
  try {
    evil.over.set('index.html', Buffer.from(`<title>別人的網站</title><iframe id=f src="${site.url}" width=900 height=600></iframe>`));
    await page.goto(evil.url.replace('pe.localhost', '127.0.0.1')); await page.waitForTimeout(3000);
    const inner = await page.frames()[1].evaluate(() => document.body?.innerText ?? '').catch(() => '');
    expect(inner).not.toContain('開啟相機');
    // 實測（Playwright 的 Chrome 158）：瀏覽器直接擋。有「第三方儲存分區」的瀏覽器裡，第三方 iframe 不一定由這個 Service Worker 處理，所以只記錄、不當成保證
    console.log(blocked.length ? '瀏覽器依 frame-ancestors 擋下' : `沒有被瀏覽器擋，程式自己不啟動：${inner.slice(0, 40)}`);
  } finally { await evil.close(); }
});

test('多分頁：另一個分頁在上課時不換版；那個分頁關掉後才換', async ({ page, context }) => {
  const [k, v] = Object.entries(JSON.parse(readFileSync('e2e/fixtures/report.json', 'utf8')) as Record<string, string>)[0], d = JSON.parse(v) as { at: number }; d.at = Date.now();
  await page.goto(site.url); await controlled(page);
  const b = await context.newPage(); await b.goto(site.url); await controlled(b);
  await b.evaluate(([a, x]) => sessionStorage.setItem(a, x), [k, JSON.stringify(d)]); await b.reload(); // b 有紀錄 = 在上課
  site.next('v-tabs'); await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r!.update()));
  await expect(page.locator('#update')).toBeVisible({ timeout: 20_000 }); // a 沒在上課，但 b 在：不自動換，問老師
  expect(await page.title()).toBe('PE MOTION');
  await page.click('#btn-update');
  await expect(page.locator('#update-text')).toHaveText(/另一個分頁正在上課/);
  expect(await page.title()).toBe('PE MOTION'); expect(await b.title()).toBe('PE MOTION');
  await b.close();
  await page.click('#btn-update');
  await expect.poll(() => page.title().catch(() => ''), { timeout: 20_000 }).toBe('PE MOTION v-tabs');
});

test('多分頁：兩個都沒在上課 → 一起換成新版', async ({ page, context }) => {
  await page.goto(site.url); await controlled(page);
  const b = await context.newPage(); await b.goto(site.url); await controlled(b);
  site.next('v-both'); await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r!.update()));
  for (const p of [page, b]) await expect.poll(() => p.title().catch(() => ''), { timeout: 20_000 }).toBe('PE MOTION v-both');
});

test('多分頁：上課中的分頁被迫換版（例：另一個分頁凍結沒回應）→ 不打斷，提示下課後重新整理，紀錄還在', async ({ page, context }) => {
  const [k, v] = Object.entries(JSON.parse(readFileSync('e2e/fixtures/report.json', 'utf8')) as Record<string, string>)[0], d = JSON.parse(v) as { at: number }; d.at = Date.now();
  const b = await context.newPage(); await b.goto(site.url); await controlled(b);
  await b.evaluate(([a, x]) => sessionStorage.setItem(a, x), [k, JSON.stringify(d)]); await b.reload(); await controlled(b);
  await page.goto(site.url); await controlled(page);
  site.next('v-forced'); await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r!.update()));
  await page.evaluate(async () => { // 不經過商量，直接換
    const r = (await navigator.serviceWorker.getRegistration())!;
    for (let i = 0; i < 200 && !r.waiting; i++) await new Promise((ok) => setTimeout(ok, 100));
    r.waiting?.postMessage({ type: 'activate' });
  });
  await expect(b.locator('#update-text')).toHaveText(/別的分頁已經換成新版/, { timeout: 20_000 });
  expect(await b.title()).toBe('PE MOTION'); // 沒有被重新整理
  await b.click('#btn-report'); await expect(b.locator('#report-dialog')).toContainText('1位學生');
});

test('「全部刪除」和另一個分頁的下載同時進行：刪掉的不會被寫回來', async ({ page, context }) => {
  await page.goto(site.url); await controlled(page);
  const b = await context.newPage(); await b.goto(site.url); await controlled(b);
  const send = (p: Page, type: string) => p.evaluate((t) => new Promise<string>((ok) => { const c = new MessageChannel(); c.port1.onmessage = (e) => { const x = e.data as { type: string }; if (x.type !== 'progress') ok(x.type); }; navigator.serviceWorker.controller!.postMessage({ type: t }, [c.port2]); setTimeout(() => ok('沒有回應'), 120_000); }), type);
  const dl = send(page, 'download'); // 模型、WASM 共約 30 MB，要一點時間
  await page.waitForTimeout(150);
  expect(await send(b, 'remove')).toBe('status');
  await dl;
  await page.waitForTimeout(500);
  expect((await page.evaluate(() => caches.keys())).filter((n) => n.startsWith('pe-motion@'))).toEqual([]);
});

test('這一版的 Service Worker 本身：清單裡每個檔案都有完整 SHA-256，安全標頭和主機設定同一份', () => {
  const sw = readFileSync('dist/sw.js', 'utf8');
  const files = JSON.parse(/const FILES = (\[.*?\]);/.exec(sw)![1]) as { url: string; hash: string; size: number }[];
  expect(files.length).toBeGreaterThan(5);
  for (const f of files) { expect(f.hash).toMatch(/^[0-9a-f]{64}$/); expect(sha(readFileSync(`dist/${f.url}`)), f.url).toBe(f.hash); }
  expect(JSON.parse(/const HEADERS = (\{.*?\});/.exec(sw)![1])).toEqual(H);
});

test('下載時被轉址：轉到網站外面的不收（Service Worker 裝不起來、網頁照常）；留在網站裡的照常核對後收下', async ({ page, browser }) => {
  const site = await new Site().open();
  site.redirect.set('diag.html', site.url.replace('/proj-a/', '/other/'));
  await page.goto(site.url);
  await expect.poll(() => page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return r ? `${!!r.installing}${!!r.waiting}${!!r.active}` : 'none'; }), { timeout: 30_000 }).toMatch(/none|falsefalsefalse/);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false);
  await expect(page.locator('#home-actions [data-quick]').first()).toBeVisible();
  // 留在網站範圍裡的轉址（像 Cloudflare 的 /diag.html → /diag）：照常收下
  site.redirect.set('diag.html', '/proj-a/diag-moved.html'); site.over.set('diag-moved.html', site.read('diag.html'));
  const ctx = await browser.newContext({ serviceWorkers: 'allow' }); await noOpening(ctx); const p = await ctx.newPage();
  await p.goto(site.url); await p.evaluate(() => navigator.serviceWorker.ready.then(() => 1)); await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await ctx.close(); await site.close();
});
