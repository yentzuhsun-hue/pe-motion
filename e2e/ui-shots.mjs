// 介面改版前後的截圖與量測（docs/UI-v0.5.md 對照用）。不是自動測試，結果要人看。
// 用法：node e2e/ui-shots.mjs <網址> <輸出資料夾> <v042|v050|v016>
//   網址：本機 dist（python3 -m http.server）或測試網站。鏡頭一律是假的（dev/videos 的公開影片），不開真的相機。
// 量什麼（每張截圖一筆，寫進 <輸出資料夾>/metrics.json）：
//   stageShare：影像區（.stage，含黑邊）看得到的高度 ÷ 視窗高度
//   videoShare：影像實際顯示的高度 ÷ 視窗高度（object-fit: contain 之後的影像，不含黑邊；假鏡頭是橫的 16:9，手機直放時本來就矮）
//   small：看得到、可以按的元素裡，寬或高小於 44 CSS px 的數量（列出前幾個）；包在 <label> 裡的開關以整個 label 算
//   minLabel：看得到的按鈕文字最小字級（px）
//   scrollY：整頁可以往下捲多少（0 = 不用捲）
// 只重拍幾種大小：ONLY=320x568,360x600 node e2e/ui-shots.mjs …（量測併回原本的 metrics.json）
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fakeCamera } from './viewports.mjs';

const [base, out, ver = 'v050'] = process.argv.slice(2);
if (!base || !out) { console.error('用法：node e2e/ui-shots.mjs <網址> <輸出資料夾> <v042|v050|v016>'); process.exit(1); }
mkdirSync(out, { recursive: true });

// 改版要求列的 13 種畫面大小
export const SIZES = [
  ['phone', 320, 568], ['phone', 360, 600], ['phone', 360, 800], ['phone', 390, 844], ['phone', 430, 932],
  ['phone', 667, 375], ['phone', 844, 390],
  ['tablet', 768, 1024], ['tablet', 820, 1180], ['tablet', 1024, 768], ['tablet', 1366, 1024],
  ['desktop', 1440, 900], ['desktop', 1920, 1080],
];
// 次要畫面只拍代表尺寸：手機直、手機橫、平板直、電腦
const REP = new Set(['360x800', '844x390', '820x1180', '1440x900']);
const FILE = 'dev/videos/kb_goblet_squat.webm';

const measure = (page) => page.evaluate(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; };
  // 影像：看得到的最大一張畫布，依影片比例算出 contain 之後真正有影像的高度
  let videoShare = 0;
  for (const c of document.querySelectorAll('canvas')) {
    if (!vis(c) || c.width < 50) continue;
    const r = c.getBoundingClientRect(), ar = c.width / c.height;
    const h = Math.min(r.height, r.width / ar);
    const visibleH = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    videoShare = Math.max(videoShare, Math.min(h, visibleH) / innerHeight);
  }
  const st = document.querySelector('.stage');
  let stageShare = 0;
  if (st && vis(st)) { const r = st.getBoundingClientRect(); stageShare = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / innerHeight; }
  const small = [], fonts = [];
  for (const e of document.querySelectorAll('button, select, input:not([type=hidden]), a[href], [role=radio], summary')) {
    if (!vis(e) || e.closest('dialog:not([open])')) continue;
    let r = e.getBoundingClientRect();
    // 開關、勾選框包在整列可以按的 <label> 裡：按得到的範圍是那一列
    const lab = e.tagName === 'INPUT' ? e.closest('label') : null;
    if (lab) { const q = lab.getBoundingClientRect(); if (q.width >= r.width && q.height >= r.height) r = q; }
    if (r.width < 44 - 0.5 || r.height < 44 - 0.5) small.push(`${e.id || e.textContent.trim().slice(0, 8) || e.getAttribute('aria-label') || e.tagName}:${Math.round(r.width)}×${Math.round(r.height)}`);
    if (e.tagName === 'BUTTON') {
      // 按鈕裡真正有字的元素的字級（字級 0 = 視覺上藏起來、只給讀螢幕軟體，不算）
      const t = [...e.querySelectorAll('*'), e].filter((x) => [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
      for (const x of t) { const f = parseFloat(getComputedStyle(x).fontSize); if (f > 0 && vis(x)) fonts.push(f); }
      const after = getComputedStyle(e, '::after');
      if (after.content && after.content !== 'none' && after.content !== '""' && after.display !== 'none') fonts.push(parseFloat(after.fontSize));
    }
  }
  const se = document.scrollingElement;
  return { stageShare: +stageShare.toFixed(3), videoShare: +videoShare.toFixed(3), small: small.length, smallList: small.slice(0, 8), minLabel: fonts.length ? Math.min(...fonts) : null, scrollY: se.scrollHeight - innerHeight };
});

