// 驗收：離線與更新。
//   沒有全部下載並核對完成之前不能說可以離線；下載完之後把伺服器整個關掉（不是模擬斷網），重新開啟要能走到對位。
//   模型被換掉：不使用。更新到一半失敗：舊版繼續用。更新成功：整包一起換。快取裡只有清單上的程式檔，沒有學生資料，也不碰別的專案。
// 自己開靜態伺服器，用 pe.localhost 開（不是 localhost，所以 App 把它當成網站版），放在 /proj-a/ 底下模擬 GitHub Pages 的專案路徑。E2E_URL 有設時只測第一項。
/// <reference types="node" />
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, hasVideo, openFile, test, text } from './helpers';

test.use({ serviceWorkers: 'allow' });
const LIVE = process.env.E2E_URL;
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml' };
/** 可以中途換內容的靜態伺服器 */
class Site {
  over = new Map<string, Buffer | null>(); hits: string[] = []; server!: Server; url = '';
  read(p: string): Buffer | null { if (this.over.has(p)) return this.over.get(p)!; try { return readFileSync(join('dist', p)); } catch { return null; } }
  async open(): Promise<this> {
    this.server = createServer((q, r) => {
      const path = decodeURIComponent(new URL(q.url!, 'http://x').pathname);
      if (path === '/other/') { r.writeHead(200, { 'content-type': 'text/html' }).end('<title>別的專案</title>'); return; }
      const p = normalize(path.replace(/^\/proj-a\//, '')).replace(/^\.$/, 'index.html').replace(/^\/+/, '') || 'index.html'; this.hits.push(p);
      const b = path.startsWith('/proj-a/') ? this.read(p) : null;
      if (b) r.writeHead(200, { 'content-type': MIME[extname(p)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(b); else r.writeHead(404).end();
    });
    await new Promise<void>((ok) => this.server.listen(0, '127.0.0.1', ok));
    this.url = `http://pe.localhost:${(this.server.address() as { port: number }).port}/proj-a/`; return this;
  }
  async close() { this.server.closeAllConnections(); await new Promise((r) => this.server.close(r)); }
  /** 做出「下一版」：改一個檔案，並重新產生 sw.js 的清單 */
  next(mark: string, f: (files: { url: string; hash: string; size: number }[]) => void = () => {}) {
    const html = Buffer.from(readFileSync('dist/index.html', 'utf8').replace('<title>PE MOTION</title>', `<title>PE MOTION ${mark}</title>`)); this.over.set('index.html', html);
    const sw = readFileSync('dist/sw.js', 'utf8'), files = JSON.parse(/const FILES = (\[.*?\]);/.exec(sw)![1]) as { url: string; hash: string; size: number }[], i = files.find((x) => x.url === 'index.html')!;
    i.hash = createHash('sha256').update(html).digest('hex'); i.size = html.length; f(files);
    this.over.set('sw.js', Buffer.from(sw.replace(/const BUILD = '[^']*'/, `const BUILD = '${mark}'`).replace(/const FILES = \[.*?\];/, `const FILES = ${JSON.stringify(files)};`)));
  }
}
const ready = (page: Page) => page.evaluate(() => navigator.serviceWorker.ready.then(() => 1));
const controlled = (page: Page) => page.waitForFunction(() => !!navigator.serviceWorker.controller);

test('離線：下載前說還不能離線；下載並核對後，沒有伺服器也能開、能載入模型', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit' && !LIVE, 'WebKit 不認 pe.localhost，改用正式網站測');
  const site = LIVE ? null : await new Site().open(), url = LIVE ?? site!.url;
  await page.goto(url); await ready(page); await controlled(page);
  await page.click('#btn-help');
  const panel = page.locator('#help-dialog');
  await expect(panel).toContainText('還不能離線使用', { timeout: 30_000 });
  await expect(panel).not.toContainText('可以離線使用。');
  await page.click('#off-dl');
  await expect(panel).toContainText('這台裝置可以離線使用', { timeout: 200_000 });
  console.log((await panel.textContent())!.match(/\d+ 個檔案（\d+ MB）/)?.[0]);

  if (site) { const u = site.url.replace('pe.localhost', '127.0.0.1'); await site.close(); await expect(fetch(u)).rejects.toThrow(); }
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#btn-primary')).toBeVisible();
  expect(await text(page, 'btn-primary')).toBe('開啟相機');
  await page.click('#btn-help');
  await expect(panel).toContainText('這台裝置可以離線使用', { timeout: 30_000 });
  await page.keyboard.press('Escape');
  if (hasVideo('kb_goblet_squat.webm')) await openFile(page, 'kb_goblet_squat.webm'); // 走到對位 = 姿態模型和 wasm 都從快取載入
});

test.describe('更新與完整性', () => {
  test.skip(({ browserName }) => browserName === 'webkit' || !!LIVE, '要能換伺服器內容，只在本機 Chrome 測');
  let site: Site;
  test.beforeEach(async () => { site = await new Site().open(); });
  test.afterEach(async () => { await site.close(); });

  for (const [name, f] of [['模型', 'models/pose_landmarker_lite.task'], ['WASM', 'mediapipe/wasm/vision_wasm_module_internal.wasm']]) test(`${name}被換掉（大小一樣、內容差一個位元組）：不使用，也不進快取`, async ({ page }) => {
    test.skip(!hasVideo('kb_goblet_squat.webm'), '沒有測試影片');
    const b = Buffer.from(readFileSync(join('dist', f))); b[b.length >> 1] ^= 1; site.over.set(f, b);
    for (const sw of [false, true]) { // 第一次打開（還沒有 Service Worker）和之後都要擋
      await page.goto(site.url); if (sw) await controlled(page);
      await page.setInputFiles('#video-file', 'dev/videos/kb_goblet_squat.webm');
      await expect(page.locator('#align-title')).toHaveText('分析用的檔案不完整', { timeout: 40_000 });
    }
    expect(await page.evaluate(async (x) => (await Promise.all((await caches.keys()).map(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url)))).flat().some((u) => u.includes(x)), f)).toBe(false);
  });

  test('更新時有一個檔案對不上：舊版繼續用，畫面與快取都沒有混到新版', async ({ page }) => {
    await page.goto(site.url); await controlled(page);
    site.next('v-broken', (fs) => { fs.find((x) => x.url.endsWith('.css'))!.hash = '0'.repeat(64); });
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r!.update()).catch(() => {})); await page.waitForTimeout(2500);
    expect(await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => [!!r!.waiting, r!.active?.state]))).toEqual([false, 'activated']);
    await page.reload(); expect(await page.title()).toBe('PE MOTION'); expect(await text(page, 'btn-primary')).toBe('開啟相機');
    expect((await page.evaluate(() => caches.keys())).filter((k) => k.includes('v-broken'))).toEqual([]);
  });
  test('更新成功：還沒開始上課就自動換；HTML、程式、快取是同一版', async ({ page }) => {
    await page.goto(site.url); await controlled(page); site.next('v-next');
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r!.update()));
    await expect.poll(() => page.title().catch(() => ''), { timeout: 20_000 }).toBe('PE MOTION v-next');
    const ks = await page.evaluate(() => caches.keys()); expect(ks.filter((k) => k.includes('|app|'))).toEqual(['pe-motion@/proj-a/|app|v-next']);
  });
  test('已經在上課：不打斷，出現提示；老師按了才換，紀錄還在', async ({ page }) => {
    const [k, v] = Object.entries(JSON.parse(readFileSync('e2e/fixtures/report.json', 'utf8')) as Record<string, string>)[0], d = JSON.parse(v) as { at: number }; d.at = Date.now();
    await page.goto(site.url); await controlled(page); await page.evaluate(([a, b]) => sessionStorage.setItem(a, b), [k, JSON.stringify(d)]); await page.reload();
    site.next('v-class'); await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r!.update()));
    await expect(page.locator('#update')).toBeVisible({ timeout: 20_000 }); expect(await page.title()).toBe('PE MOTION');
    await page.click('#btn-update'); await expect.poll(() => page.title().catch(() => ''), { timeout: 20_000 }).toBe('PE MOTION v-class');
    await page.click('#btn-report'); await expect(page.locator('#report-dialog')).toContainText('1位學生');
  });
  test('快取只有清單上的程式檔；學生資料、影片不會進去；同網域別的專案的快取不會被動到', async ({ page }) => {
    await page.goto(new URL('/other/', site.url).href); await page.evaluate(async () => { const c = await caches.open('other-project-v1'); await c.put('/other/data', new Response('別人的')); const d = await caches.open('pe-app-mine'); await d.put('/other/x', new Response('名字像但不是')); });
    await page.goto(site.url); await controlled(page); await page.selectOption('#klass', ''); await page.fill('#student', '祕密代號'); await page.locator('#student').blur();
    if (hasVideo('kb_goblet_squat.webm')) await openFile(page, 'kb_goblet_squat.webm');
    await page.evaluate(() => fetch('not-in-list.txt?name=secret').catch(() => {}));
    const r = await page.evaluate(async () => Object.fromEntries(await Promise.all((await caches.keys()).map(async (n) => [n, (await (await caches.open(n)).keys()).map((q) => q.url)]))) as Record<string, string[]>);
    expect(Object.keys(r).filter((k) => !k.startsWith('pe-motion@/proj-a/|')).sort()).toEqual(['other-project-v1', 'pe-app-mine']);
    const list = (JSON.parse(/const FILES = (\[.*?\]);/.exec(readFileSync('dist/sw.js', 'utf8'))![1]) as { url: string; hash: string }[]), ok = new Set(list.flatMap((f) => [site.url + f.url, `${site.url}${f.url}?sha256=${f.hash}`]));
    for (const [k, us] of Object.entries(r)) if (k.startsWith('pe-motion@')) for (const u of us) expect(ok.has(u), u).toBe(true);
    expect(list.every((f) => /^[0-9a-f]{64}$/.test(f.hash))).toBe(true);
    // 還原成剛安裝：只刪自己的
    await page.click('#btn-class').catch(() => {}); await page.click('#c-factory'); await page.getByRole('button', { name: '全部刪除' }).last().click();
    await expect.poll(() => page.evaluate(() => caches.keys()).catch(() => [] as string[]), { timeout: 20_000 }).toEqual(expect.arrayContaining(['other-project-v1', 'pe-app-mine']));
    expect(await page.evaluate(() => Object.entries(localStorage).filter(([k]) => !['pe-motion.clearedAt', 'pe-motion.settings'].includes(k)))).toEqual([]);
  });
  test('Service Worker 只理會自己網頁、格式正確的訊息', async ({ page }) => {
    await page.goto(site.url); await controlled(page);
    const say = (m: unknown) => page.evaluate((x) => new Promise<string>((ok) => { const c = new MessageChannel(); c.port1.onmessage = (e) => ok((e.data as { type: string }).type); setTimeout(() => ok('沒有回應'), 4000); navigator.serviceWorker.controller!.postMessage(x, [c.port2]); }), m);
    expect(await say({ type: 'status' })).toBe('status');
    for (const bad of [null, 'status', { type: 'clear' }, { type: 'status', extra: 1 }, { type: '__proto__' }, []]) expect(await say(bad), JSON.stringify(bad)).toBe('沒有回應');
  });
});
