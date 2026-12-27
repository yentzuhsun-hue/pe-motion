// 驗收：只用觸控（點按鈕）走完整堂課的流程；換同學的資料隔離；慣用手；停相機；錯誤處理；隱私。
// 動作來自真人影片檔（公開影片），不是真的鏡頭，也不是學生。
import type { Page } from '@playwright/test';
import { expect, fakeCamera, hasVideo, leaveLive, openCamera, openFile, openPage, pickAction, state, test, text, toSetup, V, waitState } from './helpers';

const SQUAT = 'kb_goblet_squat.webm', CAM = 'cdc_half_squat.webm';
test.skip(() => !hasVideo(SQUAT) || !hasVideo(CAM), '沒有測試影片');
test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

const label = (page: Page) => text(page, 'btn-primary');
const chips = (page: Page) => page.evaluate(() => [...document.querySelectorAll('#count-chips b')].map((b) => Number(b.textContent)));
const reps = async (page: Page) => Number(await text(page, 'reps'));
/** 等到有效辨識幾次 */
const untilReps = (page: Page, n: number) => page.waitForFunction((k) => Number(document.getElementById('reps')!.textContent) >= k, n, { timeout: 90_000 });
const canvasInk = (page: Page, sel: string) => page.evaluate((s) => { const c = document.querySelector<HTMLCanvasElement>(s)!; const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4000) if (d[i]) n++; return n; }, sel);

test('整堂課只用觸控：開影片 → 開始 → 暫停 → 繼續 → 重來這組 → 結束這組（結果頁）→ 下一組 → 下一位', async ({ page, baseURL }) => {
  await page.goto(baseURL!);
  expect(await label(page)).toBe('開啟相機');
  await openFile(page, SQUAT);
  expect(await label(page)).toBe('開始');
  await page.tap('#btn-primary');
  expect(await label(page)).toBe('暫停');
  await page.waitForTimeout(1500);
  await page.tap('#btn-primary');
  expect(await state(page)).toBe('paused');
  await page.waitForTimeout(300); // 按下暫停後，瀏覽器會停在最近的一格，時間可能再動一點點（實測 0.0007–0.0075 秒）
  const t = await page.evaluate(() => document.querySelector('video')!.currentTime);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => document.querySelector('video')!.currentTime)).toBe(t); // 影片真的停了
  await page.tap('#btn-primary');
  expect(await state(page)).toBe('running');
  await untilReps(page, 1);
  expect(await chips(page)).toEqual([1, 0, 0]);
  // 上課中只留次數、暫停、停止相機；重來、結束這組在暫停時出現
  await expect(page.locator('#btn-reset')).toBeHidden();
  await expect(page.locator('#btn-end')).toBeHidden();
  await expect(page.locator('#btn-camera')).toBeVisible();
  await page.tap('#btn-primary');
  await waitState(page, 'paused');

  // 重來這組要按兩次：第一次只變成「再按一次」
  await page.tap('#btn-reset');
  expect(await text(page, 'btn-reset')).toContain('再按一次');
  expect(await reps(page)).toBe(1);
  await page.tap('#btn-reset');
  expect(await reps(page)).toBe(0);
  await untilReps(page, 1);
  await page.tap('#btn-primary');
  await waitState(page, 'paused');
  await page.tap('#btn-end');
  await waitState(page, 'rest');
  // 結果頁：辨識到幾下、三種結果（文字＋圖示＋數字）、下一次注意；不打分數
  await expect(page.locator('#result')).toBeVisible();
  expect(await text(page, 'res-title')).toBe('辨識到 1 下');
  expect(await page.locator('#res-verdicts li em').allTextContents()).toEqual(['1', '0', '0']);
  expect(await text(page, 'res-verdicts')).toMatch(/已達成.*待改善.*無法判定/s);
  expect(await page.locator('#res-verdicts svg').count()).toBe(3);
  expect(await text(page, 'result')).not.toMatch(/\d+\s*%|\d+\s*分(?!鐘)/);
  // 每一下的最低膝角：一條長條、目標線，數字取到 5 度；這台分析太慢時改成說明「沒有列出角度」
  await expect(page.locator('#res-reps')).toBeVisible();
  const bars = await page.locator('#res-reps .rn-bars li:not(.rn-target)').count();
  if (bars) {
    expect(bars).toBe(1);
    const t = await text(page, 'res-reps-chart'), m = /^目標 100°(≤)?(\d+)°1$/.exec(t);
    expect(m, t).not.toBeNull();
    if (m![1]) expect(m![2]).toBe('45'); // 量到底：最低只給到 45 度
    expect(Number(m![2]) % 5).toBe(0);
    // 「目標幾度」寫在長條和數字的上面，不會蓋到它們
    const y = await page.evaluate(() => ({ key: document.querySelector('#res-reps .rn-key')!.getBoundingClientRect().bottom, top: Math.min(...[...document.querySelectorAll('#res-reps .rn-bars li:not(.rn-target) :is(b, i)')].map((e) => e.getBoundingClientRect().top)) }));
    expect(y.key).toBeLessThanOrEqual(y.top);
  }
  else expect(await text(page, 'res-reps-trend')).toContain('分析得太慢');
  expect(await label(page)).toBe('開始第 2 組');
  await expect(page.locator('#btn-next')).toBeVisible(); // 下一位不用進選單
  await page.tap('#btn-primary');
  expect(await state(page)).toBe('running');
  await page.tap('#btn-next'); // 第 2 組還沒有任何嘗試：直接換人，不用問
  await waitState(page, 'align');
  expect(await page.inputValue('#student')).toBe('2號');
  expect(await chips(page)).toEqual([0, 0, 0]);

  // 報告：只有 1 號、一組、一次（重設前那一次沒有留下）。即時分析沒有導覽列：先停相機回首頁
  await openPage(page, '#btn-report');
  const row = await page.locator('table.students tbody tr').allTextContents();
  expect(row).toHaveLength(1);
  expect(row[0]).toContain('1號');
  expect(await page.locator('table.students tbody tr td').nth(2).textContent()).toBe('1');
});

