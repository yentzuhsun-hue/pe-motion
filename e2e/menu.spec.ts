// 驗收（第四階段 P1-6、P1-7）：動作選單依驗證程度分區、實驗中清楚標示、卡片列出拍攝角度／看不看球／每秒張數／回饋／不判定的事；
// 收藏與最近用過；相機關著時的上課步驟與站位圖；遠距大字；不開相機的老師觀察記錄（P1-10）。全部不用鏡頭。
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './helpers';

test('動作選單：依驗證程度分區，實驗中的動作有標記；卡片資訊齊全；學生模式不出現「推估」', async ({ page }) => {
  await page.goto('./');
  await page.click('#btn-action');
  const dlg = page.locator('#picker-dialog');
  await expect(dlg.locator('.tab[aria-selected=true]')).toHaveText('全部'); // 沒有收藏：照舊開「全部」
  await expect(dlg.locator('.pk-sec')).toHaveText([/比對過次數/, /少數影片看過/, /實驗中/]);
  const exp = dlg.locator('.a-card.experimental');
  expect(await exp.count()).toBeGreaterThan(5);
  for (const c of await exp.all()) await expect(c.locator('.exp-badge')).toHaveText('實驗中');
  const squat = dlg.locator('.a-card[data-id=squat]');
  await expect(squat).toContainText('斜 45 度拍'); await expect(squat).toContainText('只看身體'); await expect(squat).toContainText('回饋 4 項');
  await expect(squat).toContainText('不判定：兩腳實際出力是否平均'); await expect(squat.locator('.lv')).toContainText('不是獨立驗證');
  await expect(dlg.locator('.a-card[data-id=bd_overhead]')).toContainText('每秒至少 20 張');
  await expect(dlg.locator('.a-card[data-id=bb_dribble]')).toContainText('要看到球');
  expect(await dlg.textContent()).not.toMatch(/推估|信心|偵測失敗/);
  await page.screenshot({ path: 'docs/audit/menu-1366.jpg', type: 'jpeg', quality: 72 });
});

test('教師模式：卡片列出每一種資訊類型的項數', async ({ page }) => {
  await page.goto('./');
  await page.click('#mode [data-mode=teacher]');
  await page.click('#btn-action');
  await expect(page.locator('#picker-dialog .a-card[data-id=squat] .fb')).toHaveText('回饋 4 項：模型推估 2、觀察提示 2');
});

test('收藏與最近用過：收藏後下次先開「常用」；最近用過的動作在裡面；重新整理還在', async ({ page }) => {
  await page.goto('./');
  await page.click('#btn-action');
  await page.locator('#picker-dialog .a-card[data-id=pushup]').click();
  await page.click('#btn-action');
  await page.locator('#picker-dialog .a-fav[data-fav=plank]').click();
  await expect(page.locator('#picker-dialog .a-fav[data-fav=plank]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.click('#btn-action');
  const dlg = page.locator('#picker-dialog');
  await expect(dlg.locator('.tab[aria-selected=true]')).toHaveText('★ 常用');
  await expect(dlg.locator('.pk-sec')).toHaveText(['收藏', '最近用過']);
  await expect(dlg.locator('.grid-cards').first().locator('.a-card')).toHaveAttribute('data-id', 'plank');
  await expect(dlg.locator('.grid-cards').nth(1).locator('.a-card[data-id=pushup]')).toBeVisible();
  await dlg.locator('.a-fav[data-fav=plank]').click();
  await expect(dlg.locator('.pk-sec')).toHaveText(['最近用過']);
});

test('相機關著：五個上課步驟、站位圖跟著動作換；按鈕轉到換動作與用影片', async ({ page }) => {
  await page.goto('./');
  const setup = page.locator('#setup');
  await expect(setup.locator('.setup-steps li')).toHaveCount(5);
  await expect(setup).toContainText('動作：深蹲');
  await expect(setup.locator('.setup-fig')).toHaveAttribute('aria-label', /斜 45 度面向鏡頭/);
  await setup.locator('[data-setup=action]').click();
  await page.locator('#picker-dialog .a-card[data-id=pushup]').click();
  await expect(setup).toContainText('動作：伏地挺身');
  await expect(setup.locator('.setup-fig')).toHaveAttribute('aria-label', /側身對鏡頭/);
  const chooser = page.waitForEvent('filechooser');
  await setup.locator('[data-setup=file]').click();
  await chooser;
});

test('遠距大字：全螢幕、次數放大、其他工具收起來；再按一次恢復', async ({ page }) => {
  await page.goto('./');
  const big = page.locator('.count .big span').first();
  const before = await big.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  await page.click('#btn-far');
  await expect(page.locator('#btn-far')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => big.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThan(before);
  await expect(page.locator('#btn-settings')).toBeHidden();
  await page.click('#btn-far');
  await expect(page.locator('#btn-settings')).toBeVisible();
});

test('老師觀察記錄（不開相機）：不要求相機；記錄進報告標成老師觀察、不算進系統合計；對話框通過自動無障礙檢查', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __gum: number }; w.__gum = 0;
    if (window.MediaDevices) MediaDevices.prototype.getUserMedia = async () => { w.__gum++; throw new DOMException('不該要求相機', 'NotAllowedError'); };
  });
  await page.goto('./');
  await page.click('#setup [data-setup=observe]');
  const dlg = page.locator('#observe-dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('深蹲');
  await expect(dlg.locator('#o-count')).toHaveText('還沒有記錄');
  await dlg.locator('[data-check]').first().click();
  await expect(dlg.locator('[data-check]').first()).toHaveAttribute('aria-pressed', 'true');
  await dlg.locator('#o-bad').click();
  await expect(dlg.locator('[data-check]').first()).toHaveAttribute('aria-pressed', 'false'); // 記完就清掉勾選
  await dlg.locator('#o-ok').click(); await dlg.locator('#o-ok').click();
  await expect(dlg.locator('#o-count')).toHaveText('已記錄 3 下：做到了 2、待改善 1');
  await dlg.locator('#o-undo').click();
  await expect(dlg.locator('#o-count')).toHaveText('已記錄 2 下：做到了 1、待改善 1');
  const v = (await new AxeBuilder({ page }).include('#observe-dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((x) => x.id);
  expect(v).toEqual([]);
  await page.screenshot({ path: 'docs/audit/observe-1280.jpg', type: 'jpeg', quality: 72 });
  await dlg.locator('#o-close').click();
  await page.click('#btn-report');
  const rd = page.locator('#report-dialog');
  await expect(rd.locator('.observed-box')).toContainText('1 位、2 下（做到了 1、待改善 1）');
  await expect(rd.locator('.stat').nth(1)).toContainText('0'); // 系統判定的嘗試次數不含老師觀察
  await expect(rd.locator('tr.observed .tag')).toHaveText('老師觀察');
  expect(await page.evaluate(() => (window as unknown as { __gum: number }).__gum), '要求了相機').toBe(0);
});
