// 驗收（第四階段 P0-3）：舊網址退場。
//   舊網址（模擬 GitHub Pages 的 /proj-a/）先是現在這一版、裝好離線版、有設定；換成 scripts/retire.mjs 產生的退場版之後：
//   沒在上課的分頁自己換成搬家說明頁；舊網址的 Service Worker 解除註冊、離線快取刪掉；
//   這台裝置的資料不會被自動刪掉、也不會送到新網址，老師按了「確定清除」才清，而且只清 pe-motion. 開頭的項目。
// 注意：「舊版」用的是現在建置的 dist/，不是正式網站上的 v0.3.1；兩版送出的換版訊息相同（{type:'activate'}），但沒有實際拿 v0.3.1 測。
/// <reference types="node" />
import { execFileSync } from 'node:child_process';
import { expect, noOpening, test } from './helpers';
import { Site } from './site';

test.use({ serviceWorkers: 'allow' });
test.skip(({ browserName }) => browserName === 'webkit' || !!process.env.E2E_URL, 'WebKit 不認 pe.localhost；只在本機測');
const NEW = 'https://pe-motion-new.example/';

test('舊網址換成退場版：自動移除離線版；資料留給老師決定，不送到新網址', async ({ page }) => {
  execFileSync('node', ['scripts/retire.mjs', NEW, 'retire-dist']);
  const site = await new Site().open();
  const far: string[] = []; page.on('request', (r) => { if (r.url().startsWith(NEW)) far.push(r.url()); });
  await page.goto(site.url);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => 1));
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.evaluate(() => { localStorage.setItem('pe-motion.settings', '{"theme":"dark"}'); localStorage.setItem('other-project.key', 'keep'); });
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).filter((n) => n.startsWith('pe-motion@/proj-a/|')).length)).toBeGreaterThan(0);

  site.dir = 'retire-dist'; // 主機上的舊網址換成退場版
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PE MOTION 已經搬家', { timeout: 30_000 }); // 沒在上課：自己換過去
  await expect(page.locator('#new-url')).toHaveAttribute('href', NEW);
  await expect(page.locator('#sw')).toHaveText('這個舊網址的離線版已經移除。');
  expect(await page.evaluate(async () => ({ regs: (await navigator.serviceWorker.getRegistrations()).length, caches: (await caches.keys()).filter((n) => n.startsWith('pe-motion@/proj-a/|')) }))).toEqual({ regs: 0, caches: [] });

  // 資料還在，等老師決定
  await expect(page.locator('#data-count')).toContainText('還存有 1 項資料');
  expect(await page.evaluate(() => localStorage.getItem('pe-motion.settings'))).not.toBeNull();
  await page.click('#clear');
  await page.click('#no');
  expect(await page.evaluate(() => localStorage.getItem('pe-motion.settings'))).not.toBeNull();
  await page.click('#clear');
  await page.click('#yes');
  await expect(page.locator('#data-count')).toHaveText('已經清除這台裝置在舊網址的資料。');
  expect(await page.evaluate(() => [localStorage.getItem('pe-motion.settings'), localStorage.getItem('other-project.key')])).toEqual([null, 'keep']);

  // 舊網址的其他網頁、找不到的網址也是同一頁
  await page.goto(`${site.url}diag.html`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PE MOTION 已經搬家');
  expect(far).toEqual([]); // 沒有任何東西送到新網址
  await site.close();
});

test('搬家提示（過渡期）：建置時設 PE_MOVED_TO 才出現；不是 https 就建置失敗', async ({ page }) => {
  test.setTimeout(180_000);
  const vite = (env: Record<string, string>, out: string) => execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { env: { ...process.env, ...env }, stdio: 'pipe' });
  expect(() => vite({ PE_MOVED_TO: 'http://pe-motion-new.example/' }, 'dist-moved')).toThrow(/不是安全的 https 網址/);
  vite({ PE_MOVED_TO: NEW }, 'dist-moved');
  const site = await new Site().open();
  await page.goto(site.url);
  await expect(page.locator('#moved')).toBeHidden(); // 一般建置：不顯示
  site.dir = 'dist-moved';
  const ctx = await page.context().browser()!.newContext({ serviceWorkers: 'block' }); await noOpening(ctx); const p2 = await ctx.newPage();
  await p2.goto(site.url);
  await expect(p2.locator('#moved')).toContainText('網站搬家了');
  await expect(p2.locator('#moved')).toContainText('不會自動搬過去');
  await expect(p2.locator('#moved a')).toHaveAttribute('href', NEW);
  await p2.screenshot({ path: 'docs/audit/moved-notice.jpg', quality: 70 });
  await ctx.close(); await site.close();
});
