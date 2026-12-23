// 驗收：分析引擎在練習設定頁就先準備（不開相機），按「開啟相機」不用從頭等；沒準備成功、按了取消、省流量時照樣正常。
// 不能證明的：真的手機要等幾秒（docs/FIELD-TEST.md）。這裡只驗證順序和畫面，不驗證秒數。
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, fakeCamera, hasVideo, openCamera, screen, state, test, text, toHome, toSetup, V, waitState } from './helpers';

const CAM = 'cdc_half_squat.webm', ENGINE = /\/(models\/[^/?]+\.task|mediapipe\/wasm\/[^/?]+\.wasm)(\?|$)/;
const gum = (page: Page) => page.evaluate(() => (window as unknown as { __gum?: number }).__gum ?? 0);
/** 記下要了哪些分析用的檔案 */
function watch(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => { const m = ENGINE.exec(r.url()); if (m) seen.push(m[1].split('/').pop()!); });
  return seen;
}

test('首頁不下載；到練習設定就先準備，不開相機；開相機時不再下載一次', async ({ page, baseURL }) => {
  test.skip(!hasVideo(CAM), '沒有測試影片');
  const seen = watch(page);
  await fakeCamera(page, V(CAM), baseURL!);
  await page.goto(baseURL!);
  await page.waitForTimeout(1500);
  expect(seen, '只看首頁不下載分析用的檔案').toEqual([]);
  await toSetup(page);
  await expect.poll(() => seen.length, { timeout: 15_000 }).toBe(2); // 模型和引擎同時下載，不排隊
  expect(await gum(page), '先準備不能開相機').toBe(0);
  await page.waitForTimeout(4000);
  await page.evaluate(() => { const w = window as unknown as { __said: string[] }; w.__said = []; new MutationObserver(() => w.__said.push(`${document.getElementById('align-title')!.textContent}`)).observe(document.getElementById('align-title')!, { childList: true, characterData: true, subtree: true }); });
  await openCamera(page);
  await waitState(page, 'align');
  expect(seen, '沒有再下載').toHaveLength(2);
  expect((await page.evaluate(() => (window as unknown as { __said: string[] }).__said)).filter((t) => t.startsWith('下載')), '已經準備好就不說在下載').toEqual([]);
});

test('下載很慢：狀態從「開啟中」換成「準備中」；按取消回到練習設定，再開一次照樣能用', async ({ page, baseURL }) => {
  test.skip(!hasVideo(CAM), '沒有測試影片');
  let open!: () => void; const gate = new Promise<void>((r) => { open = r; });
  await page.route(ENGINE, async (r) => { await gate; await r.continue().catch(() => {}); });
  await fakeCamera(page, V(CAM), baseURL!);
  await page.goto(baseURL!);
  await openCamera(page);
  await expect(page.locator('#live-status')).toContainText('準備中', { timeout: 15_000 }); // 相機已經開了，不能還說在等相機
  await expect(page.locator('#align-title')).toContainText('下載分析檔案');
  await page.click('#btn-primary'); // 取消
  await waitState(page, 'off');
  expect(await page.evaluate(() => (window as unknown as { __stream: MediaStream }).__stream.getVideoTracks()[0].readyState)).toBe('ended');
  open();
  await page.waitForTimeout(3000); // 引擎晚到：不能自己跳回即時分析或打開相機
  expect(await state(page)).toBe('off');
  expect(await gum(page)).toBe(1);
  await openCamera(page);
  await waitState(page, 'align');
});

test('先準備沒有成功：練習設定照常，不跳錯誤；開相機時才說明，網路好了再試就可以', async ({ page, baseURL }) => {
  test.skip(!hasVideo(CAM), '沒有測試影片');
  let down = true; const seen = watch(page);
  await page.route(ENGINE, (r) => (down ? r.abort() : r.continue()));
  await fakeCamera(page, V(CAM), baseURL!);
  await page.goto(baseURL!);
  await toSetup(page);
  await expect.poll(() => seen.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
  await page.waitForTimeout(1000);
  expect([await screen(page), await state(page)]).toEqual(['setup', 'off']);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await openCamera(page);
  await waitState(page, 'error');
  expect(await text(page, 'align-title')).toBe('分析用的檔案下載不到');
  await expect(page.locator('#live-status')).toContainText('不能開始');
  down = false;
  await page.click('#btn-primary');
  await waitState(page, 'align');
});

test('省流量模式：練習設定不先下載', async ({ page }) => {
  const seen = watch(page);
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true }));
  await page.goto('./');
  await toSetup(page);
  await page.waitForTimeout(1500);
  expect(seen).toEqual([]);
  await toHome(page);
});