test('影片播完：「暫停」變成「從頭再看」時按到，這一組不會不見；3 秒內再按一次才會清掉重來', async ({ page, baseURL }) => {
  await page.goto(baseURL!);
  await openFile(page, SQUAT);
  await page.tap('#btn-primary');
  await untilReps(page, 1);
  await page.evaluate(() => { const v = document.querySelector<HTMLVideoElement>('#video')!; v.currentTime = v.duration - 0.05; });
  await expect.poll(() => label(page), { timeout: 30_000 }).toBe('從頭再看');
  const n = await reps(page);
  expect(n).toBeGreaterThan(0);
  await page.tap('#btn-primary'); // 剛好播完時想按暫停
  expect(await label(page)).toMatch(/再按一次\s*會清掉這組/);
  expect(await state(page)).toBe('paused');
  expect(await reps(page)).toBe(n);
  await expect.poll(() => label(page), { timeout: 6000 }).toBe('從頭再看'); // 沒再按：3 秒後變回來
  expect(await reps(page)).toBe(n);
  await page.tap('#btn-primary');
  await page.tap('#btn-primary');
  expect(await state(page)).toBe('running');
  expect(await reps(page)).toBe(0);
  await untilReps(page, 1);
});

test('做到一半換座號：先問；回去繼續會還原選單；保留後前一位的次數、片段、結果都不會帶到下一位', async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem('pe-motion.settings', JSON.stringify({ classes: [{ name: '701', size: 5 }, { name: '702', size: 5 }], currentClass: '701', themeVersion: 2 })));
  await page.goto(baseURL!);
  await openFile(page, SQUAT);
  await page.tap('#btn-primary');
  await untilReps(page, 1);
  await page.waitForFunction(() => !(document.getElementById('btn-replay') as HTMLButtonElement).disabled);

  // 練習中換人：上方的「換人」打開小視窗（同一組座號選單）
  await page.tap('#btn-who');
  await expect(page.locator('#who-sheet')).toBeVisible();
  await page.selectOption('#seat', '3');
  await expect(page.locator('#ask-dialog')).toBeVisible();
  expect(await text(page, 'ask-dialog')).toContain('701 1號 第 1 組已經做了 1 次');
  await page.getByRole('button', { name: '回去繼續' }).tap();
  expect(await page.inputValue('#seat')).toBe('1'); // 選單還原
  expect(await reps(page)).toBe(1);

  await page.selectOption('#seat', '3');
  await page.getByRole('button', { name: '保留這一組' }).tap();
  await waitState(page, 'align');
  await expect(page.locator('#who-sheet')).toBeHidden(); // 換好了就關
  expect(await page.inputValue('#seat')).toBe('3');
  expect(await text(page, 'live-who')).toBe('701 3號');
  expect(await chips(page)).toEqual([0, 0, 0]);
  expect(await reps(page)).toBe(0);
  expect(await page.isDisabled('#btn-replay')).toBe(true);
  await page.tap('#btn-detail'); // 教師數據：片段清單裡沒有前一位的
  expect(await page.locator('#clip-pick option').allTextContents()).toEqual(['即時畫面']);
  await page.tap('#detail-close');

  // 1 號標成「只做到一半」；換項目後重新算（離開即時分析 = 停相機，回到練習設定）
  await leaveLive(page);
  expect(await page.locator('#seat option').allTextContents()).toEqual(['1號 ½', '2號', '3號', '4號', '5號']);
  await page.tap('#btn-action'); await page.locator('.a-card[data-id=lunge]').tap();
  expect(await page.locator('#seat option').allTextContents()).toEqual(['1號', '2號', '3號', '4號', '5號']);

  // 換班級也走同一個流程
  await page.selectOption('#klass', '702');
  expect(await page.inputValue('#seat')).toBe('1');
  await openPage(page, '#btn-report');
  const row = await page.locator('table.students tbody tr').allTextContents();
  expect(row).toHaveLength(1);
  expect(row[0]).toContain('701 1號');
  expect(row[0]).toContain('沒做完（保留）');
});

