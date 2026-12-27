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
  // 換成功（新的鏡頭有畫面）之後才記住
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('pe-motion.settings') ?? '{}').facing === 'environment');
  await expect(facing).toHaveAttribute('aria-label', '換成前鏡頭');
  // 測試影片當成的鏡頭不能縮放、也沒有超廣角：不出現縮放按鈕
  await expect(page.locator('#btn-zoom')).toBeHidden();
  // 記下鏡頭實際給的解析度（不是要求的 1280×720）
  await expect(page.locator('#align-cam')).toHaveAttribute('data-cam', new RegExp(await page.evaluate(() => { const v = document.getElementById('video') as HTMLVideoElement; return `${v.videoWidth}×${v.videoHeight}`; })));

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

test('換鏡頭失敗（後鏡頭打不開）：開回原本的鏡頭、設定不記住失敗的那一邊、說明換不過去', async ({ page, baseURL }) => {
  await twoCameras(page, baseURL!);
  await page.addInitScript(() => {
    const md = MediaDevices.prototype, gum = md.getUserMedia;
    md.getUserMedia = async function (c?: MediaStreamConstraints) {
      if ((c?.video as MediaTrackConstraints | undefined)?.facingMode === 'environment') {
        (window as unknown as { __denied: number }).__denied = ((window as unknown as { __denied?: number }).__denied ?? 0) + 1;
        throw new DOMException('Could not start video source', 'NotReadableError');
      }
      return gum.call(this, c);
    };
  });
  await page.goto(baseURL!);
  await toSetup(page);
  await page.tap('#btn-open');
  await waitState(page, 'align');
  await page.locator('#btn-facing').tap();
  // 報讀軟體馬上唸；對位卡片在下一張畫面分析完才換字（這台 Mac 的顯示卡常在這時候重設、停一下，所以不等卡片）
  await expect(page.locator('#live-text')).toHaveText('換不到後鏡頭，繼續用原本的鏡頭');
  await waitState(page, 'align');
  // 前鏡頭 → 後鏡頭（打不開，試了一次）→ 開回前鏡頭
  expect(await page.evaluate(() => (window as unknown as { __denied: number }).__denied)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { __asked: string[] }).__asked)).toEqual(['user', 'user']);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pe-motion.settings') ?? '{}').facing ?? 'user')).toBe('user');
  await expect(page.locator('#btn-facing')).toHaveAttribute('aria-label', '換成後鏡頭');
  expect(await page.evaluate(() => (window as unknown as { __stream?: MediaStream }).__stream?.getVideoTracks()[0]?.readyState)).toBe('live');
});

test('鏡頭能縮放（Android 這類）：按「縮放」在 1×、2×、廣角 0.5× 之間換，每次都重新對位；不記住', async ({ page, baseURL }) => {
  await twoCameras(page, baseURL!);
  await page.addInitScript(() => {
    const W = window as unknown as { __zoom: number; __zoomAsked: number[] };
    W.__zoom = 1; W.__zoomAsked = [];
    const T = MediaStreamTrack.prototype, gs = T.getSettings;
    T.getCapabilities = function () { return { zoom: { min: 0.5, max: 4, step: 0.1 } } as MediaTrackCapabilities; };
    T.getSettings = function () { return { ...gs.call(this), zoom: W.__zoom } as MediaTrackSettings; };
    T.applyConstraints = async function (c?: MediaTrackConstraints) {
      const z = (c?.advanced?.[0] as { zoom?: number } | undefined)?.zoom;
      if (z !== undefined) { W.__zoom = z; W.__zoomAsked.push(z); }
    };
  });
  await page.goto(baseURL!);
  await toSetup(page);
  await page.tap('#btn-open');
  await waitState(page, 'align');
  const zoom = page.locator('#btn-zoom');
  await expect(zoom).toHaveText('1×');
  await expect(zoom).toHaveAttribute('aria-label', '鏡頭：1×，按一下換成2×');
  await zoom.tap();
  await expect(zoom).toHaveText('2×');
  await expect(page.locator('#align-cam')).toHaveAttribute('data-cam', /縮放 2×/);
  await zoom.tap();
  await expect(zoom).toHaveText('廣角 0.5×');
  expect(await page.evaluate(() => (window as unknown as { __zoomAsked: number[] }).__zoomAsked)).toEqual([2, 0.5]);
  await waitState(page, 'align');
  expect(await page.evaluate(() => JSON.stringify(localStorage.getItem('pe-motion.settings')).includes('zoom'))).toBe(false);
});

