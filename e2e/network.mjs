// 負責：量「實際」的對外連線。不是攔 fetch，而是讀 Chrome 自己的底層網路紀錄（NetLog）：
//   網頁、Worker、Service Worker、語音、DNS 查詢、TCP/QUIC 連線都會記在裡面。每個流程開一個全新的瀏覽器，分開記。
// 用法：node e2e/network.mjs <網址> [輸出.md]     例：node e2e/network.mjs https://yentzuhsun-hue.github.io/pe-motion/ docs/NETWORK.md
// 限制：瀏覽器本身（不是網頁）也會連線，例如更新元件；那些沒有網頁發起者，另外列出。這是這台電腦、這個版本的 Chrome 當天的結果。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const [base, out] = process.argv.slice(2), site = new URL(base).host;
const CAM = resolve('node_modules/.perf/cam.mjpeg'), VIDEO = 'dev/videos/kb_goblet_squat.webm';
const open = async (p) => { await p.goto(base); await p.waitForTimeout(1500); };
const st = (p, s, t = 60000) => p.waitForFunction((x) => document.body.dataset.state === x, s, { timeout: t });
const camera = async (p) => { await p.click('#btn-primary'); await st(p, 'align'); await p.waitForFunction(() => /開始/.test(document.getElementById('btn-primary').textContent), null, { timeout: 60000 }); };
const reps = (p, n) => p.waitForFunction((k) => Number(document.getElementById('reps').textContent) >= k, n, { timeout: 90000 });
const report = async (p) => { await p.click('#btn-report'); for (const k of ['匿名報告', '全班摘要', '完整報告']) for (const f of ['CSV', 'PNG']) { await p.click('#r-export'); await p.getByRole('button', { name: k }).click(); if (k === '完整報告') await p.getByRole('button', { name: '我知道，匯出' }).click(); const d = p.waitForEvent('download'); await p.getByRole('button', { name: f }).click(); await d; } };
const FLOWS = [
  ['打開網頁、看說明與設定', async (p) => { await open(p); for (const b of ['#btn-help', '#btn-settings', '#btn-class', '#btn-action']) { await p.click(b); await p.waitForTimeout(800); await p.keyboard.press('Escape'); } }],
  ['相機：對位、做 2 下、語音回饋、延遲、重看、教師與比較模式、停止', async (p) => {
    await open(p); await camera(p); await p.click('#btn-primary'); await reps(p, 2); await p.click('#btn-delay'); await p.waitForTimeout(2500); await p.click('#btn-delay'); await p.click('#btn-replay'); await p.waitForTimeout(4000);
    await p.click('#mode [data-mode=teacher]'); await p.waitForTimeout(800); await p.click('#mode [data-mode=compare]'); await p.waitForTimeout(800); await p.click('#btn-end').catch(() => {}); await p.click('#btn-camera'); await st(p, 'off');
  }],
  ['球體辨識（背景執行緒）', async (p) => { await open(p); await p.click('#btn-action'); await p.locator('.a-card[data-id=bb_dribble]').click(); await p.click('#btn-primary'); await st(p, 'align'); await p.click('#mode [data-mode=teacher]'); await p.waitForFunction(() => /球體推論\s*[1-9]/.test(document.getElementById('t-perf').textContent), null, { timeout: 60000 }); await p.waitForTimeout(6000); }],
  ['麥克風：喇叭延遲檢查', async (p) => { await open(p); await p.click('#btn-settings'); await p.click('[data-tab=camera]'); await p.click('#s-probe'); await p.waitForTimeout(6000); }],
  ['影片匯入、片段分析、存成影片檔', async (p) => {
    await open(p); await p.setInputFiles('#video-file', VIDEO); await st(p, 'align'); await p.waitForTimeout(4000); await p.click('#mode [data-mode=teacher]'); await p.click('#btn-primary'); await reps(p, 1); await p.waitForFunction(() => document.querySelectorAll('#clip-pick optgroup option').length >= 1, null, { timeout: 60000 });
    await p.click('#btn-primary'); await p.evaluate(() => { const s = document.querySelector('#clip-pick'); s.value = s.querySelector('optgroup option').value; s.dispatchEvent(new Event('change')); }); await p.click('#an-save'); const d = p.waitForEvent('download', { timeout: 60000 }); await p.locator('#ask-dialog button').first().click(); await d;
  }],
  ['課後報告：三種內容、兩種格式', async (p) => { await open(p); await p.setInputFiles('#video-file', VIDEO); await st(p, 'align'); await p.waitForTimeout(4000); await p.click('#btn-primary'); await reps(p, 1); await p.click('#btn-end'); await report(p); }],
  ['下載離線版', async (p) => { await open(p); await p.waitForFunction(() => !!navigator.serviceWorker.controller); await p.click('#btn-help'); const b = p.locator('#off-dl'); if (await b.isVisible({ timeout: 8000 }).catch(() => false)) { await b.click(); await p.waitForFunction(() => /可以離線使用。/.test(document.getElementById('h-offline').textContent), null, { timeout: 200000 }); } else await p.waitForTimeout(3000); }],
  ['對照組：一個故意連到 example.com 的空白頁', async (p) => { await p.goto('about:blank'); await p.evaluate(() => fetch('https://example.com/?control', { mode: 'no-cors' }).catch(() => {})); await p.waitForTimeout(2500); }],
];

