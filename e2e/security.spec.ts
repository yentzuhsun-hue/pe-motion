// 驗收：不可信資料、相機與麥克風的生命週期、學生資料的清除、課堂鎖定。全部在本機測，資料都是編出來的。
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, fakeCamera, hasVideo, openCamera, openFile, openPage, state, test, text, toHome, toSetup, V, waitState } from './helpers';

const SQUAT = 'kb_goblet_squat.webm';
test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
test.skip(!!process.env.E2E_URL, '這一組會放入惡意內容，只准在本機跑');
const squat = JSON.parse(readFileSync('src/actions/squat.json', 'utf8')) as Record<string, any>;
const P = '"><img src=x id=pwn onerror="window.__xss=1"><b id=pwn2 title="';
/** 給 AUDIT 用的截圖：等淡入動畫結束；只存 Chrome 的 */
const shot = async (page: Page, n: string) => { if (page.context().browser()!.browserType().name() !== 'chromium') return; await page.waitForTimeout(450); await page.screenshot({ path: `docs/audit/security/${n}.jpg`, type: 'jpeg', quality: 72 }); };
const injected = (page: Page) => page.evaluate(() => ({ el: !!document.querySelector('#pwn, #pwn2'), ran: !!(window as any).__xss, js: [...document.querySelectorAll('a')].some((a) => /^javascript:/i.test(a.href)) }));
const none = { el: false, ran: false, js: false };
const session = (f: (d: any) => void = () => {}) => { const [k, v] = Object.entries(JSON.parse(readFileSync('e2e/fixtures/report.json', 'utf8')) as Record<string, string>)[0]; const d = JSON.parse(v); d.at = Date.now(); Object.assign(d.students[0], { label: '701 5號', klass: '701', seat: 5 }); f(d); return [k, JSON.stringify(d)] as const; };
const seed = (page: Page, o: { settings?: object; custom?: object; session?: readonly [string, string] }) => page.addInitScript((x) => {
  if (sessionStorage.getItem('__seeded')) return; sessionStorage.setItem('__seeded', '1');
  if (x.settings) localStorage.setItem('pe-motion.settings', JSON.stringify({ themeVersion: 2, ...x.settings }));
  if (x.custom) localStorage.setItem('pe-motion.customActions', JSON.stringify([x.custom]));
  if (x.session) sessionStorage.setItem(x.session[0], x.session[1]);
}, o);
/** 班級「701」：前後不是數字才算（時間戳例如 clearedAt=1796806701984 裡也會剛好有 701，CI 上真的撞到過一次） */
const K701 = /(^|\D)701(\D|$)/;
const saved = (page: Page) => page.evaluate(() => Object.entries({ ...localStorage, ...sessionStorage }).map(([k, v]) => `${k}=${v}`).join('\n'));

test.describe('被污染的儲存資料：畫面不被竄改，其他功能照常', () => {
  for (const [name, o, open] of [
    ['設定的每個數字', { settings: { sets: P, reps: P, classHeightCm: P, replayDelaySec: P, audioExtraMs: P, smoothing: { minCutoff: P } } }, '#btn-settings'],
    ['班級名稱與人數', { settings: { classes: [{ name: P, size: P }, { name: '<b id=pwn>', size: 5 }], currentClass: P } }, '#btn-class'],
    ['自訂規則 id', { custom: { ...squat, id: 'e' + P } }, '#btn-settings'], ['自訂規則檢查 id', { custom: { ...squat, checks: [{ ...squat.checks[0], id: P }, ...squat.checks.slice(1)], science: undefined }, settings: { actionId: 'my_squat' } }, '#btn-settings'],
    ['自訂規則單位與連結', { custom: { ...squat, display: [[squat.display[0][0], P, P]], science: { ...squat.science, sources: [{ title: P, url: 'javascript:alert(1)' }] } }, settings: { actionId: 'my_squat', mode: 'teacher' } }, '#btn-settings'],
    ['課堂紀錄', { session: session((d) => { d.students.push({ ...d.students[0], label: P }); d.students[0].rule.key = P; d.notes = [P]; d.labels.push([P, P]); }) }, '#btn-report'],
  ] as [string, Parameters<typeof seed>[1], string][]) test(name, async ({ page, baseURL }) => {
    await seed(page, o); await page.goto(baseURL!); expect(await injected(page)).toEqual(none);
    await page.tap(open); await page.locator('dialog[open] button').first().waitFor(); expect(await injected(page)).toEqual(none);
    expect(await text(page, 'btn-primary')).toBe('開啟相機');
  });
  test('直接寫 innerHTML 會被瀏覽器拒絕（支援 Trusted Types 的瀏覽器）', async ({ page, baseURL }) => {
    await page.goto(baseURL!);
    const r = await page.evaluate(() => { if (!('trustedTypes' in window)) return '不支援'; try { document.body.insertAdjacentHTML('beforeend', '<b id=pwn></b>'); return '沒擋'; } catch { return '擋下'; } });
    expect(r).not.toBe('沒擋');
  });
});

