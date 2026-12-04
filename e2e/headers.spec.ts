// 驗收：照 deploy/headers.json 設定標頭的主機上，整個流程照常，而且標頭真的有作用。
// 重要：正式網站在 GitHub Pages，不能設標頭，所以這裡通過「不代表」正式網站有這些保護。最後一項把這個差別寫成測試。
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { expect, hasVideo, openFile, test } from './helpers';

test.skip(({ browserName }) => browserName === 'webkit' || !!process.env.E2E_URL, '只在本機 Chrome 測');
const H = Object.fromEntries(Object.entries(JSON.parse(readFileSync('deploy/headers.json', 'utf8')) as Record<string, string>).filter(([k]) => k !== '//'));
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
const serve = async (headers: Record<string, string>) => {
  const s = createServer((q, r) => {
    const path = decodeURIComponent(new URL(q.url!, 'http://x').pathname);
    if (path === '/embed.html') { r.writeHead(200, { 'content-type': 'text/html' }).end(`<title>別人的網站</title><iframe id=f src="${new URL(q.url!, 'http://x').searchParams.get('u')}" width=900 height=600 allow="camera"></iframe>`); return; }
    const p = normalize(path).replace(/^\/+/, '') || 'index.html';
    let b: Buffer; try { b = readFileSync(join('dist', p)); } catch { r.writeHead(404, headers).end(); return; }
    r.writeHead(200, { ...headers, 'content-type': MIME[extname(p)] ?? 'application/octet-stream' }).end(b);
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
  await page.click('#btn-action'); await page.locator('.a-card[data-id=bb_dribble]').click();
  if (hasVideo('kb_goblet_squat.webm')) { await openFile(page, 'kb_goblet_squat.webm'); await page.click('#mode [data-mode=teacher]'); await page.locator('#detail summary', { hasText: '效能' }).click(); await page.waitForFunction(() => /球體推論\s*[1-9]/.test(document.getElementById('t-perf')!.textContent!), null, { timeout: 60_000 }); }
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