test('停在練習設定時鎖螢幕、切到別的程式：引擎放掉；回來再準備，照樣能用', async ({ page, baseURL }) => {
  test.skip(!hasVideo(CAM), '沒有測試影片');
  await page.clock.install();
  const seen = watch(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __hide: (h: boolean) => void; __ctx: WebGL2RenderingContext[] }; let hidden = false; w.__ctx = [];
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible'), configurable: true });
    w.__hide = (h) => { hidden = h; document.dispatchEvent(new Event('visibilitychange')); };
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: Parameters<typeof get>) { const g = get.apply(this, a); if (a[0] === 'webgl2' && g) w.__ctx.push(g as WebGL2RenderingContext); return g; } as typeof get;
  });
  await fakeCamera(page, V(CAM), baseURL!);
  await page.goto(baseURL!);
  await toSetup(page);
  await page.clock.runFor(1000);
  await expect.poll(() => seen.length, { timeout: 15_000 }).toBe(2);
  await page.waitForTimeout(3000);
  await page.evaluate(() => { const w = window as unknown as { __hide: (h: boolean) => void; __ctx: WebGL2RenderingContext[] }; w.__hide(true); for (const g of w.__ctx) g.getExtension('WEBGL_lose_context')?.loseContext(); });
  await page.clock.runFor(10 * 60_000);
  expect(seen, '在背景不下載').toHaveLength(2);
  await page.evaluate(() => (window as unknown as { __hide: (h: boolean) => void }).__hide(false));
  await page.clock.runFor(1000);
  await expect.poll(() => seen.filter((f) => f.endsWith('.task')).length, { timeout: 15_000 }).toBe(2); // 回來又準備了一次
  await page.clock.resume();
  await openCamera(page);
  await waitState(page, 'align');
});

for (const sw of ['block', 'allow'] as const) test.describe(`第一條連線特別慢（${sw === 'block' ? '網頁自己下載' : '經過離線程式下載'}）`, () => {
  test.use({ serviceWorkers: sw });
  // 正式網址實際遇到的（AUDIT §47）：同一個檔案，有的連線一分鐘下載不完，另開一條幾秒就好。
  // 在本機放一個轉送的假主機：沒帶 cookie 的請求（第一條）每秒只給約 60 KB，帶 cookie 的（另開的那一條）照常給。
  test('自己另開一條，不用等第一條下載完', async ({ page, baseURL, browserName }) => {
    test.skip(browserName !== 'chromium', '只在 Chrome 測');
    test.setTimeout(120_000);
    const asked: string[] = [], left: number[] = [];
    const srv = createServer((q, s) => void (async () => {
      const r = await fetch(new URL(q.url!.slice(1), baseURL!)), b = Buffer.from(await r.arrayBuffer());
      const slow = ENGINE.test(q.url!) && !q.headers.cookie;
      if (ENGINE.test(q.url!)) asked.push(`${slow ? '慢' : '快'} ${q.url!.split('?')[0].split('/').pop()}`);
      s.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream', 'content-length': b.length });
      if (!slow) { s.end(b); return; }
      let i = 0; const t = setInterval(() => { if (s.destroyed || i >= b.length) { clearInterval(t); left.push(b.length - i); s.end(); return; } s.write(b.subarray(i, i += 6000)); }, 100);
    })().catch(() => s.destroy()));
    await new Promise<void>((r) => { srv.listen(0, '127.0.0.1', () => r()); });
    try {
      const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/`;
      await page.context().addCookies([{ name: 'second', value: '1', url }]);
      await page.goto(url);
      if (sw === 'allow') await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 30_000 }).toBe(true);
      const t0 = Date.now();
      await toSetup(page);
      await expect.poll(() => asked.filter((x) => x.startsWith('快')).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
      await expect.poll(() => left.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(2); // 慢的那兩條停掉了，不是下載完
      expect(Math.min(...left)).toBeGreaterThan(1_000_000);
      expect(Date.now() - t0, '第一條要一分鐘以上').toBeLessThan(30_000);
    } finally { srv.closeAllConnections(); srv.close(); }
  });
});