const metrics = [];
const shot = async (page, w, h, name) => {
  await page.waitForTimeout(500);
  const m = await measure(page);
  metrics.push({ size: `${w}x${h}`, state: name, ...m });
  await page.screenshot({ path: `${out}/${w}x${h}-${name}.jpg`, type: 'jpeg', quality: 60 });
  console.log(`${w}x${h} ${name}`, JSON.stringify(m));
};

// 各版本怎麼走到每個畫面
const drive = {
  v042: {
    async home(page) { await page.waitForSelector('#setup .setup-steps li'); },
    async toLive(page) {
      await page.setInputFiles('#video-file', FILE);
      await page.waitForFunction(() => document.body.dataset.state === 'align', null, { timeout: 60000 });
      await page.waitForFunction(() => /按「開始」|先選/.test(document.getElementById('align-status')?.textContent ?? ''), null, { timeout: 90000 });
    },
    async start(page) { await page.click('#btn-primary'); await page.waitForFunction(() => document.body.dataset.state === 'running', null, { timeout: 30000 }); await page.waitForTimeout(2500); },
    async pause(page) { await page.click('#btn-primary'); await page.waitForFunction(() => document.body.dataset.state === 'paused'); },
    others: [
      ['picker', async (p) => { await p.click('#btn-action'); await p.waitForSelector('#picker-dialog[open]'); }],
      ['settings', async (p) => { await p.click('#btn-settings'); await p.waitForSelector('#settings-dialog[open]'); }],
      ['report', async (p) => { await p.click('#btn-report'); await p.waitForSelector('#report-dialog[open]'); }],
      ['class', async (p) => { await p.click('#btn-class'); await p.waitForSelector('#class-dialog[open]'); }],
    ],
  },
  v050: {
    async home(page) { await page.waitForSelector('#home-actions [data-quick]'); },
    async toLive(page) {
      await page.click('#go-live');
      await page.waitForFunction(() => document.body.dataset.screen === 'setup');
      await page.setInputFiles('#video-file', FILE);
      await page.waitForFunction(() => document.body.dataset.screen === 'live' && document.body.dataset.state === 'align', null, { timeout: 60000 });
      await page.waitForFunction(() => document.getElementById('btn-primary')?.getAttribute('aria-disabled') === 'false', null, { timeout: 90000 });
    },
    // 開始後等到真的數到 1 下（有次數、有提示時才是上課中的樣子）
    async start(page) {
      await page.click('#btn-primary');
      await page.waitForFunction(() => document.body.dataset.state === 'running', null, { timeout: 30000 });
      await page.waitForFunction(() => Number(document.getElementById('reps')?.textContent) >= 1, null, { timeout: 90000 });
    },
    async pause(page) { await page.click('#btn-primary'); await page.waitForFunction(() => document.body.dataset.state === 'paused'); },
    async after(page, w, h) {
      await page.click('#btn-end');
      await page.waitForFunction(() => document.body.dataset.state === 'rest');
      await shot(page, w, h, '5-result');
      // 教師數據：寬螢幕固定在右邊，其他畫面在影像下面（直）或右邊（橫），不蓋住下面的按鈕
      await page.click('#btn-detail');
      await page.waitForFunction(() => document.body.dataset.mode === 'teacher' && getComputedStyle(document.getElementById('detail')).display !== 'none');
      await page.waitForTimeout(400);
      await shot(page, w, h, '6-teacher');
    },
    others: [
      ['setup', async (p) => { await p.click('#go-live'); await p.waitForFunction(() => document.body.dataset.screen === 'setup'); }],
      ['picker', async (p) => { await p.click('#home-all'); await p.waitForSelector('#picker-dialog[open]'); }],
      ['settings', async (p) => { await p.click('#btn-settings'); await p.waitForSelector('#settings-dialog[open]'); }],
      ['report', async (p) => { await p.click('#btn-report'); await p.waitForSelector('#report-dialog[open]'); }],
      ['class', async (p) => { await p.click('#btn-class'); await p.waitForSelector('#class-dialog[open]'); }],
      ['camera', async (p) => {
        await p.click('#go-live'); await p.click('#btn-open');
        await p.waitForFunction(() => document.body.dataset.state === 'align', null, { timeout: 60000 });
        await p.waitForTimeout(2500);
      }],
      ['compare', async (p) => {
        await p.click('#go-compare'); await p.waitForFunction(() => document.body.dataset.screen === 'setup');
        await p.setInputFiles('#video-file', FILE);
        await p.waitForFunction(() => document.body.dataset.state === 'align', null, { timeout: 60000 });
        await p.waitForTimeout(2500);
      }],
      ['who', async (p) => {
        await p.click('#go-live'); await p.setInputFiles('#video-file', FILE);
        await p.waitForFunction(() => document.body.dataset.state === 'align', null, { timeout: 60000 });
        await p.click('#btn-who'); await p.waitForSelector('#who-sheet[open]');
      }],
    ],
  },
};
// v0.16 起：首頁是動作卡片（按了到練習設定），方式在練習設定最上面選，鎖頭在課堂紀錄、設定
drive.v016 = {
  ...drive.v050,
  async toLive(page) {
    await page.click('#home-actions [data-quick=squat]');
    await page.waitForFunction(() => document.body.dataset.screen === 'setup');
    await page.setInputFiles('#video-file', FILE);
    await page.waitForFunction(() => document.body.dataset.screen === 'live' && document.body.dataset.state === 'align', null, { timeout: 60000 });
    await page.waitForFunction(() => document.getElementById('btn-primary')?.getAttribute('aria-disabled') === 'false', null, { timeout: 90000 });
  },
  others: drive.v050.others.map(([name, go]) => [name, async (p) => {
    // 舊的步驟裡「按首頁的入口」換成「按卡片，再選方式」；其他照舊
    const page = { ...Object.fromEntries(['waitForFunction', 'waitForSelector', 'waitForTimeout', 'setInputFiles'].map((k) => [k, p[k].bind(p)])), async click(s) {
      if (/^#go-|^#home-all/.test(s)) { await p.click('#home-actions [data-quick=squat]'); await p.click(s === '#home-all' ? '#btn-action' : s); return; }
      if (s === '#btn-class') await p.click('#btn-report');
      await p.click(s);
    } };
    await go(page);
  }]),
};
const d = drive[ver];
if (!d) { console.error(`不認得的版本 ${ver}`); process.exit(1); }

const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
// ONLY=320x568,360x600：只重拍這幾種大小，量測併回原本的 metrics.json
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
for (const [kind, w, h] of SIZES.filter(([, w, h]) => !ONLY || ONLY.has(`${w}x${h}`))) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: kind !== 'desktop', isMobile: kind === 'phone', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.addInitScript(() => { try { sessionStorage.setItem('pe-motion-quiet', '1'); } catch { /* about:blank */ } }); // 開場畫面先略過
  await fakeCamera(page, 'dev/videos/cdc_half_squat.webm', base);
  try {
    await page.goto(base); await d.home(page); await shot(page, w, h, '1-home');
    if (REP.has(`${w}x${h}`)) for (const [name, go] of d.others) { await page.goto(base); await d.home(page); await go(page); await shot(page, w, h, `0-${name}`); }
    await page.goto(base); await d.home(page);
    await d.toLive(page); await shot(page, w, h, '2-align');
    await d.start(page); await shot(page, w, h, '3-running');
    await d.pause(page); await shot(page, w, h, '4-paused');
    if (d.after) await d.after(page, w, h);
  } catch (e) {
    console.log(`${w}x${h} 失敗`, String(e).split('\n')[0], JSON.stringify(await page.evaluate(() => ({ state: document.body.dataset.state, pill: document.querySelector('.status-pill')?.textContent?.trim(), reps: document.getElementById('reps')?.textContent })).catch(() => null)));
    metrics.push({ size: `${w}x${h}`, error: String(e).split('\n')[0] });
    await page.screenshot({ path: `${out}/${w}x${h}-fail.jpg`, type: 'jpeg', quality: 60 }).catch(() => {});
  }
  await ctx.close();
}
await browser.close();
const keep = ONLY && existsSync(`${out}/metrics.json`) ? JSON.parse(readFileSync(`${out}/metrics.json`, 'utf8')).filter((r) => !ONLY.has(r.size)) : [];
writeFileSync(`${out}/metrics.json`, JSON.stringify([...keep, ...metrics], null, 1) + '\n');
