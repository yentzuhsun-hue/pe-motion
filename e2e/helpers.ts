// 負責：瀏覽器測試共用——假鏡頭（測試影片）、打開到某個狀態、幾何檢查。
/// <reference types="node" />
import { existsSync } from 'node:fs';
import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';
// @ts-expect-error 純 JS 模組，給一次性的截圖腳本共用
import { fakeCamera as fake, pinVideos as pinV, VIEWPORTS as VP } from './viewports.mjs';

/** GitHub 檢查用的 Linux 版 WebKit：看不到的影片會停住（用 pinVideos 避開），也沒有錄影功能（MediaRecorder，存影片的測試要略過） */
export const linuxWebkit = (browser: string) => browser === 'webkit' && process.platform === 'linux';
export const pinVideos = pinV as (target: Page | BrowserContext) => Promise<void>;

const LOOP = '[大小通知繞回自己]', CUT = /^Fetch API cannot load blob:\S+ due to access control checks/;
/** 每個測試都收集頁面錯誤：有未處理的例外就算失敗；測試失敗時印出 console 方便查 */
export const test = base.extend<{ logs: string[] }>({
  logs: [async ({ page, browserName }, use, info) => {
    if (linuxWebkit(browserName)) await pinVideos(page.context());
    const logs: string[] = [], errors: string[] = [];
    page.on('console', (m) => { const t = m.text(); if (!/gl_context|landmark_projection|Graph successfully|OpenGL|XNNPACK/.test(t)) logs.push(`${m.type()} ${t.slice(0, 300)}`); });
    page.on('pageerror', (e) => errors.push((e.stack || e.message || String(e)).slice(0, 600))); // Safari 有的錯誤沒有 stack，只有說明
    // 模型還在載入就重新整理：WebKit 把中斷的那筆下載報成頁面錯誤。只有「接著就離開那一頁」的不算；留在同一頁的照樣算錯
    page.on('domcontentloaded', () => { for (let i = errors.length - 1; i >= 0; i--) if (CUT.test(errors[i])) errors.splice(i, 1); });
    // 「大小改變」的通知又改到自己的大小（ResizeObserver loop）：Safari 會報成頁面錯誤，Chrome 只送給 window、測試工具收不到。自己收，本機只跑 Chrome 也抓得到
    page.on('console', (m) => { if (m.text().startsWith(LOOP)) errors.push(m.text().slice(0, 600)); });
    await page.addInitScript((tag) => window.addEventListener('error', (e) => { if (/^ResizeObserver loop/.test(e.message)) console.error(`${tag} ${e.message}`); }), LOOP);
    await use(logs);
    if (info.status !== info.expectedStatus || errors.length) console.log([...new Set([...errors, ...logs])].slice(0, 20).join('\n'));
    expect(errors, '頁面有未處理的錯誤').toEqual([]);
  }, { auto: true }],
});
export { expect };

export const VIEWPORTS = VP as ['phone' | 'tablet' | 'desktop', number, number][];
export const V = (n: string) => `dev/videos/${n}`;
/** E2E_NO_VIDEOS=1：假裝沒有測試影片（在本機模擬 CI：影片不進版本庫，CI 上本來就沒有） */
export const hasVideo = (n: string) => !process.env.E2E_NO_VIDEOS && existsSync(V(n));
export const fakeCamera = fake as (page: Page, file: string, base: string, o?: { deny?: number; canvas?: boolean }) => Promise<void>;

/** 截圖放哪：Chrome 的進版本庫（AUDIT.md 引用），WebKit 的只留在本機 */
export const shotDir = (browser: string) => (browser === 'webkit' ? 'node_modules/.e2e-shots/webkit' : 'docs/audit/after');
export const state = (page: Page) => page.evaluate(() => document.body.dataset.state);
export const waitState = (page: Page, s: string, timeout = 60_000) => page.waitForFunction((x) => document.body.dataset.state === x, s, { timeout });
export const text = (page: Page, id: string) => page.evaluate((i) => document.getElementById(i)?.textContent?.trim() ?? '', id);

/** 用影片檔走到「準備好了」（用到慣用手的動作會停在先選哪隻手） */
export async function openFile(page: Page, name: string): Promise<void> {
  // 和使用者一樣從練習設定頁選影片（首頁沒有直接開影片的路）；已經在即時分析就是換一支影片
  const at = await screen(page);
  if (at !== 'setup' && at !== 'live') await toSetup(page);
  await page.setInputFiles('#video-file', V(name));
  await waitState(page, 'align');
  await page.waitForFunction(() => /按「開始」|先選/.test(document.getElementById('align-status')!.textContent ?? ''), null, { timeout: 60_000 });
}

