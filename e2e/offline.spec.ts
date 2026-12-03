// 驗收：離線。沒有全部下載並核對完成之前不能說可以離線；下載完之後，把伺服器整個關掉（不是模擬斷網），重新開啟要能走到對位。
// 預設自己開一個靜態伺服器，用 pe.localhost 開（不是 localhost，所以 App 把它當成網站版）。E2E_URL 有設時改測正式網站，用瀏覽器的離線模式。
/// <reference types="node" />
import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { expect, hasVideo, openFile, test, text } from './helpers';

const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const serve = (): Promise<Server> => new Promise((res) => {
  const s = createServer(async (q, r) => {
    const p = normalize(decodeURIComponent(new URL(q.url!, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
    try { const b = await readFile(join('dist', p)); r.writeHead(200, { 'content-type': MIME[extname(p)] ?? 'application/octet-stream' }).end(b); } catch { r.writeHead(404).end(); }
  }).listen(0, '127.0.0.1', () => res(s));
});

test.use({ serviceWorkers: 'allow' });
test('離線：下載前說還不能離線；下載並核對後，沒有伺服器也能開、能載入模型', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit' && !process.env.E2E_URL, 'WebKit 不認 pe.localhost，改用正式網站測');
  const server = process.env.E2E_URL ? null : await serve();
  const url = process.env.E2E_URL ?? `http://pe.localhost:${(server!.address() as { port: number }).port}/`;
  await page.goto(url);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => 1));
  await page.click('#btn-help');
  const panel = page.locator('#help-dialog');
  await expect(panel).toContainText('還不能離線使用', { timeout: 30_000 });
  await expect(panel).not.toContainText('可以離線使用。');
  await page.click('#off-dl');
  await expect(panel).toContainText('這台裝置可以離線使用', { timeout: 200_000 });
  console.log((await panel.textContent())!.match(/\d+ 個檔案（\d+ MB）/)?.[0]);

  if (server) { server.closeAllConnections(); await new Promise((r) => server.close(r)); await expect(fetch(url.replace('pe.localhost', '127.0.0.1'))).rejects.toThrow(); }
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#btn-primary')).toBeVisible();
  expect(await text(page, 'btn-primary')).not.toBe('');
  await page.click('#btn-help');
  await expect(panel).toContainText('這台裝置可以離線使用', { timeout: 30_000 });
  await page.keyboard.press('Escape');
  if (hasVideo('kb_goblet_squat.webm')) await openFile(page, 'kb_goblet_squat.webm'); // 走到對位 = 姿態模型和 wasm 都從快取載入
});
