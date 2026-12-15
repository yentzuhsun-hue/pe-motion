// 驗收（模擬手機 412×690：觸控、兩個假鏡頭，測試影片冒充鏡頭；不是實機，前後鏡頭、轉向、全螢幕都要在真的手機上再看）：
// 對位時有「前後鏡頭」「轉橫的」，按了會改要後鏡頭、記住、重新對位；不能鎖定方向的瀏覽器說明怎麼轉；做的時候（錄示範時）收起來。
// 「怎麼做」從練習設定頁、對位卡片都打得開；學生練習模式也能錄老師示範，錄好之後在「怎麼做」裡看。
import type { Page } from '@playwright/test';
import { expect, fakeCamera, hasVideo, test, text, toSetup, V, waitState } from './helpers';

const CAM = 'ho_wm_back_squat.webm'; // 直拍、全身入鏡，鏡頭模式對位得過（kb_goblet 的人太小，會一直說「往前一步」）
test.skip(() => !hasVideo(CAM), '沒有測試影片');
test.use({ viewport: { width: 412, height: 690 }, hasTouch: true });

/** 假裝有前、後兩個鏡頭，並記下每次要的是哪一邊 */
async function twoCameras(page: Page, baseURL: string): Promise<void> {
  await fakeCamera(page, V(CAM), baseURL);
  await page.addInitScript(() => {
    const md = MediaDevices.prototype, gum = md.getUserMedia;
    md.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'front', label: '前鏡頭', groupId: '' }, { kind: 'videoinput', deviceId: 'back', label: '後鏡頭', groupId: '' }] as MediaDeviceInfo[];
    md.getUserMedia = async function (c?: MediaStreamConstraints) {
      const v = c?.video as MediaTrackConstraints | undefined;
      (window as unknown as { __asked: string[] }).__asked = [...((window as unknown as { __asked?: string[] }).__asked ?? []), String(v?.facingMode ?? '')];
      return gum.call(this, c);
    };
  });
}

test('對位時換前後鏡頭、轉向：改要後鏡頭、記住設定、重新對位', async ({ page, baseURL }) => {
  await twoCameras(page, baseURL!);
  await page.goto(baseURL!);
  await toSetup(page);
  await page.tap('#btn-open');
  await waitState(page, 'align');
  const facing = page.locator('#btn-facing');
  await expect(facing).toBeVisible();
  await expect(facing).toHaveAttribute('aria-label', '換成後鏡頭');
  await facing.tap();
  await page.waitForFunction(() => ((window as unknown as { __asked?: string[] }).__asked ?? []).includes('environment'));
  await waitState(page, 'align');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pe-motion.settings') ?? '{}').facing)).toBe('environment');
  await expect(facing).toHaveAttribute('aria-label', '換成前鏡頭');

  // 轉向：觸控為主的裝置才有。電腦版瀏覽器不能鎖定方向，會說明怎麼自己轉
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const orient = page.locator('#btn-orient');
  if (coarse) {
    await expect(orient).toHaveText('轉橫的');
    await orient.tap();
    await page.waitForFunction(() => !!document.querySelector('#ask-dialog[open]') || screen.orientation?.type.startsWith('landscape'));
    if (await page.locator('#ask-dialog[open]').isVisible()) {
      await expect(page.locator('#ask-dialog')).toContainText('請把手機轉成橫的');
      await page.locator('#ask-dialog[open] button').last().tap();
    }
  } else await expect(orient).toBeHidden();
  // 換鏡頭之後從對位重新開始（測試影片一直在蹲，重新量身高要等它站直，這裡不等到「可以開始」）
  await expect(page.locator('#align')).toBeVisible();
});

test('怎麼做：設定頁、對位卡片都打得開；學生練習也能錄老師示範，錄好在這裡看', async ({ page, baseURL }) => {
  await twoCameras(page, baseURL!);
  await page.goto(baseURL!);
  await toSetup(page);
  await page.tap('#btn-howto');
  const dlg = page.locator('#howto-dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('h2')).toHaveText('深蹲：怎麼做');
  await expect(dlg.locator('.howto-steps li')).toHaveCount(4);
  await expect(dlg.locator('.howto-points li').first()).toContainText('膝蓋往外推');
  // 身體怎麼擺：關鍵姿勢圖（站好、最低點、最低點正面），每張都有「部位：怎麼放」
  await expect(dlg.locator('.pose-card')).toHaveCount(3);
  await expect(dlg.locator('.pose-card svg.pose-svg').first()).toBeVisible();
  await expect(dlg.locator('.pose-card').nth(1)).toContainText('膝蓋彎到約 90 度');
  await expect(dlg.locator('.pose-card .pf-arc-t').first()).toContainText('°');
  await expect(dlg).toContainText('開相機之後');
  await expect(dlg.locator('#howto-record')).toHaveCount(0);
  await dlg.locator('#howto-close').tap();
  await expect(dlg).toBeHidden();

  await page.tap('#btn-open');
  await waitState(page, 'align');
  await page.tap('#align-howto');
  await expect(dlg.locator('#howto-record')).toBeVisible();
  await dlg.locator('#howto-record').tap();
  await expect(dlg).toBeHidden();
  await page.waitForFunction(() => /開始示範/.test(document.getElementById('btn-primary')?.textContent ?? ''), null, { timeout: 30_000 });
  await expect(page.locator('#btn-demo-clip')).toBeVisible(); // 錄到一半可以取消
  await page.tap('#btn-primary');
  // 做的時候不能換鏡頭、轉向（位置和身高比例都不能用了）
  await waitState(page, 'running');
  await expect(page.locator('#btn-facing')).toBeHidden();
  await expect(page.locator('#btn-orient')).toBeHidden();
  await expect(page.locator('#align-howto')).toBeHidden();
  // 錄好：學生練習模式沒有參考畫面，直接播一次示範；不算進這位同學的次數
  await expect(page.locator('#clip-layer')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('#an-feedback')).toBeHidden();
  expect(await text(page, 'reps')).toBe('0');
  await page.tap('#an-close');
  await waitState(page, 'align');
  await page.tap('#align-howto');
  const watch = dlg.locator('[data-watch]');
  await expect(watch).toHaveText('看老師示範 1');
  await watch.tap();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#clip-layer')).toBeVisible();
});