// ───── v0.5 的畫面：首頁 → 練習設定 → 即時分析；課堂紀錄、設定在下方導覽（即時分析時沒有導覽） ─────
export const screen = (page: Page) => page.evaluate(() => document.body.dataset.screen);
const waitScreen = (page: Page, s: string) => page.waitForFunction((x) => document.body.dataset.screen === x, s, { timeout: 15_000 });

/** 離開即時分析（左上角返回 = 停止相機）；做到一半會先問，這裡選「保留這一組」 */
export async function leaveLive(page: Page): Promise<void> {
  if ((await screen(page)) !== 'live') return;
  await page.click('#btn-live-back');
  const ask = page.locator('#ask-dialog[open]');
  await page.waitForFunction(() => document.body.dataset.screen !== 'live' || !!document.querySelector('#ask-dialog[open]'), null, { timeout: 15_000 });
  if (await ask.isVisible()) await ask.getByRole('button', { name: '保留這一組' }).click();
  await page.waitForFunction(() => document.body.dataset.screen !== 'live', null, { timeout: 15_000 });
}

/** 回首頁（從即時分析先停相機） */
export async function toHome(page: Page): Promise<void> {
  await leaveLive(page);
  if ((await screen(page)) === 'home') return;
  await page.evaluate(() => { for (let i = 0; i < 6 && document.body.dataset.screen !== 'home'; i++) document.querySelector<HTMLElement>(`[data-screen="${document.body.dataset.screen}"] [data-back], dialog.page[open] .back, #nav-home`)?.click(); });
  if ((await screen(page)) !== 'home') await page.click('#nav-home');
  await waitScreen(page, 'home');
}

/** 首頁上「目前的動作」那張卡片：按了到練習設定，不會換動作 */
export const homeCard = async (page: Page) => {
  const id = await page.evaluate(() => { const now = document.getElementById('action-name')!.textContent; return [...document.querySelectorAll<HTMLElement>('#home-actions [data-quick]')].find((b) => b.textContent!.replace(/（(桌球|羽球)）$/, '') === now)?.dataset.quick; });
  expect(id, '首頁有目前這個動作的卡片').toBeTruthy();
  return page.locator(`#home-actions [data-quick="${id}"]`);
};

/** 到練習設定頁：從首頁按目前動作的卡片，再選最上面的方式（預設就是「即時分析」）；已經在設定頁就不動 */
export async function toSetup(page: Page, entry: '#go-live' | '#go-file' | '#go-compare' = '#go-live'): Promise<void> {
  if ((await screen(page)) === 'setup') return;
  await toHome(page);
  await (await homeCard(page)).click();
  await waitScreen(page, 'setup');
  if (entry !== '#go-live') await page.click(entry);
  await expect(page.locator(entry)).toHaveAttribute('aria-checked', 'true');
}

/** 開相機：首頁 → 即時分析 → 開啟相機（三下以內） */
export async function openCamera(page: Page): Promise<void> {
  await toSetup(page);
  await page.click('#btn-open');
  await waitScreen(page, 'live');
}

/**
 * 開相機前先定好畫面：student（只有影像和提示）、teacher（打開詳細數字）、compare（和示範比較）。
 * 詳細數字是開了相機以後按上方的圖示打開，App 會記得；這裡直接寫進記住的設定再重新整理，等於上次已經打開過。
 */
export async function setMode(page: Page, m: 'student' | 'teacher' | 'compare'): Promise<void> {
  if (m !== 'compare') {
    await page.evaluate((mode) => { const k = 'pe-motion.settings'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? '{}'), mode })); }, m);
    await page.reload();
  }
  await toSetup(page, m === 'compare' ? '#go-compare' : '#go-live');
  await page.waitForFunction((x) => document.body.dataset.mode === x, m);
}