const rows = [];
for (const [name, run] of FLOWS) {
  const dir = mkdtempSync(join(tmpdir(), 'pe-net-')), log = join(dir, 'net.json'); let err = '', csp = 0, voice = '';
  const b = await chromium.launch({ channel: 'chrome', args: [`--log-net-log=${log}`, '--net-log-capture-mode=IncludeSensitive', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${CAM}`, '--autoplay-policy=no-user-gesture-required', '--disable-component-update'] });
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true }), p = await ctx.newPage();
  const seen = []; p.on('console', (m) => { if (/Content Security Policy/.test(m.text())) { csp++; const u = /https?:\/\/[^\s'"]+/.exec(m.text()); if (u) seen.push(u[0]); } });
  try { await run(p); voice = await p.evaluate(() => { const v = speechSynthesis.getVoices().filter((x) => x.lang.startsWith('zh')); return `本機 ${v.filter((x) => x.localService).length}、雲端 ${v.filter((x) => !x.localService).length}`; }).catch(() => ''); } catch (e) { err = String(e).split('\n')[0].slice(0, 160); }
  await p.waitForTimeout(6000); // MediaPipe 的使用統計會晚幾秒才送
  await b.close();
  const raw = readFileSync(log, 'utf8'); let j; try { j = JSON.parse(raw); } catch { j = JSON.parse(raw.replace(/,\s*$/, '') + ']}'); }
  const T = j.constants.logEventTypes, page = new Map(), other = new Set(), dns = new Set(), conn = new Set(), src = new Map();
  for (const e of j.events) {
    const q = e.params ?? {};
    if (e.type === T.URL_REQUEST_START_JOB && q.url) { const u = new URL(q.url), ini = q.initiator ?? '', nav = /main frame/i.test(JSON.stringify(q)); const own = ini.includes(new URL(base).origin) || ini === 'null' || u.host === site || nav; src.set(e.source.id, own); if (/^(https?|wss?):$/.test(u.protocol)) { if (own) page.set(u.host, [...(page.get(u.host) ?? []), `${q.method ?? 'GET'} ${u.pathname}`]); else other.add(u.host); } }
    if ((e.type === T.HOST_RESOLVER_MANAGER_REQUEST || e.type === T.HOST_RESOLVER_MANAGER_JOB) && q.host) dns.add(String(q.host).replace(/^https?:\/\//, '').replace(/:\d+$/, ''));
    if (e.type === T.TCP_CONNECT_ATTEMPT && q.address) conn.add(q.address); if (e.type === T.QUIC_SESSION && q.host) conn.add(`QUIC ${q.host}`);
  }
  const outside = [...page.keys()].filter((h) => h !== site), up = [...page.values()].flat().filter((x) => !/^(GET|HEAD) /.test(x));
  rows.push({ name, err, outside, requests: [...page.values()].flat().length, paths: [...new Set(page.get(site) ?? [])].length, up, other: [...other], dns: [...dns].filter((h) => h !== new URL(base).hostname), csp, blocked: [...new Set(seen.map((u) => new URL(u).host))], voice });
  console.log(JSON.stringify(rows.at(-1))); rmSync(dir, { recursive: true, force: true });
}
if (out) {
  const vb = await chromium.launch({ channel: 'chrome' }), ver = vb.version(); await vb.close();
  writeFileSync(out, `# 實際網路連線紀錄

> 由 \`e2e/network.mjs\` 產生。對象：<${base}>，${new Date().toISOString().slice(0, 10)}，macOS，Chrome ${ver}（無視窗模式）。

**方法**：讀 Chrome 自己的底層網路紀錄（NetLog），不是攔 \`fetch\`／\`XHR\`。網頁、背景執行緒、Service Worker、語音、DNS、TCP／QUIC 連線都在裡面。每個流程用全新的瀏覽器設定檔，做完再等 6 秒。畫面來自公開影片做成的假攝影機，沒有任何學生資料。

| 流程 | 網頁發出的請求 | 連到自己網站以外 | 有送出內容（非 GET） | 被 CSP 擋下的目的地 |
| --- | --- | --- | --- | --- |
${rows.map((r) => `| ${r.name}${r.err ? `（⚠ 沒走完：${r.err}）` : ''} | ${r.requests} | ${r.outside.length ? `**${r.outside.join('、')}**` : '沒有'} | ${r.up.length ? r.up.join('、') : '沒有'} | ${r.blocked.join('、') || '—'} |`).join('\n')}

**請求的用途與資料類型**：到 \`${site}\` 的都是 GET，拿程式（HTML、JS、CSS、圖示）、姿態與球體模型、WASM。請求裡沒有班級、座號、暱稱、影像、座標（\`e2e/security.spec.ts\` 另外檢查網址與內容）。和任何網站一樣，主機（GitHub）看得到 IP、瀏覽器版本和時間。

**對照組**：最後一列故意從空白頁連到 \`example.com\`，紀錄裡抓得到，表示這個方法看得見對外連線。

**瀏覽器自己的連線**（不是這個網頁發起的，一般瀏覽器開著就會有）：${[...new Set(rows.flatMap((r) => [...r.other]))].join('、') || '沒有'}。DNS 查過的其他名稱：${[...new Set(rows.flatMap((r) => r.dns))].join('、') || '沒有'}。

**語音**：這台電腦的中文語音：${rows.find((r) => r.voice)?.voice ?? '—'}。系統只用標示為本機（\`localService\`）的語音。這個標示由瀏覽器提供，Android 與 iOS 上是否真的完全離線合成，沒有驗證。

**這份紀錄不能證明的事**：其他瀏覽器、其他裝置、瀏覽器外掛、作業系統的行為；未來版本；以及這個網站的主機被換掉內容之後的行為。
`);
  process.exit(0);
}