test('匯入規則檔：壞的說明原因；好的先看摘要，另開一個動作；內建不變；可以移除', async ({ page, baseURL }) => {
  await page.goto(baseURL!); await page.tap('#btn-settings'); await page.tap('[data-tab=share]');
  const put = (name: string, body: string) => page.setInputFiles('#s-import', { name, mimeType: 'application/json', buffer: Buffer.from(body) });
  const msg = page.locator('#s-import-msg');
  await put('a.json', '{'); await expect(msg).toContainText('不是有效的 JSON');
  await put('big.json', ' '.repeat(200_000)); await expect(msg).toContainText('太大');
  await put('evil.json', JSON.stringify({ ...squat, checks: squat.checks.filter((c: any) => c.severity !== 'safety'), science: undefined })); await expect(msg).toContainText('安全');
  const mine = { ...squat, ruleVersion: '7.7.7', checks: squat.checks.map((c: any) => (c.id === 'depth' ? { ...c, range: [null, 120] } : c)) };
  await put(`${P.slice(0, 30)}.json`, JSON.stringify(mine));
  const ask = page.locator('#ask-dialog'); await expect(ask).toContainText('深蹲（自訂）'); await expect(ask).toContainText('沒有驗證'); await expect(ask).toContainText('內建的會保留'); expect(await injected(page)).toEqual(none);
  await shot(page, 'import-preview');
  await page.getByRole('button', { name: '匯入', exact: true }).tap();
  await expect(page.locator('#action-name')).toHaveText('深蹲（自訂）');
  await page.tap('#btn-settings'); await page.tap('[data-tab=share]'); await expect(page.locator('#s-intact')).toContainText('內容和匯入時相同'); await expect(page.locator('.tag.custom')).toBeVisible();
  await shot(page, 'custom-rule');
  await page.tap('#s-remove'); await page.getByRole('button', { name: '移除', exact: true }).tap();
  await expect(page.locator('#action-name')).toHaveText('深蹲');
  await page.tap('#btn-settings'); await page.tap('[data-tab=checks]'); expect(await page.inputValue('input[data-check=depth][data-bound="1"]')).toBe('100');
});

/** 可以控制什麼時候「按允許」的假鏡頭 */
const gated = (page: Page) => page.addInitScript(() => {
  const w = window as any; w.__asks = []; w.__tracks = [];
  MediaDevices.prototype.getUserMedia = (c) => new Promise((ok, no) => w.__asks.push({ c: JSON.parse(JSON.stringify(c ?? {})), allow: () => { const cv = document.createElement('canvas'); cv.width = 320; cv.height = 240; const g = cv.getContext('2d')!; setInterval(() => { g.fillStyle = `hsl(${Date.now() % 360} 50% 50%)`; g.fillRect(0, 0, 320, 240); }, 40); const s = cv.captureStream(25); w.__tracks.push(s.getVideoTracks()[0]); ok(s); }, deny: () => no(new DOMException('x', 'NotAllowedError')) }));
});
/** Playwright 的 Linux 版 WebKit（CI）：畫布串流接到 <video> 一直播不起來，app 報「鏡頭沒有畫面」。
 *  試過：原本的畫布、放進網頁＋每畫一次要一格，CI 上都一樣（2026-12-09 兩次）。要真的有畫面的兩項只在這個組合略過；
 *  CI 的 Chrome 和本機 macOS 的 WebKit 照跑。 */
