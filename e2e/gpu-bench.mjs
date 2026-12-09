// 第四階段 P0-1 可行性驗證：MediaPipe 在這台電腦上用顯示卡（GPU）與 CPU 推論，各開 N 次全新分頁，
// 分段量時間，數 macOS 的顯示卡重啟報告（/Library/Logs/DiagnosticReports/*.gpuRestart）有沒有增加。
// 也比對同一段影片 GPU 與 CPU 算出來的膝角差多少（決定 CPU 輕量模式能不能沿用同一套規則）。
// 需要 npm run dev 開在 5174（.claude/launch.json 的 pe-motion-dev）。用法：
//   node e2e/gpu-bench.mjs [次數=10] [輸出 JSON 檔]
// 「擋掉 WebGL」：在網頁載入前把 canvas.getContext('webgl'/'webgl2') 改成回傳 null，模擬沒有 WebGL 的瀏覽器。
import { chromium } from '@playwright/test';
import { readdirSync, writeFileSync } from 'node:fs';

const N = Number(process.argv[2] ?? 10), OUT = process.argv[3];
const URL = process.env.BENCH_URL ?? 'http://localhost:5174/dev/bench.html';
const restarts = () => { try { return readdirSync('/Library/Logs/DiagnosticReports').filter((f) => f.endsWith('.gpuRestart')).length; } catch { return NaN; } };
const BLOCK = () => {
  for (const C of [HTMLCanvasElement, globalThis.OffscreenCanvas].filter(Boolean)) {
    const orig = C.prototype.getContext;
    C.prototype.getContext = function (type, ...a) { return /webgl/i.test(type) ? null : orig.call(this, type, ...a); };
  }
};

async function trial(browser, o) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  if (o.block) await page.addInitScript(BLOCK);
  const before = restarts();
  let r;
  try {
    await page.goto(URL);
    r = await Promise.race([
      page.evaluate(async (opt) => (await import('/dev/gpuBench.js')).run(opt), { delegate: o.delegate, frames: o.frames ?? 60, video: '/dev/videos/kb_goblet_squat.webm', start: 2 }),
      new Promise((ok) => setTimeout(() => ok({ error: '逾時 90 秒（網頁沒有回應）' }), 90_000)),
    ]);
  } catch (e) { r = { error: String(e.message).slice(0, 200) }; }
  await new Promise((ok) => setTimeout(ok, 1500)); // macOS 寫報告要一點時間
  r.gpuRestart = restarts() - before;
  await ctx.close().catch(() => {});
  return r;
}

const knee = (w, s) => { // 髖—膝—踝夾角（世界座標）
  const [h, k, a] = s === 'l' ? [23, 25, 27] : [24, 26, 28];
  const u = w[h].map((x, i) => x - w[k][i]), v = w[a].map((x, i) => x - w[k][i]);
  const dot = u.reduce((s2, x, i) => s2 + x * v[i], 0), n = Math.hypot(...u) * Math.hypot(...v);
  return (Math.acos(Math.max(-1, Math.min(1, dot / n))) * 180) / Math.PI;
};

const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const rows = [];
for (let i = 0; i < N; i++) {
  for (const delegate of ['GPU', 'CPU']) {
    const r = await trial(browser, { delegate });
    rows.push({ i, delegate, block: false, ...r, frames: undefined, keep: i === 0 ? r.frames : undefined });
    console.log(i, delegate, JSON.stringify({ ms: r.ms, lost: r.lost, err: r.error, det: r.detected, restart: r.gpuRestart, renderer: r.env?.renderer }));
  }
}
for (const delegate of ['GPU', 'CPU']) {
  const r = await trial(browser, { delegate, block: true, frames: 20 });
  rows.push({ delegate, block: true, ...r, frames: undefined });
  console.log('擋掉 WebGL', delegate, JSON.stringify({ ms: r.ms, err: r.error, det: r.detected, stage: r.stage }));
}
await browser.close();

// GPU 與 CPU 同一幀的膝角差
const g = rows.find((r) => r.delegate === 'GPU' && r.keep)?.keep, c = rows.find((r) => r.delegate === 'CPU' && r.keep)?.keep;
let diffs = [];
if (g && c) for (let i = 0; i < Math.min(g.length, c.length); i++) if (g[i] && c[i]) for (const s of ['l', 'r']) diffs.push(Math.abs(knee(g[i].world, s) - knee(c[i].world, s)));
diffs.sort((a, b) => a - b);
const summary = {};
for (const d of ['GPU', 'CPU']) {
  const xs = rows.filter((r) => r.delegate === d && !r.block);
  const ok = xs.filter((r) => !r.error && !r.lost && r.stage === 'done');
  const med = (k) => { const v = ok.map((r) => r.ms[k]).filter((x) => Number.isFinite(x)).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
  summary[d] = { 次數: xs.length, 完成: ok.length, contextLost: xs.filter((r) => r.lost).length, 出錯或逾時: xs.filter((r) => r.error).length, 第一次推論超過3秒: xs.filter((r) => r.ms?.first > 3000).length, 顯示卡重啟報告: xs.reduce((s, r) => s + (r.gpuRestart || 0), 0), 中位數毫秒: { 建立: med('init'), 第一次推論: med('first'), 之後每幀p50: med('p50'), 之後每幀p95: med('p95') } };
}
summary.膝角差GPU對CPU = diffs.length ? { 幀數x2: diffs.length, 中位數: +diffs[diffs.length >> 1].toFixed(2), p95: +diffs[Math.floor(diffs.length * 0.95)].toFixed(2), 最大: +diffs.at(-1).toFixed(2) } : null;
summary.擋掉WebGL = rows.filter((r) => r.block).map((r) => ({ delegate: r.delegate, 卡在: r.stage, 錯誤: r.error, 偵測到人的幀: r.detected }));
console.log(JSON.stringify(summary, null, 1));
if (OUT) writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), summary, rows: rows.map(({ keep, ...r }) => r) }, null, 1));
