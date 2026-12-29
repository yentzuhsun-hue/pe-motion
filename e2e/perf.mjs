// 負責：量真的執行效能（不是單元測試）。用電腦上的 Chrome 和顯示卡；鏡頭是 Chrome 的假攝影機，循環播放一段 1280×720@30 的真人影片，
//       走的是真的 getUserMedia 流程，所以相機 FPS 和拍攝時間戳記都是瀏覽器給的。它不是真的 USB 鏡頭：量不到鏡頭本身的曝光與傳輸延遲。
// 用法：
//   node e2e/perf.mjs block <網址> [動作 id] [秒]      主執行緒被卡住多久（新舊版都能量）
//   node e2e/perf.mjs run <網址> [動作 id] [分鐘] [CPU 放慢倍數]   長時間使用：每 30 秒記一次；每 3 分鐘換一位同學
// 結果印成 JSON 行，也寫到 node_modules/.perf/。
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, appendFileSync, renameSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const [mode, base, action = 'squat', amount = mode === 'run' ? '5' : '15', throttle = '1'] = process.argv.slice(2);
const OUT = 'node_modules/.perf'; mkdirSync(OUT, { recursive: true });
const CAM = resolve(OUT, 'cam.mjpeg');
const VIDEO = 'dev/videos/kb_goblet_squat.webm';

/** 把公開影片轉成 Chrome 假攝影機吃的 MJPEG（沒有 ffmpeg，用瀏覽器逐幀轉） */
async function makeCam() {
  if (existsSync(CAM)) return;
  const b = await chromium.launch({ channel: 'chrome' }), p = await b.newPage();
  await p.route('**/v.webm', (r) => r.fulfill({ body: readFileSync(VIDEO), contentType: 'video/webm' }));
  await p.route('http://cam.localhost/', (r) => r.fulfill({ body: '<video muted></video>', contentType: 'text/html' }));
  await p.goto('http://cam.localhost/');
  const dur = await p.evaluate(async () => {
    const blob = await (await fetch('/v.webm')).blob(), v = document.querySelector('video');
    v.src = URL.createObjectURL(blob); await new Promise((r) => { v.onloadeddata = r; });
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720; window.__c = c; window.__v = v; return v.duration;
  });
  const jpgs = [];
  for (let t = 0; t < Math.min(dur, 20); t += 1 / 30) {
    const b64 = await p.evaluate(async (t) => {
      const v = window.__v, c = window.__c, g = c.getContext('2d');
      await new Promise((r) => { v.onseeked = r; v.currentTime = t + 0.001; setTimeout(r, 1500); });
      g.drawImage(v, v.videoWidth * 0.2, v.videoHeight * 0.2, v.videoWidth * 0.6, v.videoHeight * 0.6, 0, 0, 1280, 720); // 裁中間，人才夠大
      return c.toDataURL('image/jpeg', 0.85).split(',')[1];
    }, t);
    jpgs.push(Buffer.from(b64, 'base64'));
  }
  writeFileSync(`${CAM}.part`, Buffer.concat(jpgs)); renameSync(`${CAM}.part`, CAM); // 中途中斷不會留下半段影片
  await b.close();
}