const noCanvasStream = (b: string) => b === 'webkit' && process.platform === 'linux' && !process.env.E2E_TRY_STREAM;
const tracks = (page: Page) => page.evaluate(() => (window as any).__tracks.map((t: MediaStreamTrack) => t.readyState));
const asks = (page: Page) => page.evaluate(() => (window as any).__asks.map((a: any) => a.c));

test.describe('相機生命週期', () => {
  test('打開網頁、換設定、看說明都不會要求相機或麥克風', async ({ page, baseURL }) => {
    await gated(page); await page.goto(baseURL!);
    for (const b of ['#btn-settings', '#btn-report', '#btn-class', '#btn-help'] as const) { await openPage(page, b); await page.locator('dialog[open]').waitFor(); await page.keyboard.press('Escape'); }
    await toSetup(page); await page.tap('#btn-action'); await page.locator('dialog[open]').waitFor(); await page.keyboard.press('Escape');
    await page.locator('details.more-settings summary').tap(); // 其他選項也看過
    expect(await asks(page)).toEqual([]);
  });
  test('等授權時按取消，之後才按允許：鏡頭立刻停，畫面停在關閉', async ({ page, baseURL }) => {
    await gated(page); await page.goto(baseURL!); await openCamera(page);
    await expect.poll(() => asks(page)).toHaveLength(1); expect((await asks(page))[0].audio).toBe(false); expect(await text(page, 'btn-primary')).toBe('取消');
    await page.tap('#btn-primary'); expect(await state(page)).toBe('off'); expect(await page.evaluate(() => document.body.dataset.screen)).toBe('setup');
    await page.evaluate(() => (window as any).__asks[0].allow()); await page.waitForTimeout(1500);
    expect(await tracks(page)).toEqual(['ended']); expect(await state(page)).toBe('off'); expect(await page.evaluate(() => document.querySelector('video')!.srcObject)).toBeNull();
  });
  test('取消後重開、兩個授權倒過來回來：只留後面那個，停止後全部關掉', async ({ page, baseURL, browserName }) => {
    test.skip(noCanvasStream(browserName), 'Linux 版 WebKit 放不出畫布串流（見 noCanvasStream）');
    await gated(page); await page.goto(baseURL!);
    await openCamera(page); await page.tap('#btn-primary'); await page.tap('#btn-open'); await expect.poll(() => asks(page)).toHaveLength(2);
    await page.evaluate(() => (window as any).__asks[1].allow()); await waitState(page, 'align'); await page.evaluate(() => (window as any).__asks[0].allow()); await page.waitForTimeout(500);
    expect(await tracks(page)).toEqual(['live', 'ended']); expect(await state(page)).toBe('align');
    await page.tap('#btn-camera'); expect(await tracks(page)).toEqual(['ended', 'ended']); expect(await state(page)).toBe('off');
  });
  test('等授權時改選影片：影片照開，晚到的鏡頭停掉', async ({ page, baseURL }) => {
    test.skip(!hasVideo(SQUAT), '沒有測試影片');
    await gated(page); await page.goto(baseURL!); await openCamera(page); await expect.poll(() => asks(page)).toHaveLength(1);
    await openFile(page, SQUAT); await page.evaluate(() => (window as any).__asks[0].allow()); await page.waitForTimeout(800);
    expect(await tracks(page)).toEqual(['ended']); expect(await state(page)).toBe('align'); expect(await text(page, 'btn-camera')).toBe('關閉影片');
  });
  test('離開頁面時還在等授權：之後允許也不會打開', async ({ page, baseURL }) => {
    await gated(page); await page.goto(baseURL!); await openCamera(page); await expect.poll(() => asks(page)).toHaveLength(1);
    await page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pagehide')); (window as any).__asks[0].allow(); }); await page.waitForTimeout(800);
    expect(await tracks(page)).toEqual(['ended']); expect(await state(page)).toBe('off');
  });
  test('切到別的分頁 2 分鐘：自動停相機、清影像，紀錄還在', async ({ page, baseURL }) => {
    test.skip(!hasVideo(SQUAT), '沒有測試影片');
    await page.clock.install(); await fakeCamera(page, V(SQUAT), baseURL!, { canvas: true }); await page.goto(baseURL!);
    await openCamera(page); await waitState(page, 'align');
    await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.clock.fastForward(60_000); expect(await state(page)).toBe('align'); await page.clock.fastForward(61_000); await expect.poll(() => state(page)).toBe('off');
    expect(await page.evaluate(() => (window as any).__stream.getVideoTracks()[0].readyState)).toBe('ended'); expect(await text(page, 'align-status')).toContain('自動停止');
    // 回到練習設定頁，看得到為什麼停了
    expect(await page.evaluate(() => document.body.dataset.screen)).toBe('setup'); await expect(page.locator('#setup-notice')).toContainText('自動停止相機');
  });
});

