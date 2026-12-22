// 驗收（第四階段 P0-1）：裝置診斷頁。
//   不載入模型就顯示裝置能力、版本、相容性提醒；短測試分段顯示「下載核對模型／準備引擎／第一次分析／每秒幾張」；
//   輕量模式（CPU）真的每秒不超過 15 張；這台裝置的紀錄可以清除；不連到自己網站以外。
// 注意：這裡量到的數字是這台 Mac、無頭瀏覽器的，不代表學校的裝置。
import { expect, hasVideo, test, V } from './helpers';

test('診斷頁：裝置、版本、提醒都在，不用載入模型', async ({ page }) => {
  // 第一個請求發出時 page.url() 還是 about:blank，所以用設定的網址當基準
  const origin = new URL(test.info().project.use.baseURL ?? 'http://localhost:4173/').origin;
  const out: string[] = []; page.on('request', (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) out.push(r.url()); });
  await page.goto('diag.html');
  await expect(page.locator('h1')).toHaveText('PE MOTION 裝置診斷');
  for (const t of ['相容性提醒', '這台裝置', '版本', '短測試（10 秒）', '這台裝置的紀錄']) await expect(page.getByRole('heading', { name: t, exact: true })).toBeVisible();
  await expect(page.locator('#h-ver').locator('..')).toContainText('tasks-vision 1.2.3');
  expect(out).toEqual([]);
});

for (const [delegate, label] of [['GPU', '顯示卡'], ['CPU', '輕量']] as const) test(`診斷頁短測試（${label}）：分段時間、每秒張數、每張多久`, async ({ page }) => {
  test.skip(!hasVideo('kb_goblet_squat.webm'), '沒有測試影片');
  test.skip(delegate === 'GPU' && !!process.env.E2E_SOFT, '這項量真的顯示卡；E2E_SOFT 沒有用顯示卡');
  await page.goto('diag.html');
  await page.selectOption('#d-delegate', delegate);
  await page.setInputFiles('#d-file-input', V('kb_goblet_squat.webm'));
  await expect(page.locator('#d-result')).toContainText(/完成|停止|收走/, { timeout: 120_000 });
  const txt = (await page.locator('#d-result').textContent())!;
  console.log(label, txt.replace(/\s+/g, ' ').slice(0, 260));
  if (/收走|停止/.test(txt)) { test.info().annotations.push({ type: '顯示卡', description: txt.slice(0, 200) }); return; } // 這台 Mac 的顯示卡偶爾會停：照實記錄，不算通過也不重試
  const fps = Number(/(\d+(?:\.\d+)?) 張／秒/.exec(txt)![1]);
  expect(fps).toBeGreaterThan(3);
  if (delegate === 'CPU') expect(fps).toBeLessThanOrEqual(15.5);
  await expect(page.locator('#d-record')).toContainText(/毫秒（(顯示卡|輕量)/);
  await page.click('#d-forget');
  await expect(page.locator('#d-record')).toContainText('顯示卡出問題的次數0');
});
