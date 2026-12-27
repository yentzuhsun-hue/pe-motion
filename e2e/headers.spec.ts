// 驗收：照 deploy/headers.json 設定標頭的主機上，整個流程照常，而且標頭真的有作用。
// 重要：正式網站在 GitHub Pages，不能設標頭，所以這裡通過「不代表」正式網站有這些保護。最後一項把這個差別寫成測試。
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { expect, hasVideo, noOpening, openFile, pickAction, test } from './helpers';
// @ts-expect-error 純 JS 模組，沒有型別
import { headersFor, parseHeaders } from '../scripts/cfheaders.mjs';

test.skip(({ browserName }) => browserName === 'webkit' || !!process.env.E2E_URL, '只在本機 Chrome 測');
const H = Object.fromEntries(Object.entries(JSON.parse(readFileSync('deploy/headers.json', 'utf8')) as Record<string, string>).filter(([k]) => k !== '//'));
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const serve = async (headers: Record<string, string> | ((path: string) => Record<string, string>), pretty = false) => {
  const s = createServer((q, r) => {
    let path = decodeURIComponent(new URL(q.url!, 'http://x').pathname);
    // pretty = 照 Cloudflare Pages 的網址規則：/x.html 轉到 /x、/index.html 轉到 /；/x 送 x.html
    if (pretty && path.endsWith('.html')) { r.writeHead(308, { location: path.replace(/(index)?\.html$/, '') }).end(); return; }
    if (pretty && path !== '/' && !/\.[a-z0-9]+$/i.test(path)) path += '.html';
    if (path === '/embed.html') { r.writeHead(200, { 'content-type': 'text/html' }).end(`<title>別人的網站</title><iframe id=f src="${new URL(q.url!, 'http://x').searchParams.get('u')}" width=900 height=600 allow="camera"></iframe>`); return; }
    const p = normalize(path).replace(/^\/+/, '') || 'index.html';
    const hs = typeof headers === 'function' ? headers(path) : headers;
    let b: Buffer; try { b = readFileSync(join('dist', p)); } catch { r.writeHead(404, hs).end(); return; }
    r.writeHead(200, { ...hs, 'content-type': MIME[extname(p)] ?? 'application/octet-stream' }).end(b);
  });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); return { s, url: `http://localhost:${(s.address() as { port: number }).port}/` };
};
let a: { s: Server; url: string }, evil: { s: Server; url: string };
test.beforeEach(async () => { a = await serve(H); evil = await serve({}); });
test.afterEach(() => { for (const x of [a, evil]) { x.s.closeAllConnections(); x.s.close(); } });

test('有標頭的主機：模型、WASM、背景執行緒、影片分析照常；用不到的裝置權限被關掉', async ({ page }) => {
  const bad: string[] = []; page.on('console', (m) => { if (/Content Security Policy|Permissions policy violation/i.test(m.text()) && !/odml\.pa\.googleapis/.test(m.text())) bad.push(m.text().slice(0, 200)); });
  await page.goto(a.url);
  expect(await page.evaluate(() => { const p = (document as any).featurePolicy ?? (document as any).permissionsPolicy; return ['camera', 'microphone', 'geolocation', 'usb', 'payment', 'display-capture'].map((f) => p.allowsFeature(f)); })).toEqual([true, true, false, false, false, false]);
  await pickAction(page, 'bb_dribble');
  if (hasVideo('kb_goblet_squat.webm')) { await openFile(page, 'kb_goblet_squat.webm'); await page.click('#btn-detail'); await page.locator('#detail summary', { hasText: '效能' }).click(); await page.waitForFunction(() => /球體推論\s*[1-9]/.test(document.getElementById('t-perf')!.textContent!), null, { timeout: 60_000 }); }
  expect(bad).toEqual([]);
});
test('有標頭的主機：別的網站用 iframe 嵌入，瀏覽器直接拒絕', async ({ page }) => {
  await page.goto(`${evil.url.replace('localhost', '127.0.0.1')}embed.html?u=${encodeURIComponent(a.url)}`); await page.waitForTimeout(1500);
  expect(await page.frames()[1].evaluate(() => document.body?.innerText ?? '').catch(() => '')).not.toContain('PE MOTION');
});
test('沒有標頭的主機（目前的 GitHub Pages）：瀏覽器不會擋嵌入，只剩程式自己不啟動', async ({ page }) => {
  const plain = await serve({});
  try {
    await page.goto(`${evil.url.replace('localhost', '127.0.0.1')}embed.html?u=${encodeURIComponent(plain.url)}`);
    const f = page.frameLocator('#f'); await expect(f.locator('.framed')).toContainText('不能放在別的網頁裡面'); expect(await f.locator('#btn-primary').count()).toBe(0);
  } finally { plain.s.closeAllConnections(); plain.s.close(); }
});