test('「不要這一組」：紀錄整組刪掉', async ({ page, baseURL }) => {
  await page.goto(baseURL!);
  await openFile(page, SQUAT);
  await page.tap('#btn-primary');
  await untilReps(page, 1);
  await page.tap('#btn-next');
  await page.getByRole('button', { name: '不要這一組' }).tap();
  await waitState(page, 'align');
  await openPage(page, '#btn-report');
  expect(await page.locator('table.students').count()).toBe(0);
});

test('用到慣用手的動作：每位同學都要先確認，沒確認不能開始；做的時候不能換', async ({ page, baseURL }) => {
  await page.goto(baseURL!);
  await pickAction(page, 'bs_pitch');
  await openFile(page, SQUAT);
  expect(await label(page)).toBe('先選慣用手');
  await page.tap('#btn-primary', { force: true }); // 按了也不會開始
  expect(await state(page)).toBe('align');
  await page.locator('#align-hand [data-hand=left]').tap();
  expect(await label(page)).toBe('開始');
  await page.tap('#btn-primary');
  expect(await page.isDisabled('#hand [data-hand=right]')).toBe(true);
  await page.tap('#btn-next');
  await waitState(page, 'align');
  expect(await label(page)).toBe('先選慣用手'); // 下一位要重新確認
  await page.tap('#btn-who'); await page.fill('#student', '1號'); await page.locator('#student').blur();
  await page.waitForFunction(() => document.getElementById('btn-primary')!.textContent!.trim().startsWith('開始')); // 1 號這堂課確認過
  expect(await page.getAttribute('#hand [data-hand=left]', 'aria-checked')).toBe('true');
});

test('鍵盤和觸控行為相同；焦點在按鈕上按空白鍵不會同時觸發開始', async ({ page, baseURL }) => {
  await page.goto(baseURL!);
  await openFile(page, SQUAT);
  await page.keyboard.press('Space');
  expect(await state(page)).toBe('running');
  await page.keyboard.press('Space');
  expect(await state(page)).toBe('paused');
  await page.focus('#btn-detail');
  await page.keyboard.press('Space');
  expect(await state(page)).toBe('paused');
  expect(await page.evaluate(() => document.body.dataset.mode)).toBe('teacher');
});

test('停止相機：鏡頭關掉、畫面清空、片段清掉；離開頁面也會關', async ({ page, baseURL }) => {
  await fakeCamera(page, V(CAM), baseURL!);
  await page.goto(baseURL!);
  await openCamera(page);
  await waitState(page, 'align');
  await page.waitForTimeout(2500);
  expect(await canvasInk(page, '#canvas')).toBeGreaterThan(0);
  await page.tap('#btn-camera'); // 停止相機：一下，不收在選單裡
  await waitState(page, 'off');
  expect(await page.evaluate(() => document.body.dataset.screen)).toBe('setup'); // 回到練習設定
  const s = await page.evaluate(() => ({ track: (window as unknown as { __stream: MediaStream }).__stream.getVideoTracks()[0].readyState, src: document.querySelector('video')!.srcObject }));
  expect(s).toEqual({ track: 'ended', src: null });
  expect(await canvasInk(page, '#canvas')).toBe(0);
  expect(await label(page)).toBe('開啟相機');
  await page.tap('#btn-open');
  await waitState(page, 'align');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  expect(await page.evaluate(() => (window as unknown as { __stream: MediaStream }).__stream.getVideoTracks()[0].readyState)).toBe('ended');
});