/** 到導覽列的頁面（課堂紀錄、設定）；課堂與資料的鎖頭在這兩頁的右上角（鎖定時每一頁都有）；即時分析時先停相機 */
export async function openPage(page: Page, btn: '#btn-report' | '#btn-settings' | '#btn-class' | '#btn-help'): Promise<void> {
  if (btn === '#btn-help') { await page.click(btn); return; }
  await toHome(page);
  if (btn === '#btn-class' && !(await page.isVisible(btn))) { await page.click('#btn-report'); await page.locator('#report-dialog[open]').waitFor(); }
  await page.click(btn);
  await page.locator(`${{ '#btn-report': '#report-dialog', '#btn-settings': '#settings-dialog', '#btn-class': '#class-dialog' }[btn]}[open]`).waitFor();
}

/** 選動作：練習設定頁的「換動作」→ 點那張卡片（回到練習設定） */
export async function pickAction(page: Page, id: string): Promise<void> {
  await toSetup(page);
  await page.click('#btn-action');
  await page.locator(`#picker-dialog .a-card[data-id=${id}]`).click();
  await waitScreen(page, 'setup');
}

/** 畫面上看得到、可以按的東西：太小、跑出畫面、被別的東西蓋住的清單 */
export async function tapProblems(page: Page, root = 'body'): Promise<string[]> {
  return page.evaluate((sel) => {
    const out: string[] = [];
    const vw = innerWidth, vh = innerHeight;
    const scope = document.querySelector(sel)!;
    for (const el of scope.querySelectorAll<HTMLElement>('button, select, summary, input:not([type=file]):not([type=radio]):not([type=checkbox]), .switch, .seg label')) {
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const name = el.id || el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 12) || el.tagName;
      if (r.width < 43.5 || r.height < 43.5) out.push(`太小 ${name} ${r.width.toFixed(0)}×${r.height.toFixed(0)}`);
      // 在可以捲動的面板或對話框裡，捲出去的不算
      let p = el.parentElement, scrolled = false;
      while (p && p !== document.body) { const o = getComputedStyle(p); if (/(auto|scroll)/.test(o.overflowY + o.overflowX)) { const q = p.getBoundingClientRect(); if (r.bottom > q.bottom + 1 || r.top < q.top - 1 || r.right > q.right + 1 || r.left < q.left - 1) scrolled = true; } p = p.parentElement; }
      if (scrolled) continue;
      const outside = (q: DOMRect) => q.left < -0.5 || q.top < -0.5 || q.right > vw + 0.5 || q.bottom > vh + 0.5;
      // 中間、上緣、下緣都要看：卡片壓到按鈕上面 10 點時，中間還是點得到
      const coveredBy = (q: DOMRect) => [q.height / 2, 3, q.height - 3].map((dy) => document.elementFromPoint(q.left + q.width / 2, q.top + dy)).find((top) => top && !el.contains(top) && !top.contains(el)) ?? null;
      let q = r;
      // 整頁可以上下捲（手機直向還沒開相機時）：在畫面外、或被黏在下面的操作區蓋住的，捲到畫面中間再看一次；捲過去還是看不到或被蓋住才算問題。
      // 左右超出不在這裡放過（整頁不該左右捲，noOverflow 另外檢查）。
      // body 的 overflow 會轉給整個視窗，所以捲的是 document.scrollingElement，不是 body（body.scrollTop 一直是 0）
      const se = document.scrollingElement!, pageScrolls = se.scrollHeight > innerHeight + 1;
      if (pageScrolls && q.left >= -0.5 && q.right <= vw + 0.5 && (outside(q) || coveredBy(q))) {
        // 把要看的那一點捲到畫面中間再看：橫放的手機，選動作的一張卡片比看得到的範圍還高，不可能一次看到整張
        const y = se.scrollTop;
        for (const dy of [q.height / 2, 3, q.height - 3]) {
          se.scrollTop += el.getBoundingClientRect().top + dy - vh / 2;
          const now = el.getBoundingClientRect(), at = now.top + dy, top = document.elementFromPoint(now.left + now.width / 2, at);
          if (at < 0 || at > vh) { out.push(`捲動後仍超出畫面 ${name}`); break; }
          if (top && !el.contains(top) && !top.contains(el)) { out.push(`捲動後仍被蓋住 ${name}（上面是 ${top.id || top.className}）`); break; }
        }
        se.scrollTop = y;
        continue;
      }
      if (outside(q)) { out.push(`超出畫面 ${name}`); continue; }
      const top = coveredBy(q);
      if (top) out.push(`被蓋住 ${name}（上面是 ${top.id || top.className}）`);
    }
    return out;
  }, root);
}

/** 整頁不左右捲。即時分析（相機開著）整個畫面固定、不能上下捲；
 *  其他畫面（首頁、練習設定、選動作、紀錄、設定）是一般的頁面，可以上下捲，但主要按鈕一打開就看得到、捲到底也看得到。 */
