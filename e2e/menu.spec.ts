// 驗收（第四階段 P1-6、P1-7）：動作選單依驗證程度分區、實驗中清楚標示、卡片列出拍攝角度／看不看球／每秒張數／回饋／不判定的事；
// 收藏與最近用過（首頁的卡片順序）；練習設定的站位圖；首頁到相機授權的點按次數；遠距大字；不開相機的老師觀察記錄（P1-10）。都不用真的鏡頭。
import AxeBuilder from '@axe-core/playwright';
import { expect, hasVideo, openFile, openPage, setMode, test, toSetup, waitState } from './helpers';

test('動作選單：依驗證程度分區，實驗中的動作有標記；卡片資訊齊全；學生模式不出現「推估」', async ({ page }) => {
  await page.goto('./');
  await toSetup(page);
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
  await expect(dlg.locator('.a-card[data-id=bs_pitch]')).toContainText('每秒至少 20 張');
  await expect(dlg.locator('.a-card[data-id=bb_dribble]')).toContainText('要看到球');
  expect(await dlg.textContent()).not.toMatch(/推估|信心|偵測失敗/);
  await page.screenshot({ path: 'docs/audit/menu-1366.jpg', type: 'jpeg', quality: 72 });
});

test('教師模式：卡片列出每一種資訊類型的項數', async ({ page }) => {
  await page.goto('./');
  await setMode(page, 'teacher');
  await page.click('#btn-action');
  await expect(page.locator('#picker-dialog .a-card[data-id=squat] .fb')).toHaveText('回饋 4 項：模型推估 2、觀察提示 2');
});

test('收藏與最近用過：收藏後下次先開「常用」；最近用過的動作在裡面；重新整理還在；首頁的卡片先列收藏', async ({ page }) => {
  await page.goto('./');
  await toSetup(page);
  await page.click('#btn-action');
  await page.locator('#picker-dialog .a-card[data-id=pushup]').click();
  await expect(page.locator('#action-name')).toHaveText('伏地挺身'); // 選好回到練習設定
  await page.click('#btn-action');
  await page.locator('#picker-dialog .a-fav[data-fav=plank]').click();
  await expect(page.locator('#picker-dialog .a-fav[data-fav=plank]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await page.reload();
  // 重新整理一律回首頁；卡片順序：收藏在前、最近用過在後
  await expect(page.locator('#home-actions [data-quick]').first()).toHaveAttribute('data-quick', 'plank');
  await expect(page.locator('#home-actions [data-quick]').nth(1)).toHaveAttribute('data-quick', 'pushup');
  await page.locator('#home-actions [data-quick=pushup]').click();
  await expect(page.locator('#action-name')).toHaveText('伏地挺身');
  await page.click('#btn-action');
  const dlg = page.locator('#picker-dialog');
  await expect(dlg.locator('.tab[aria-selected=true]')).toHaveText('★ 常用');
  await expect(dlg.locator('.pk-sec')).toHaveText(['收藏', '最近用過']);
  await expect(dlg.locator('.grid-cards').first().locator('.a-card')).toHaveAttribute('data-id', 'plank');
  await expect(dlg.locator('.grid-cards').nth(1).locator('.a-card[data-id=pushup]')).toBeVisible();
  await dlg.locator('.a-fav[data-fav=plank]').click();
  await expect(dlg.locator('.pk-sec')).toHaveText(['最近用過']);
});

test('練習設定：站位圖跟著動作換；換動作、用影片', async ({ page }) => {
  await page.goto('./');
  await toSetup(page);
  await expect(page.locator('#action-name')).toHaveText('深蹲');
  await expect(page.locator('#setup-fig .setup-fig')).toHaveAttribute('aria-label', /斜 45 度面向鏡頭/);
  await page.click('#btn-action');
  await page.locator('#picker-dialog .a-card[data-id=pushup]').click();
  await expect(page.locator('#action-name')).toHaveText('伏地挺身');
  await expect(page.locator('#setup-fig .setup-fig')).toHaveAttribute('aria-label', /側身對鏡頭/);
  const chooser = page.waitForEvent('filechooser');
  await page.click('#btn-source');
  await chooser;
});

test('首頁到相機授權：任何一張卡片都是兩下（卡片 → 開啟相機）', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __gum: number }; w.__gum = 0;
    if (window.MediaDevices) MediaDevices.prototype.getUserMedia = async () => { w.__gum++; throw new DOMException('測試：拒絕', 'NotAllowedError'); };
  });
  await page.goto('./');
  await page.locator('#home-actions [data-quick]').first().click();
  await page.click('#btn-open');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __gum: number }).__gum)).toBe(1);
  await expect(page.locator('#align-title')).toHaveText('請允許使用鏡頭');
  await expect(page.locator('#live-status')).toContainText('不能開始');
  // 拒絕後按返回：回到練習設定，不會卡在即時分析
  await page.click('#btn-live-back');
  await expect.poll(() => page.evaluate(() => document.body.dataset.screen)).toBe('setup');
  await page.reload();
  await page.locator('#home-actions [data-quick=squat]').click();
  await page.click('#btn-open');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __gum: number }).__gum)).toBe(1); // 重新整理後重新計
});