await makeCam();
// 這台 Intel Mac 的 Metal 驅動偶爾在第一次推論時卡住約 10–16 秒，然後 Chrome 把 WebGL 收走（新舊版都會，約每十幾次一次）。
// 那一次量不到正常的效能，所以重開再量，並照實印出重開了幾次。恢復流程另外由 flow.spec.ts 驗證。
let browser, ctx, page, cdp; const errs = [];
const st = () => page.evaluate(() => document.body.dataset.state);
for (let tries = 1; ; tries++) {
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${CAM}`, '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
  ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); page = await ctx.newPage();
  let lost = false;
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  page.on('console', (m) => { if (/CONTEXT_LOST/.test(m.text())) lost = true; if (/降級|恢復|重新載入模型|顯示卡|鏡頭/.test(m.text())) console.log('  [console]', m.text().slice(0, 160)); });
  cdp = await ctx.newCDPSession(page); await cdp.send('Performance.enable');
  await page.goto(base);
  const card = page.locator('#home-actions [data-quick=squat]'); await card.waitFor(); await card.click(); // 首頁的動作卡片 → 練習設定
  await page.click('#btn-action'); await page.locator(`.a-card[data-id=${action}]`).click();
  // 效能表在詳細數字裡：v0.5～0.16 在練習設定頁的「其他選項」先選；之後的版本開了相機再按上方的圖示（下面）
  if (mode === 'run' && await page.locator('details.more-settings').count()) { await page.locator('details.more-settings summary').click(); await page.click('#mode [data-mode=teacher]'); }
  if (await page.locator('#btn-open').isVisible()) await page.click('#btn-open'); // v0.5 起：練習設定頁的「開啟相機」
  else if (await st() === 'off') await page.click('#btn-primary'); // 舊版：按「開啟相機」
  await page.waitForFunction(() => document.querySelector('#canvas')?.width > 300, null, { timeout: 60000 });
  if (mode === 'run' && await page.locator('#teacher-tools').count() && await page.evaluate(() => document.body.dataset.mode !== 'teacher')) await page.click('#btn-detail');
  await page.waitForTimeout(18000); // 模型載入與暖機
  if (!lost || tries >= 5) break;
  console.log(`第 ${tries} 次啟動時顯示卡被收走，重開`); await browser.close();
}

if (mode === 'block') {
  const r = await page.evaluate(async (ms) => {
    // 兩種量法：requestAnimationFrame 的間隔（畫面有沒有順），和 MessageChannel 連續排隊的間隔（主執行緒一次被卡多久）
    const raf = [], gap = []; const t0 = performance.now(); let a = t0, b = t0;
    const ch = new MessageChannel();
    await new Promise((res) => {
      ch.port1.onmessage = () => { const n = performance.now(); if (n - b > 4) gap.push(n - b); b = n; if (n - t0 < ms) ch.port2.postMessage(0); else res(); };
      const tick = (n) => { raf.push(n - a); a = n; if (n - t0 < ms) requestAnimationFrame(tick); }; requestAnimationFrame(tick); ch.port2.postMessage(0);
    });
    raf.shift();
    const q = (xs, p) => { const s = [...xs].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : 0; };
    return { renderFps: +(raf.length * 1000 / ms).toFixed(1), rafMs: { p50: q(raf, 0.5), p95: q(raf, 0.95), max: q(raf, 1) },
      blockMs: { p50: q(gap, 0.5), p95: q(gap, 0.95), max: q(gap, 1) }, over50: gap.filter((x) => x > 50).length, over100: gap.filter((x) => x > 100).length, blockedPct: +(gap.reduce((s, x) => s + x, 0) / ms * 100).toFixed(1) };
  }, Number(amount) * 1000);
  console.log(JSON.stringify({ mode, base, action, sec: Number(amount), state: await st(), ...r, errs }));
} else {
  if (Number(throttle) > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(throttle) });
  if (await page.locator('#mode [data-mode=teacher]').isVisible()) await page.click('#mode [data-mode=teacher]'); // 舊版：畫面切換在即時畫面上
  await page.evaluate(() => { for (const d of document.querySelectorAll('#detail details')) if (/效能/.test(d.querySelector('summary').textContent)) d.open = true; });
  const click = async (sel) => { const l = page.locator(sel); if (await l.isVisible() && await l.isEnabled()) await l.click({ timeout: 5000 }).catch(() => {}); };
  const file = `${OUT}/run-${action}-x${throttle}.jsonl`; writeFileSync(file, '');
  const t0 = Date.now(), end = t0 + Number(amount) * 60000; let lastSwitch = t0, n = 0, students = 1;
  while (Date.now() < end) {
    const s = await st();
    if (s !== 'running') { // 休息、對位、暫停都按主要按鈕往下走；慣用手沒選就選右手
      await click('#hand-ask [data-hand=right]'); await click('#btn-primary');
    }
    await page.waitForTimeout(5000);
    if (Date.now() - lastSwitch > 180000) {
      lastSwitch = Date.now(); students++;
      await click('#btn-next'); if (await page.locator('#ask-dialog').isVisible()) await page.locator('#ask-dialog button').first().click();
    }
    if (Date.now() - t0 >= n * 30000) {
      n++;
      const perf = await page.evaluate(() => [...document.querySelectorAll('#t-perf td')].map((x) => x.textContent));
      const kv = {}; for (let i = 0; i + 1 < perf.length; i += 2) kv[perf[i]] = perf[i + 1];
      await page.evaluate(() => window.gc?.());
      const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
      // Chrome 各程序的實際記憶體：只算這次開的瀏覽器（用假攝影機的檔名認）
      const rss = execSync('ps -axo rss=,command=').toString().split('\n').filter((l) => /--type=(renderer|gpu-process)/.test(l) && /playwright_chromiumdev_profile/.test(l)).map((l) => [/--type=(\S+)/.exec(l)[1], Math.round(parseInt(l, 10) / 1024)]);
      const row = { min: +((Date.now() - t0) / 60000).toFixed(1), state: await st(), btn: await page.textContent('#btn-primary'), align: await page.textContent('#align-status'), reps: await page.textContent('#reps'), students, ...kv, heapAfterGcMB: Math.round(m.JSHeapUsedSize / 1048576), nodes: m.Nodes, listeners: m.JSEventListeners, rssMB: Object.fromEntries(rss), model: await page.evaluate(() => /[^\n]*(lite|full)[^。]*/.exec(document.querySelector('#t-perf')?.textContent ?? '')?.[0].trim()) };
      console.log(JSON.stringify(row)); appendFileSync(file, JSON.stringify(row) + '\n');
    }
  }
  console.log('errors', JSON.stringify(errs));
}
await browser.close();