test('麥克風：只有按「檢查」才要求；關掉設定立刻停', async ({ page, baseURL, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright 的 WebKit 沒有假的聲音來源');
  await page.addInitScript(() => { const w = window as any; w.__mic = []; MediaDevices.prototype.getUserMedia = async (c) => { w.__c = JSON.parse(JSON.stringify(c)); const a = new AudioContext(), d = a.createMediaStreamDestination(); w.__mic.push(d.stream.getAudioTracks()[0]); return d.stream; }; });
  await page.goto(baseURL!); await page.tap('#btn-settings'); await page.tap('[data-tab=camera]'); expect(await page.evaluate(() => (window as any).__mic.length)).toBe(0);
  await page.tap('#s-probe'); await expect.poll(() => page.evaluate(() => (window as any).__mic.map((t: MediaStreamTrack) => t.readyState))).toEqual(['live']);
  expect(await page.evaluate(() => (window as any).__c.video)).toBe(false);
  await page.tap('#s-cancel'); await expect.poll(() => page.evaluate(() => (window as any).__mic[0].readyState)).toBe('ended');
});

test.describe('學生資料', () => {
  test('看得到保存期限；清除本堂資料後 storage 沒有、重新整理也沒有，班級名單還在', async ({ page, baseURL }) => {
    await seed(page, { session: session(), settings: { classes: [{ name: '701', size: 30 }], currentClass: '701' } }); await page.goto(baseURL!);
    await page.tap('#btn-class'); const d = page.locator('#class-dialog'); await expect(d).toContainText('自動刪除'); await expect(d).toContainText('1 位、2 次嘗試');
    await shot(page, 'class-data');
    await page.tap('#c-clear'); await page.getByRole('button', { name: '清除', exact: true }).tap(); await expect(d).toContainText('目前沒有紀錄');
    expect(await saved(page)).not.toContain('5號'); await page.reload(); await page.tap('#btn-class'); await expect(d).toContainText('目前沒有紀錄'); await expect(d).toContainText('701');
  });
  test('清除全部學生資料：班級名單也沒了，其他分頁一起清，重新打開關掉的分頁也不會回來', async ({ context, page, baseURL }) => {
    const s = session(); await seed(page, { session: s, settings: { classes: [{ name: '701', size: 30 }], currentClass: '701' } }); await page.goto(baseURL!);
    const other = await context.newPage(); await other.addInitScript((x) => { if (!sessionStorage.getItem('__s')) { sessionStorage.setItem('__s', '1'); sessionStorage.setItem(x[0], x[1]); } }, s); await other.goto(baseURL!);
    expect(await saved(other)).toContain('701 5號');
    await page.tap('#btn-class'); await page.tap('#c-students'); await page.getByRole('button', { name: '全部清除' }).tap(); await expect(page.locator('#class-dialog')).toContainText('沒有班級名單');
    for (const p of [page, other]) { await expect.poll(() => saved(p)).not.toMatch(K701); expect(await p.locator('#klass option').allTextContents()).toEqual(['匿名', '＋ 新增班級…']); }
    await other.evaluate((x) => sessionStorage.setItem(x[0], x[1]), s); await other.reload(); expect(await saved(other)).not.toMatch(K701); // 瀏覽器把舊的 sessionStorage 還原回來的情況
  });
  test('結束課堂：先提醒匯出；結束後鏡頭、紀錄都沒了', async ({ page, baseURL, browserName }) => {
    test.skip(noCanvasStream(browserName), 'Linux 版 WebKit 放不出畫布串流（見 noCanvasStream）');
    await gated(page); await seed(page, { session: session() }); await page.goto(baseURL!); await openCamera(page); await expect.poll(() => asks(page)).toHaveLength(1); await page.evaluate(() => (window as any).__asks[0].allow()); await waitState(page, 'align');
    await openPage(page, '#btn-class'); await page.tap('#c-end'); await expect(page.locator('#ask-dialog')).toContainText('1 位、2 次'); await page.getByRole('button', { name: '結束並清除' }).tap();
    expect(await state(page)).toBe('off'); expect(await tracks(page)).toEqual(['ended']); expect(await saved(page)).not.toContain('701 5號');
  });
  test('匯出：預設匿名；完整報告要再確認一次；檔案內容符合；檔名沒有識別資訊', async ({ page, baseURL }) => {
    await seed(page, { session: session((d) => { d.students.push({ ...structuredClone(d.students[0]), label: '=HYPERLINK("http://x")', klass: undefined, seat: undefined }); }) }); await page.goto(baseURL!); await page.tap('#btn-report');
    const get = async (kind: string) => { await page.tap('#r-export'); await page.getByRole('button', { name: kind }).tap(); if (/完整/.test(kind)) { await expect(page.locator('#ask-dialog')).toContainText('認得出學生'); await page.getByRole('button', { name: '我知道，匯出' }).tap(); } const dl = page.waitForEvent('download'); await page.getByRole('button', { name: 'CSV' }).tap(); const f = await dl; return [f.suggestedFilename(), readFileSync((await f.path())!, 'utf8')]; };
    await page.tap('#r-export'); await shot(page, 'export-choice'); expect(await page.locator('#ask-dialog button').first().textContent()).toBe('匿名報告'); await page.keyboard.press('Escape');
    const [n1, anon] = await get('匿名報告'); expect(anon).not.toMatch(/701|HYPERLINK|5號/); expect(anon).toContain('學生 01'); expect(n1).not.toMatch(/701/);
    const [, sum] = await get('全班摘要'); expect(sum).not.toMatch(/701|HYPERLINK|學生 0/);
    const [, full] = await get('完整報告'); expect(full).toContain('"701",5,'); expect(full).toContain(`"'=HYPERLINK(""http://x"")"`);
  });
  test('班級、座號、暱稱不會出現在網址、網頁標題、歷史紀錄或任何請求裡（網址、標頭、內容、WebSocket；原文與常見編碼都查）', async ({ page, baseURL }) => {
    const reqs: { url: string; headers: string; body: Buffer | null }[] = [], ws: string[] = [];
    page.context().on('request', (r) => reqs.push({ url: r.url(), headers: JSON.stringify(r.headers()), body: r.postDataBuffer() }));
    page.on('websocket', (w) => { ws.push(w.url()); w.on('framesent', (f) => ws.push(String(f.payload))); });
    await seed(page, { settings: { classes: [{ name: '機密班', size: 9 }], currentClass: '機密班' } }); await page.goto(baseURL!); await toSetup(page); await page.selectOption('#seat', '7');
    // 讓識別資料真的被用到：不開相機的老師觀察記錄（有班級座號、有暱稱各一筆）、課後報告、設定儲存；中間來回換畫面（網址會變）
    await page.locator('details.more-settings summary').click();
    await page.click('#btn-observe'); await page.click('#o-bad'); await page.click('#o-close');
    await page.selectOption('#klass', ''); await page.fill('#student', '機密暱稱'); await page.locator('#student').blur();
    await page.click('#btn-observe'); await page.click('#o-ok'); await page.click('#o-close');
    await page.fill('#student', 'zq7xk9secret'); await page.locator('#student').blur();
    await openPage(page, '#btn-report'); await expect(page.locator('#report-dialog')).toContainText('老師觀察'); await page.keyboard.press('Escape');
    await openPage(page, '#btn-settings'); await page.click('#s-save'); await page.waitForTimeout(500);
    const dec = (u: string) => { try { return decodeURIComponent(u); } catch { return u; } };
    const forms = (x: string) => { const u = Buffer.from(x, 'utf8'); return [x, encodeURIComponent(x), encodeURIComponent(x).toLowerCase(), u.toString('base64'), u.toString('base64url'), u.toString('hex'), [...x].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).join(''), Buffer.from(x, 'utf16le').toString('base64')]; };
    const hay = [page.url(), await page.title(), ...ws, ...reqs.flatMap((r) => [r.url, dec(r.url), r.headers, r.body?.toString('utf8') ?? '', r.body?.toString('latin1') ?? ''])].join('\n');
    for (const id of ['機密班', '機密暱稱', 'zq7xk9secret']) for (const f of forms(id)) expect(hay, `${id} 的編碼 ${f}`).not.toContain(f);
    expect(reqs.filter((r) => !/^(blob|data):/.test(r.url) && new URL(r.url).origin !== new URL(baseURL!).origin).map((r) => r.url), '連到別的網站').toEqual([]);
    // 換畫面只在網址加上 #/setup 這類畫面名稱，不帶任何學生資料（上面已經查過網址與標題）；歷史紀錄不會一直變長
    expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(4);
    expect(page.url()).toMatch(/\/(#\/(setup|records|settings|class|pick))?$/);
  });
});

test('課堂鎖定：學生改不到動作、班級、設定、報告；鍵盤也不行；重新整理還是鎖著；PIN 對才解開', async ({ page, baseURL }) => {
  await seed(page, { session: session(), settings: { mode: 'teacher', classes: [{ name: '701', size: 30 }], currentClass: '701' } }); await page.goto(baseURL!);
  await page.tap('#btn-class'); await page.fill('#c-pin', '48'); await page.tap('#c-lock'); await expect(page.locator('#c-msg')).toContainText('4 到 6'); await page.fill('#c-pin', '4821'); await page.tap('#c-lock');
  const check = async () => {
    await expect.poll(() => page.evaluate(() => [document.body.dataset.locked, document.body.dataset.mode])).toEqual(['true', 'student']);
    // 首頁：只剩「即時分析」；沒有導覽列（課堂紀錄、設定）
    for (const b of ['#go-file', '#go-compare', '#btn-settings', '#btn-report', '#tabbar']) await expect(page.locator(b)).toBeHidden();
    // 練習設定：沒有模式切換、用影片、老師觀察；動作與班級改不了，座號可以
    await toSetup(page);
    for (const b of ['#mode', '#btn-source', '#btn-observe']) await expect(page.locator(b)).toBeHidden();
    await expect(page.locator('#btn-action')).toBeDisabled(); await expect(page.locator('#klass')).toBeDisabled(); await expect(page.locator('#seat')).toBeEnabled(); await expect(page.locator('#btn-open')).toBeEnabled();
    for (const k of ['a', 'd', 'c']) await page.keyboard.press(k);
    for (const b of ['btn-settings', 'btn-report', 'btn-action', 'btn-source']) await page.evaluate((id) => document.getElementById(id)!.click(), b); // 就算把藏起來的按鈕叫出來按
    for (const b of ['go-file', 'go-compare']) await page.evaluate((id) => document.getElementById(id)!.click(), b);
    await page.waitForTimeout(300); expect(await page.locator('dialog[open]').count()).toBe(0); expect(await page.evaluate(() => document.body.dataset.mode)).toBe('student');
    await toHome(page);
  };
  await check(); await shot(page, 'locked'); await page.reload(); await check();
  await page.tap('#btn-class'); await page.fill('#c-pin', '0000'); await page.keyboard.press('Enter'); await expect(page.locator('#c-msg')).toContainText('PIN 不對'); await page.fill('#c-pin', '4821'); await page.keyboard.press('Enter');
  await expect(page.locator('#c-lock')).toBeVisible(); await page.keyboard.press('Escape'); await expect(page.locator('#btn-settings')).toBeVisible(); await expect(page.locator('#go-compare')).toBeVisible(); expect(await saved(page)).toContain('701 5號');
});