export async function noOverflow(page: Page): Promise<void> {
  const o = await page.evaluate(() => {
    const x = document.documentElement.scrollWidth - innerWidth, y = document.documentElement.scrollHeight - innerHeight;
    const sc = document.body.dataset.screen;
    const b = document.querySelector<HTMLElement>(sc === 'home' ? '#home-actions button' : sc === 'setup' ? '#btn-open' : '#沒有');
    if (sc === 'live' || !b || y <= 0) return { x, y, sc, top: true, bottom: true };
    const se = document.scrollingElement!, keep = se.scrollTop;
    // 首頁：第一張卡片要露出一半以上（橫放的手機放不下整張），下面的導覽蓋住的不算
    const low = Math.min(innerHeight, ...[...document.querySelectorAll('#tabbar')].filter((t) => getComputedStyle(t).position === 'fixed' && t.getBoundingClientRect().top > innerHeight / 2).map((t) => t.getBoundingClientRect().top));
    const seen = () => { const r = b.getBoundingClientRect(); return r.height > 0 && r.top >= -0.5 && (sc === 'home' ? Math.min(r.bottom, low) - r.top >= r.height / 2 : r.bottom <= innerHeight + 0.5); };
    se.scrollTop = 0; const top = seen();
    se.scrollTop = se.scrollHeight; const bottom = sc === 'setup' ? seen() : true; // 首頁的第一張卡片捲下去看不到沒關係
    se.scrollTop = keep;
    return { x, y, sc, top, bottom };
  });
  expect(o.x, '水平捲動').toBeLessThanOrEqual(0);
  if (o.sc === 'live') { expect(o.y, '即時分析整頁垂直捲動').toBeLessThanOrEqual(0); return; }
  expect(o.top, `${o.sc}：一打開就要看得到主要按鈕`).toBe(true);
  expect(o.bottom, `${o.sc}：捲到最下面也要看得到主要按鈕`).toBe(true);
}

/**
 * 假鏡頭：先把影片的幾段抓成圖（每秒 15 張），再用一半的速度一直輪流播。[從, 到] 秒；從 > 到就是倒著放；第三個數字 = 重複幾次（同一格停住用）。
 * 放慢是因為測試不用顯示卡，每秒只分析幾張。語音念的話存在 window.__said，圖都抓好了 window.__ready 是 true。
 */
export async function stillsCamera(page: Page, base: string, clip: string, parts: [number, number, number?][], W: number, H: number): Promise<void> {
  const url = new URL('__cam__.webm', base).href;
  await page.route('**/__cam__.webm', (r) => r.fulfill({ path: V(clip), contentType: clip.endsWith('.mp4') ? 'video/mp4' : 'video/webm' }));
  await page.addInitScript(({ src, parts: ps, W: w0, H: h0 }) => {
    const w = window as unknown as { __said: string[]; __ready: boolean };
    w.__said = [];
    speechSynthesis.speak = (u) => { w.__said.push(u.text); };
    MediaDevices.prototype.getUserMedia = async () => {
      const v = document.createElement('video');
      v.src = URL.createObjectURL(await (await fetch(src)).blob()); v.muted = true;
      await new Promise((ok) => v.addEventListener('loadeddata', ok, { once: true }));
      const shots: ImageBitmap[] = [];
      for (const [from, to, times = 1] of ps) for (let i = 0, n = Math.round(Math.abs(to - from) * 15); i <= n; i++) {
        v.currentTime = from + Math.sign(to - from) * (i / 15);
        await new Promise((ok) => v.addEventListener('seeked', ok, { once: true }));
        const shot = await createImageBitmap(v, { resizeWidth: w0, resizeHeight: h0 });
        for (let k = 0; k < times; k++) shots.push(shot);
      }
      const cv = document.createElement('canvas'); cv.width = w0; cv.height = h0;
      const g = cv.getContext('2d')!, t0 = performance.now();
      const tick = () => { g.drawImage(shots[Math.floor((performance.now() - t0) / (1000 / 7.5)) % shots.length], 0, 0); requestAnimationFrame(tick); };
      tick(); w.__ready = true;
      return cv.captureStream(30);
    };
    MediaDevices.prototype.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'fake', label: '測試影片', groupId: '' } as MediaDeviceInfo];
  }, { src: url, parts, W, H });
}