test('遠距大字：全螢幕、次數放大、其他工具收起來；再按一次恢復', async ({ page }) => {
  test.skip(!hasVideo('kb_goblet_squat.webm'), '沒有測試影片');
  await page.goto('./');
  await openFile(page, 'kb_goblet_squat.webm');
  await page.click('#btn-primary');
  await waitState(page, 'running');
  const big = page.locator('.count .big span').first();
  const before = await big.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  await page.click('#btn-far');
  await expect(page.locator('#btn-far')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => big.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThan(before);
  await expect(page.locator('#btn-skeleton')).toBeHidden();
  await page.click('#btn-far');
  await expect(page.locator('#btn-skeleton')).toBeVisible();
});

test('老師觀察記錄（不開相機）：不要求相機；記錄進報告標成老師觀察、不算進系統合計；對話框通過自動無障礙檢查', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __gum: number }; w.__gum = 0;
    if (window.MediaDevices) MediaDevices.prototype.getUserMedia = async () => { w.__gum++; throw new DOMException('不該要求相機', 'NotAllowedError'); };
  });
  await page.goto('./');
  await toSetup(page);
  await page.locator('details.more-settings summary').click();
  await page.click('#btn-observe');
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
  await openPage(page, '#btn-report');
  const rd = page.locator('#report-dialog');
  await expect(rd.locator('.observed-box')).toContainText('1 位、2 下（做到了 1、待改善 1）');
  await expect(rd.locator('.stat').nth(1)).toContainText('0'); // 系統判定的嘗試次數不含老師觀察
  await expect(rd.locator('tr.observed .tag')).toHaveText('老師觀察');
  expect(await page.evaluate(() => (window as unknown as { __gum: number }).__gum), '要求了相機').toBe(0);
});

// 2026-12-28 瀏覽器的 close 事件會晚一點才到：紀錄頁 → 課堂與資料 → 馬上返回，紀錄頁已經又打開了，
// 遲到的那一次被當成「使用者關掉紀錄頁」，多退一層回到首頁。這裡在同一個工作裡做完，每次都是這個順序
test('很快地返回：只退一層，回到課堂紀錄，焦點在鎖頭', async ({ page }) => {
  await page.goto('./');
  await openPage(page, '#btn-report');
  await page.evaluate(() => {
    const b = document.getElementById('btn-class')!; b.focus(); b.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });
  await page.waitForTimeout(300); // 等遲到的通知都到齊
  expect(await page.evaluate(() => [document.body.dataset.screen, document.activeElement!.id, [...document.querySelectorAll('dialog[open]')].map((d) => d.id).join()])).toEqual(['records', 'btn-class', 'report-dialog']);
  // 再返回一次才是首頁；瀏覽器的上一頁也跟得上
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => [document.body.dataset.screen, location.hash].join())).toBe('home,');
});
