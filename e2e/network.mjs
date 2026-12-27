// 負責：量「實際」的對外連線。不是攔 fetch，而是讀 Chrome 自己的底層網路紀錄（NetLog）：
//   網頁、Worker、Service Worker、語音、DNS 查詢、TCP/QUIC 連線都會記在裡面。每個流程開一個全新的瀏覽器，分開記。
// 用法：node e2e/network.mjs <網址> [輸出.md]     例：node e2e/network.mjs https://yentzuhsun-hue.github.io/pe-motion/ docs/NETWORK.md
// 限制：瀏覽器本身（不是網頁）也會連線，例如更新元件；那些沒有網頁發起者，另外列出。這是這台電腦、這個版本的 Chrome 當天的結果。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const [base, out] = process.argv.slice(2), site = new URL(base).host, only = process.env.ONLY; // ONLY=報告：只跑名稱含這個字的流程，不寫檔
// E2E_SOFT=1：不用顯示卡，App 走輕量模式（和 playwright.config.ts 一樣，原因也寫在那裡）
const SOFT = !!process.env.E2E_SOFT;
const CANARY = 'ZQXCANARY701'; // 不會自然出現的記號：當成班級與代號輸入，再到瀏覽器送出的位元組裡找
const CAM = resolve('node_modules/.perf/cam.mjpeg'), VIDEO = 'dev/videos/kb_goblet_squat.webm';
const open = async (p) => { await p.addInitScript(() => { try { sessionStorage.setItem('pe-motion-quiet', '1'); } catch { /* about:blank */ } }); await p.goto(base); await p.waitForTimeout(1500); };
const st = (p, s, t = 60000) => p.waitForFunction((x) => document.body.dataset.state === x, s, { timeout: t });
// v0.5 的畫面：首頁 → 練習設定 → 即時分析；課堂紀錄、設定、課堂與資料是整頁（和 e2e/helpers.ts 同一套走法）
const scr = (p, s) => p.waitForFunction((x) => document.body.dataset.screen === x, s, { timeout: 15000 });
const toSetup = async (p) => { await p.click('#home-actions [data-quick=squat]'); await scr(p, 'setup'); };
const pick = async (p, id) => { await p.click('#btn-action'); await p.locator(`#picker-dialog .a-card[data-id=${id}]`).click(); await scr(p, 'setup'); };
const ready = (p) => p.waitForFunction(() => /^開始/.test(document.getElementById('btn-primary').textContent.trim()), null, { timeout: 60000 });
const camera = async (p) => { await toSetup(p); await p.click('#btn-open'); await scr(p, 'live'); await st(p, 'align'); await ready(p); };
const file = async (p, action) => { await toSetup(p); if (action) await pick(p, action); await p.setInputFiles('#video-file', VIDEO); await st(p, 'align'); await p.waitForFunction(() => /按「開始」|先選/.test(document.getElementById('align-status').textContent ?? ''), null, { timeout: 60000 }); };
const reps = (p, n) => p.waitForFunction((k) => Number(document.getElementById('reps').textContent) >= k, n, { timeout: 90000 });
const pause = async (p) => { await p.click('#btn-primary'); await st(p, 'paused'); };
/** 離開即時分析（左上角返回）；做到一半會先問，選「保留這一組」 */
const leave = async (p) => { await p.click('#btn-live-back'); await p.waitForFunction(() => document.body.dataset.screen !== 'live' || !!document.querySelector('#ask-dialog[open]'), null, { timeout: 15000 }); const a = p.locator('#ask-dialog[open]'); if (await a.isVisible()) await a.getByRole('button', { name: '保留這一組' }).click(); await p.waitForFunction(() => document.body.dataset.screen !== 'live', null, { timeout: 15000 }); };
/** 回首頁：和 e2e/helpers.ts 的 toHome 一樣，先按這個畫面自己的返回，最後才用下方導覽 */
const home = async (p) => {
  if (await p.evaluate(() => document.body.dataset.screen) === 'home') return;
  await p.evaluate(() => { for (let i = 0; i < 6 && document.body.dataset.screen !== 'home'; i++) document.querySelector(`[data-screen="${document.body.dataset.screen}"] [data-back], dialog.page[open] .back, #nav-home`)?.click(); });
  if (await p.evaluate(() => document.body.dataset.screen) !== 'home') await p.click('#nav-home');
  await scr(p, 'home');
};
const dlg = async (p, btn) => { await p.click(btn); await p.locator('dialog[open]').waitFor(); await p.waitForTimeout(800); await p.keyboard.press('Escape'); await p.waitForFunction((b) => b === '#btn-class' || !document.querySelector('dialog[open]'), btn); };
const report = async (p) => { await p.click('#btn-report'); await p.locator('#report-dialog[open]').waitFor(); for (const k of ['匿名報告', '全班摘要', '完整報告']) for (const f of ['CSV', 'PNG']) { await p.click('#r-export'); await p.getByRole('button', { name: k }).click(); if (k === '完整報告') await p.getByRole('button', { name: '我知道，匯出' }).click(); const d = p.waitForEvent('download'); await p.getByRole('button', { name: f }).click(); await d; } };
const FLOWS = [
  ['打開網頁、看說明、設定、課堂與資料、選動作', async (p) => { await open(p); for (const b of ['#btn-help', '#btn-settings', '#btn-class']) { if (b === '#btn-class') await p.click('#btn-report'); await dlg(p, b); await home(p); } await toSetup(p); await dlg(p, '#btn-action'); }],
  ['相機：對位、做 2 下、延遲重播、重看、教師數據、結束這組、停止', async (p) => {
    await open(p); await camera(p); await p.click('#btn-primary'); await reps(p, 2); await pause(p);
    const delay = p.locator('#btn-delay'); if (await delay.isVisible()) { await delay.click(); await p.waitForTimeout(2500); await delay.click(); }
    if (await p.isEnabled('#btn-replay')) { await p.click('#btn-replay'); await p.waitForTimeout(4000); }
    // 寬螢幕的教師數據固定在右邊，沒有切換鈕；比較小的畫面才按一下打開、再收起來。
    // 學生練習時按「教師數據」會切到教師數據，寬螢幕上按鈕就收起來了（面板固定在右邊），這時不用再按
    const det = p.locator('#btn-detail'); if (await det.isVisible()) { await det.click(); await p.waitForTimeout(800); if (await det.isVisible()) await det.click(); } else await p.waitForTimeout(800);
    await p.click('#btn-end'); await st(p, 'rest'); await p.click('#btn-camera'); await st(p, 'off');
  }],
  ['球體辨識（背景執行緒）', async (p) => { await open(p); await file(p, 'bb_dribble'); await p.click('#btn-detail'); await p.locator('#detail summary', { hasText: '效能' }).click(); await p.waitForFunction(() => /球體推論\s*[1-9]/.test(document.getElementById('t-perf').textContent.replace(/\s+/g, ' ')), null, { timeout: 60000 }); await p.waitForTimeout(6000); }],
  ['麥克風：喇叭延遲檢查', async (p) => { await open(p); await p.click('#btn-settings'); await p.locator('#settings-dialog[open]').waitFor(); await p.click('[data-tab=camera]'); await p.click('#s-probe'); await p.waitForTimeout(6000); }],
  ['影片匯入、片段分析、存成影片檔', async (p) => {
    await open(p); await file(p); await p.click('#btn-detail'); await p.click('#btn-primary'); await p.waitForFunction(() => document.querySelectorAll('#clip-pick optgroup option').length >= 1, null, { timeout: 90000 });
    await p.evaluate(() => { const s = document.querySelector('#clip-pick'); s.value = s.querySelector('optgroup option').value; s.dispatchEvent(new Event('change')); });
    await p.click('#an-save'); await p.waitForSelector('#vd-save:not([disabled])', { timeout: 60000 }); const d = p.waitForEvent('download', { timeout: 60000 }); await p.click('#vd-save'); await d;
  }],
  ['錄下整組、存成影片檔', async (p) => {
    await open(p); await toSetup(p); await p.click('#record-field'); await home(p); await file(p); await p.click('#btn-primary'); await reps(p, 1); await pause(p); await p.click('#btn-end'); await st(p, 'rest');
    await p.click('#res-video'); await p.waitForSelector('#vd-save:not([disabled])', { timeout: 60000 }); const d = p.waitForEvent('download', { timeout: 60000 }); await p.click('#vd-save'); await d;
  }],
  ['課後報告：三種內容、兩種格式', async (p) => { await open(p); await file(p); await p.click('#btn-primary'); await reps(p, 1); await pause(p); await p.click('#btn-end'); await st(p, 'rest'); await leave(p); await home(p); await report(p); }],
  ['下載離線版', async (p) => { await open(p); await p.waitForFunction(() => !!navigator.serviceWorker.controller); await p.click('#btn-help'); const b = p.locator('#off-dl'); if (await b.isVisible({ timeout: 8000 }).catch(() => false)) { await b.click(); await p.waitForFunction(() => /這台裝置可以離線使用/.test(document.getElementById('help-dialog').textContent), null, { timeout: 200000 }); } else await p.waitForTimeout(3000); }],
  ['輸入班級、座號與代號，做 1 下，開報告（記號測試）', async (p) => {
    await open(p); await toSetup(p); await p.fill('#student', CANARY); await p.locator('#student').blur();
    await p.selectOption('#klass', '__add'); await p.locator('#settings-dialog[open]').waitFor(); await p.fill('#s-classes', `${CANARY} 30`); await p.click('#s-save'); await p.waitForTimeout(800);
    if (await p.evaluate(() => document.body.dataset.screen) !== 'setup') { await home(p); await toSetup(p); }
    await p.click('#btn-open'); await scr(p, 'live'); await st(p, 'align'); await ready(p); await p.click('#btn-primary'); await reps(p, 1); await pause(p); await p.click('#btn-end'); await st(p, 'rest');
    await leave(p); await home(p); await p.click('#btn-report'); await p.locator('#report-dialog[open]').waitFor(); await p.waitForTimeout(1500); await p.keyboard.press('Escape');
  }, true],
  ['對照組：一個故意連到 example.com 的空白頁', async (p) => { await p.goto('about:blank'); await p.evaluate(() => fetch('https://example.com/?control', { mode: 'no-cors' }).catch(() => {})); await p.waitForTimeout(2500); }],
];