test('不允許相機：說明怎麼做，可以再試一次', async ({ page, baseURL }) => {
  await fakeCamera(page, V(CAM), baseURL!, { deny: 1 });
  await page.goto(baseURL!);
  await openCamera(page);
  await waitState(page, 'error');
  expect(await text(page, 'align-title')).toBe('請允許使用鏡頭');
  expect(await label(page)).toBe('再試一次');
  await page.tap('#btn-primary');
  await waitState(page, 'align');
});

test('學生畫面沒有分數；三種結果都有圖形和文字', async ({ page, baseURL }) => {
  await page.goto(baseURL!);
  await openFile(page, SQUAT);
  await page.tap('#btn-primary');
  await untilReps(page, 2);
  await page.tap('#btn-primary');
  await page.tap('#btn-end');
  await waitState(page, 'rest');
  const visible = await page.evaluate(() => document.body.innerText);
  expect(visible).not.toMatch(/\d+\s*分(?!鐘)|看扣分|信心/);
  expect(await page.locator('#count-chips .vchip svg').count()).toBe(3);
  expect(await text(page, 'count-chips')).toMatch(/已達成.*待改善.*無法判定/);
  await page.tap('#btn-detail');
  await page.waitForTimeout(300);
  expect(await text(page, 't-score')).toMatch(/判定覆蓋率\s*100%/);
  expect(await text(page, 't-score')).toMatch(/規則 \d+\.\d+\.\d+・設定指紋 [0-9A-Z]{6}/);
  expect(await text(page, 'detail')).not.toContain('膝關節受力是');
});

test('每個按鈕、選單都有無障礙名稱', async ({ page, baseURL }) => {
  await page.goto(baseURL!);
  for (const open of [null, '#btn-settings', '#btn-report', '#btn-help', '#btn-action', 'live']) {
    if (open === 'live') { if (hasVideo(SQUAT)) await openFile(page, SQUAT); else continue; }
    else if (open === '#btn-action') { await pickAction(page, 'squat'); await page.tap(open); await page.locator('dialog[open] button').first().waitFor(); }
    else if (open) { await page.tap(open); await page.locator('dialog[open] button').first().waitFor(); }
    const unnamed = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, select, input, canvas[role=img]')].filter((e) => {
      const lab = e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent?.trim() || (e as HTMLInputElement).placeholder || (e as HTMLInputElement).labels?.[0]?.textContent?.trim();
      return !lab && (e as HTMLInputElement).type !== 'file';
    }).map((e) => e.outerHTML.slice(0, 120)));
    expect(unnamed, open ?? '首頁').toEqual([]);
    if (open && open !== 'live') await page.keyboard.press('Escape');
  }
});

test('顯示卡被瀏覽器收走又暫時拿不到：說明要等，恢復後接著數，前面的次數還在', async ({ page, baseURL, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit 的顯示卡資源由系統管理，這裡模擬的是 Chrome 的封鎖');
  // 模擬 Chrome 的「Web page caused context loss and was blocked」：現有的 WebGL 全部失效，之後一段時間拿不到新的
  await page.addInitScript(() => {
    const made: WebGL2RenderingContext[] = []; let blocked = false;
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, k: string, ...a: unknown[]) {
      if (/webgl/.test(k) && blocked) return null;
      const g = (orig as (...x: unknown[]) => unknown).call(this, k, ...a);
      if (/webgl/.test(k) && g) made.push(g as WebGL2RenderingContext);
      return g;
    } as typeof orig;
    (window as unknown as { __gpu: (b: boolean) => void }).__gpu = (b) => { blocked = b; if (b) for (const g of made) g.getExtension('WEBGL_lose_context')?.loseContext(); };
  });
  await page.goto(baseURL!);
  await openFile(page, SQUAT);
  await page.tap('#btn-primary');
  await untilReps(page, 1);
  await page.evaluate(() => (window as unknown as { __gpu: (b: boolean) => void }).__gpu(true));
  await expect(page.locator('#slow')).toContainText('會自己恢復', { timeout: 15_000 });
  await expect(page.locator('#cue')).toContainText('系統正在恢復');
  expect(await page.evaluate(() => document.querySelector('video')!.paused)).toBe(true);
  await page.waitForTimeout(8000);
  expect(await reps(page)).toBeGreaterThanOrEqual(1);
  await page.evaluate(() => (window as unknown as { __gpu: (b: boolean) => void }).__gpu(false));
  await expect(page.locator('#slow')).toBeHidden({ timeout: 40_000 });
  await page.waitForFunction(() => !document.querySelector('video')!.paused || /播完/.test(document.body.textContent!), null, { timeout: 30_000 });
  expect(await reps(page)).toBeGreaterThanOrEqual(1);
});