test('語音：設定頁選「慢」就用慢的速度唸；即時畫面一按靜音就停、之後不唸、記住；再按打開', async ({ page, baseURL }) => {
  await twoCameras(page, baseURL!);
  // 記下要唸的句子和速度（不真的出聲）；語音清單空的 = 不指定語音
  await page.addInitScript(() => {
    const W = window as unknown as { __said: [string, number][]; __cancel: number };
    W.__said = []; W.__cancel = 0;
    const P = SpeechSynthesis.prototype;
    P.speak = function (u: SpeechSynthesisUtterance) { W.__said.push([u.text, u.rate]); };
    P.cancel = function () { W.__cancel++; };
    P.getVoices = function () { return []; };
    Object.defineProperty(P, 'pending', { get: () => false });
  });
  const said = () => page.evaluate(() => (window as unknown as { __said: [string, number][] }).__said);
  await page.goto(baseURL!);
  await toSetup(page);
  await page.tap('#voice-rate [data-rate="slow"]');
  await expect(page.locator('#voice-rate [data-rate="slow"]')).toHaveAttribute('aria-checked', 'true');
  await page.tap('#btn-open');
  await waitState(page, 'align');
  const mute = page.locator('#btn-mute');
  await expect(mute).toBeVisible();
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await page.waitForFunction(() => !(document.getElementById('btn-primary') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
  await page.tap('#btn-primary');
  await expect.poll(async () => (await said()).length, { timeout: 30_000 }).toBeGreaterThan(0);
  // 瀏覽器把速度存成 32 位元浮點數（0.85 → 0.8500000238…）
  for (const [, r] of await said()) expect(r).toBeCloseTo(0.85, 5);
  // 靜音：馬上停（cancel）、按鈕變「已靜音」、設定記住；之後不再唸
  const before = await page.evaluate(() => (window as unknown as { __cancel: number }).__cancel);
  await mute.tap();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect(mute).toHaveAttribute('aria-label', '已靜音，按一下打開語音提示');
  expect(await page.evaluate(() => (window as unknown as { __cancel: number }).__cancel)).toBeGreaterThan(before);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pe-motion.settings') ?? '{}').voice)).toBe(false);
  const n = (await said()).length;
  await page.waitForTimeout(4000);
  expect((await said()).length).toBe(n);
  await mute.tap();
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pe-motion.settings') ?? '{}').voice)).toBe(true);
});

test('鏡頭暫時被拿走（來電、別的 App 開相機：track mute）：做到一半先暫停、不出聲、說明；回來後請同學按「繼續」', async ({ page, baseURL }) => {
  await twoCameras(page, baseURL!);
  await page.goto(baseURL!);
  await toSetup(page);
  await page.tap('#btn-open');
  await waitState(page, 'align');
  await page.waitForFunction(() => !(document.getElementById('btn-primary') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
  await page.tap('#btn-primary');
  await waitState(page, 'running');
  const track = (ev: string) => page.evaluate((e) => (window as unknown as { __stream: MediaStream }).__stream.getVideoTracks()[0].dispatchEvent(new Event(e)), ev);
  await track('mute');
  await waitState(page, 'paused');
  await expect(page.locator('#live-text')).toHaveText('鏡頭暫停中：來電或別的 App 正在用鏡頭，結束後回到這裡');
  await track('unmute');
  await expect(page.locator('#live-text')).toHaveText('鏡頭回來了，站好之後按「繼續」');
  await waitState(page, 'paused'); // 不自動開始
  expect(await page.evaluate(() => (window as unknown as { __stream: MediaStream }).__stream.getVideoTracks()[0].readyState)).toBe('live');
});

// 太慢時 App 會自動把鏡頭解析度減半。輕量模式以前在這之後只看得到畫面左上角：關鍵點錯位、一直說「往後退一步」、次數停在 0
test('輕量模式：做到一半鏡頭畫面變小，次數照樣數得到', async ({ page, baseURL, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright 的 WebKit 不會更新 canvas 串流的尺寸，無法模擬');
  await page.addInitScript(() => localStorage.setItem('pe-motion.device', JSON.stringify({ gpuFailures: 1, lastFailureAt: Date.now() })));
  await fakeCamera(page, V(CAM), baseURL!);
  await page.goto(baseURL!);
  await toSetup(page);
  await page.tap('#btn-open');
  await waitState(page, 'align');
  await page.waitForFunction(() => /按「開始」/.test(document.getElementById('align-status')?.textContent ?? ''), null, { timeout: 60_000 });
  await page.tap('#btn-primary');
  await waitState(page, 'running');
  await page.evaluate(() => (window as unknown as { __stream: MediaStream }).__stream.getVideoTracks()[0].applyConstraints({ width: { ideal: 360 }, height: { ideal: 640 } }));
  await page.waitForFunction(() => (document.getElementById('video') as HTMLVideoElement).videoWidth === 360);
  const before = Number(await text(page, 'reps'));
  await expect.poll(async () => Number(await text(page, 'reps')), { timeout: 60_000 }).toBeGreaterThanOrEqual(before + 3);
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
  // 身體怎麼擺：關鍵姿勢圖（站好、最低點、最低點正面）＋一張「不要這樣」（膝蓋往內夾），每張都有「部位：怎麼放」
  await expect(dlg.locator('.pose-card')).toHaveCount(4);
  await expect(dlg.locator('.pose-card.wrong')).toHaveCount(1);
  await expect(dlg.locator('.pose-card.wrong')).toContainText('膝蓋往內夾');
  await expect(dlg.locator('.pose-card svg.pose-svg').first()).toBeVisible();
  await expect(dlg.locator('.pose-card').nth(1)).toContainText('膝蓋彎到約 90 度');
  await expect(dlg.locator('.pose-card .pf-arc-t').first()).toContainText('°');
  await expect(dlg.locator('.howto-std')).toBeVisible(); // 沒開相機也有標準示範動畫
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
  await dlg.evaluate((d) => { d.scrollTop = 0; }); // Safari 的核心：視窗停在上次捲到的地方時會一直抖 1 點，點不到（下一版會修，AUDIT.md 第 60 節）
  await watch.tap();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#clip-layer')).toBeVisible();
});