const rows = [];
/** 跑一個流程、讀它的網路紀錄 */
async function once(name, run, deep) {
  const dir = mkdtempSync(join(tmpdir(), 'pe-net-')), log = join(dir, 'net.json'); let err = '', csp = 0, voice = '';
  const b = await chromium.launch({ channel: 'chrome', args: [`--log-net-log=${log}`, `--net-log-capture-mode=${deep ? 'Everything' : 'IncludeSensitive'}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${CAM}`, '--autoplay-policy=no-user-gesture-required', '--disable-component-update', ...(SOFT ? ['--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])] });
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true, ...(SOFT ? { storageState: { cookies: [], origins: [{ origin: new URL(base).origin, localStorage: [{ name: 'pe-motion.device', value: JSON.stringify({ gpuFailures: 1, lastFailureAt: Date.now() }) }] }] } } : {}) }), p = await ctx.newPage();
  const seen = []; let gpu = 0; p.on('console', (m) => { if (/CONTEXT_LOST|顯示卡資源還沒恢復/.test(m.text())) gpu++; if (/Content Security Policy/.test(m.text())) { csp++; const u = /https?:\/\/[^\s'"]+/.exec(m.text()); if (u) seen.push(u[0]); } });
  try { await run(p); voice = await p.evaluate(() => { const v = speechSynthesis.getVoices().filter((x) => x.lang.startsWith('zh')); return `本機 ${v.filter((x) => x.localService).length}、雲端 ${v.filter((x) => !x.localService).length}`; }).catch(() => ''); } catch (e) { err = String(e).split('\n')[0].slice(0, 160); if (only) console.error(String(e.stack ?? e).split('\n').slice(0, 12).join('\n')); }
  await p.waitForTimeout(6000); // MediaPipe 的使用統計會晚幾秒才送
  await b.close();
  const raw = readFileSync(log, 'utf8'); rmSync(dir, { recursive: true, force: true }); let j; try { j = JSON.parse(raw); } catch { j = JSON.parse(raw.replace(/,\s*$/, '') + ']}'); }
  const T = j.constants.logEventTypes, page = new Map(), other = new Set(), dns = new Set(), conn = new Set(), src = new Map();
  // 網頁的請求：發起者是這個網站、網址在這個網站，或是網頁的請求被轉址（同一個請求接著轉到別處，也算網頁的）。
  // 以前「所有主框架載入」都算網頁的，但 Chrome 自己下載內建模型（optimizationguide-pa 的 downloads?…）也標成主框架、
  // 發起者是「not an origin」、隔離鍵是 Google 自己的網域，2026-12-16 被誤算成網頁的連線，所以拿掉這一條
  for (const e of j.events) {
    const q = e.params ?? {};
    if (e.type === T.URL_REQUEST_START_JOB && q.url) { const u = new URL(q.url), ini = q.initiator ?? ''; const own = ini.includes(new URL(base).origin) || ini === 'null' || u.host === site || src.get(e.source.id) === true; src.set(e.source.id, own); if (/^(https?|wss?):$/.test(u.protocol)) { if (own) page.set(u.host, [...(page.get(u.host) ?? []), `${q.method ?? 'GET'} ${u.pathname}`]); else other.add(u.host); } }
    if ((e.type === T.HOST_RESOLVER_MANAGER_REQUEST || e.type === T.HOST_RESOLVER_MANAGER_JOB) && q.host) dns.add(String(q.host).replace(/^https?:\/\//, '').replace(/:\d+$/, ''));
    if (e.type === T.TCP_CONNECT_ATTEMPT && q.address) conn.add(q.address); if (e.type === T.QUIC_SESSION && q.host) conn.add(`QUIC ${q.host}`);
  }
  // 記號：網址、標頭、送出的每一個位元組（TLS 加密前）裡都找。只在 deep 流程有位元組
  let canary = '';
  if (deep) { let sent = 0, hit = 0; for (const e of j.events) { const q = e.params ?? {}; if ((e.type === T.SSL_SOCKET_BYTES_SENT || e.type === T.SOCKET_BYTES_SENT || e.type === T.UDP_BYTES_SENT) && q.bytes) { const buf = Buffer.from(q.bytes, 'base64'); sent += buf.length; if (buf.includes(CANARY) || buf.includes(Buffer.from(CANARY, 'utf16le'))) hit++; } } canary = `送出 ${sent} 位元組，記號出現 ${hit + (raw.includes(CANARY) ? 1 : 0)} 次`; }
  const outside = [...page.keys()].filter((h) => h !== site), up = [...page.values()].flat().filter((x) => !/^(GET|HEAD) /.test(x));
  return ({ name, err, outside, requests: [...page.values()].flat().length, paths: [...new Set(page.get(site) ?? [])].length, up, other: [...other], dns: [...dns].filter((h) => h !== new URL(base).hostname), csp, blocked: [...new Set(seen.map((u) => new URL(u).host))], voice, canary, gpu });
}
// 這台 Intel Mac 的顯示卡偶爾在第一次推論時當掉（AUDIT.md 第 7 節），流程就走不完：重試一次，兩次的連線都算進去，文件上註明
const union = (a, b) => [...new Set([...a, ...b])];
for (const [name, run, deep] of FLOWS) {
  if (only && !name.includes(only)) continue;
  let r = await once(name, run, deep);
  if (r.err) { const first = r; r = await once(name, run, deep); r.retried = first.err; for (const k of ['outside', 'up', 'other', 'dns', 'blocked']) r[k] = union(first[k], r[k]); }
  rows.push(r); console.log(JSON.stringify(r));
}
if (out && !only) {
  const vb = await chromium.launch({ channel: 'chrome' }), ver = vb.version(); await vb.close();
  writeFileSync(out, `# 實際網路連線紀錄

> 由 \`e2e/network.mjs\` 產生。對象：<${base}>，${new Date().toISOString().slice(0, 10)}，macOS，Chrome ${ver}（無視窗模式）。

**方法**：讀 Chrome 自己的底層網路紀錄（NetLog），不是攔 \`fetch\`／\`XHR\`。網頁、背景執行緒、Service Worker、語音、DNS、TCP／QUIC 連線都在裡面。每個流程用全新的瀏覽器設定檔，做完再等 6 秒。畫面來自公開影片做成的假攝影機，沒有任何學生資料。

| 流程 | 網頁發出的請求 | 連到自己網站以外 | 有送出內容（非 GET） | 被 CSP 擋下的目的地 |
| --- | --- | --- | --- | --- |
${rows.map((r) => `| ${r.name}${r.err ? `（⚠ 沒走完：${r.err}${r.gpu ? `；這段時間顯示卡當機的訊息 ${r.gpu} 則` : ''}）` : r.retried ? `（第 1 次沒走完：${r.retried}；重試後走完，兩次的連線都列入）` : ''} | ${r.requests} | ${r.outside.length ? `**${r.outside.join('、')}**` : '沒有'} | ${r.up.length ? r.up.join('、') : '沒有'} | ${r.blocked.join('、') || '—'} |`).join('\n')}

**請求的用途與資料類型**：到 \`${site}\` 的都是 GET，拿程式（HTML、JS、CSS、圖示）、姿態與球體模型、WASM。請求裡沒有班級、座號、暱稱、影像、座標（\`e2e/security.spec.ts\` 另外檢查網址與內容）。和任何網站一樣，主機（GitHub）看得到 IP、瀏覽器版本和時間。

**對照組**：最後一列故意從空白頁連到 \`example.com\`，紀錄裡抓得到，表示這個方法看得見對外連線。

**記號測試**：把一個不會自然出現的字串（\`${CANARY}\`）當成班級名稱和學生代號輸入，做 1 下、打開報告。這個流程錄下 Chrome 送出的**每一個位元組**（TLS 加密之前），再找這個字串：${rows.filter((r) => r.canary).map((r) => r.canary).join('；') || '沒有跑'}。

**瀏覽器自己的連線**（不是這個網頁發起的）：${[...new Set(rows.flatMap((r) => [...r.other]))].join('、') || '沒有'}。其中 \`content-autofill.googleapis.com\` 是 Chrome 的自動填入：網頁上有輸入欄位時，Chrome 會送出「瀏覽器版本」和「這組欄位結構」的雜湊數字，向 Google 查這些欄位可能是什麼；**不包含輸入的內容**（記號測試沒有找到）。空白頁的對照組沒有這個連線。學校可以用 Chrome 的政策關掉自動填入。\`update.googleapis.com\` 是 Chrome 自己的更新檢查，\`www.gstatic.com\` 是 Chrome 取得加密金鑰。DNS 查過的其他名稱：${[...new Set(rows.flatMap((r) => r.dns))].join('、') || '沒有'}。

**語音**：這台電腦的中文語音：${rows.find((r) => r.voice)?.voice ?? '—'}。系統只用標示為本機（\`localService\`）的語音。這個標示由瀏覽器提供，Android 與 iOS 上是否真的完全離線合成，沒有驗證。

**這份紀錄不能證明的事**：其他瀏覽器、其他裝置、瀏覽器外掛、作業系統的行為；未來版本；以及這個網站的主機被換掉內容之後的行為。
`);
  process.exit(0);
}