test('鏡頭畫面凍住（串流仍顯示正常）：自動重新開啟，次數保留；一直沒有畫面才請使用者處理', async ({ page, baseURL, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright 的 WebKit 不會停送 canvas 串流，模擬不了');
  await fakeCamera(page, V(SQUAT), baseURL!, { canvas: true });
  await page.goto(baseURL!);
  await openCamera(page); await waitState(page, 'align');
  await page.waitForFunction(() => document.getElementById('btn-primary')!.textContent === '開始' && document.getElementById('btn-primary')!.getAttribute('aria-disabled') !== 'true', null, { timeout: 60_000 });
  await page.tap('#btn-primary');
  await untilReps(page, 1);
  const n = await reps(page);
  const gum = () => page.evaluate(() => (window as unknown as { __gum: number }).__gum);
  expect(await gum()).toBe(1);
  const freeze = (b: boolean) => page.evaluate((x) => { (window as unknown as { __freeze: boolean }).__freeze = x; }, b);
  // 重開的第一次說「鏡頭正在被使用」（剛關掉還沒放開）：等一下再開，不跳出錯誤
  await page.evaluate(() => { (window as unknown as { __busy: number }).__busy = 1; });
  await freeze(true);
  await expect.poll(gum, { timeout: 15_000 }).toBe(3);
  await freeze(false);
  await untilReps(page, n + 1); // 重開之後接著數
  expect(await state(page)).toBe('running');
  await expect(page.locator('#align-title')).not.toHaveText('請關掉其他正在用鏡頭的程式');
  // 重開也沒有畫面：最多試 3 次
  await freeze(true);
  await expect(page.locator('#align-title')).toHaveText('鏡頭沒有畫面', { timeout: 40_000 });
  expect(await label(page)).toBe('再試一次');
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('pe-motion.session')!).students[0].reps.length)).toBeGreaterThanOrEqual(n + 1);
});

test('自動開始：還沒站好就先按，站好之後自己開始；看說明時不開始', async ({ page, baseURL }) => {
  await fakeCamera(page, V(CAM), baseURL!);
  await page.goto(baseURL!);
  await toSetup(page);
  await page.tap('#btn-open');
  // 看到「自動開始」的那一刻就按，並馬上打開「怎麼做」（分開按的話，影片裡的人一站好就開始了，來不及打開）
  await page.waitForFunction(() => {
    const b = document.getElementById('btn-primary')!;
    if (!b.textContent!.includes('自動開始')) return false;
    b.click(); document.getElementById('align-howto')!.click(); return true;
  }, null, { timeout: 60_000 });
  // 看說明時站好了也不開始；關掉之後才開始
  await expect(page.locator('#howto-dialog')).toBeVisible();
  await page.waitForFunction(() => /準備好了/.test(document.getElementById('align-status')!.textContent ?? ''), null, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  expect(await state(page)).toBe('align');
  await page.tap('#howto-close', { timeout: 15_000 });
  await waitState(page, 'running', 90_000); // 沒有再按任何按鈕
  expect(await label(page)).toBe('暫停');
});

test('樣式檔第一次沒載到：自動再要一次，畫面和骨架照常；一直載不到就請他重新整理', async ({ page, baseURL }) => {
  test.skip(!hasVideo('kb_goblet_squat.webm'), '沒有測試影片');
  let n = 0;
  await page.route(/\.css(\?|$)/, (r) => (n++ === 0 ? r.abort() : r.continue()));
  await page.goto(baseURL!);
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bone').trim())).not.toBe('');
  expect(n).toBe(2);
  await openFile(page, 'kb_goblet_squat.webm'); // 骨架用樣式檔裡的顏色畫：顏色是空的會丟出錯誤，這個測試就會失敗
  await page.waitForTimeout(1500);

  await page.unroute(/\.css(\?|$)/);
  await page.route(/\.css(\?|$)/, (r) => r.abort());
  await page.goto('about:blank');
  await page.goto(baseURL!);
  await expect(page.getByText('網頁沒有載入完整')).toBeVisible({ timeout: 10_000 });
  await page.unroute(/\.css(\?|$)/);
  await page.getByRole('button', { name: '重新整理' }).click();
  await expect(page.locator('#home-actions [data-quick]').first()).toBeVisible();
});