// 第四階段 P0-3：Cloudflare Pages 用的 deploy/_headers，照 Cloudflare 文件的比對規則送（scripts/cfheaders.mjs）。
// 這是本機模擬，不是真的部署到 Cloudflare：真的部署要專案擁有者登入自己的帳號（docs/DEPLOYMENT.md）。
test('Cloudflare 的 _headers：每種檔案都拿到安全標頭；離線快取打開時的標頭和主機一樣；上課畫面、診斷頁沒有違反政策', async ({ page, browser }) => {
  const { rules, errors } = parseHeaders(readFileSync('deploy/_headers', 'utf8'));
  expect(errors).toEqual([]);
  // 本機測試伺服器是 http：upgrade-insecure-requests 會把轉址升級成 https 而連不上，只在這個測試拿掉（正式網站全程 https，沒有影響）
  const cf = await serve((path: string) => { const h = headersFor(rules, path); h['content-security-policy'] = h['content-security-policy'].replace(/; upgrade-insecure-requests$/, ''); return h; }, true);
  try {
    const sw = readFileSync('dist/sw.js', 'utf8'), files = (JSON.parse(/const FILES = (\[.*?\]);/.exec(sw)![1]) as { url: string }[]).map((f) => f.url);
    for (const f of ['index.html', 'diag.html', ...files.filter((u) => /\.(js|css|wasm|task|tflite)$/.test(u))]) {
      const res = await fetch(new URL(f, cf.url.replace('localhost', '127.0.0.1'))); // 網頁會先轉址（308）再拿到內容
      for (const [k, v] of Object.entries(H)) expect(res.headers.get(k), `${f} ${k}`).toBe(k === 'Content-Security-Policy' ? v.replace(/; upgrade-insecure-requests$/, '') : v);
      expect(headersFor(rules, new URL(res.url).pathname)['content-security-policy'], f).toBe(H['Content-Security-Policy']); // 檔案本身寫的是完整的
      expect(res.headers.get('cache-control'), f).toBe(f.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    }
    // CI 的 Linux 版 Chrome 沒有藍牙與系統分享，看到這兩個名稱會報「不認得」：是那台瀏覽器沒有這功能（本來就用不到），不是違反政策。
    // 只放過這兩個名稱；其他不認得的名稱（例如打錯字）照樣算失敗。
    const platformOnly = /Unrecognized feature: '(bluetooth|web-share)'/;
    const bad: string[] = []; page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Permissions.policy|Trusted Type/i.test(t) && !platformOnly.test(t)) bad.push(t.slice(0, 200)); });
    await page.goto(cf.url); await expect(page.locator('#home-actions [data-quick]').first()).toBeVisible();
    // 相機、麥克風：只查 Permissions-Policy 允不允許，不真的打開裝置（測試機是有實體鏡頭的 Mac，打開會跳系統權限視窗）
    expect(await page.evaluate(() => { const p = (document as any).featurePolicy ?? (document as any).permissionsPolicy; return ['camera', 'microphone', 'fullscreen', 'geolocation', 'display-capture'].map((f) => p.allowsFeature(f)); })).toEqual([true, true, true, false, false]);
    await page.goto(`${cf.url}diag.html`); await expect(page.locator('h1')).toHaveText('裝置診斷'); await expect(page.locator('#d-record')).not.toBeEmpty();
    expect(new URL(page.url()).pathname).toBe('/diag'); // 照 Cloudflare 的規則被轉到沒有 .html 的網址
    expect(bad).toEqual([]);
    // 離線快取：Service Worker 回的標頭（從 deploy/headers.json 內建）要和主機給的一樣
    const ctx = await browser.newContext({ serviceWorkers: 'allow' }); await noOpening(ctx); const p = await ctx.newPage(), url = cf.url.replace('localhost', 'pe.localhost');
    await p.goto(url); await p.evaluate(() => navigator.serviceWorker.ready.then(() => 1)); await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    const viaSw = await p.evaluate(async (names) => { const r = await fetch('./index.html'); return Object.fromEntries(names.map((n) => [n, r.headers.get(n)])); }, Object.keys(H));
    expect(viaSw).toEqual(H);
    // 離線：沒有 .html 的網址（Cloudflare 轉過去的）也由 Service Worker 從快取給
    await ctx.setOffline(true);
    await p.goto(`${url}diag`); await expect(p.locator('h1')).toHaveText('裝置診斷');
    await p.goto(url); await expect(p.locator('#home-actions [data-quick]').first()).toBeVisible();
    await ctx.close();
  } finally { cf.s.closeAllConnections(); cf.s.close(); }
});
