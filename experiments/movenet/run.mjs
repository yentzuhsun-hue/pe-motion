// 第四階段 P0-1：MoveNet（WASM、擋掉 WebGL）與現行 MediaPipe（GPU）在同幾支公開影片、同樣的幀上比較。
// 需要 npm run dev 開在 5174。用法（在 pe-motion/ 執行）：node experiments/movenet/run.mjs [輸出 JSON]
// 比的是「兩個模型算出的 2D 膝角差多少」（一致性），不是準確度：兩邊都沒有和真實角度（動作捕捉）比過。
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const URL = 'http://localhost:5174/dev/bench.html', OUT = process.argv[2];
const VIDEOS = [['kb_goblet_squat.webm', 2], ['kb_racked_squats_side.webm', 2], ['squat_demo_side.webm', 1], ['lunge_forward.webm', 1]];
const FRAMES = 90;
const BLOCK = () => {
  globalThis.__webglTries = 0;
  for (const C of [HTMLCanvasElement, globalThis.OffscreenCanvas].filter(Boolean)) {
    const orig = C.prototype.getContext;
    C.prototype.getContext = function (type, ...a) { if (/webgl|webgpu/i.test(type)) { globalThis.__webglTries++; return null; } return orig.call(this, type, ...a); };
  }
  try { Object.defineProperty(navigator, 'gpu', { get: () => undefined }); } catch { /* 沒有 */ }
};
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
async function inPage(block, fn, arg) {
  const ctx = await browser.newContext(), page = await ctx.newPage();
  if (block) await page.addInitScript(BLOCK);
  await page.goto(URL);
  const r = await page.evaluate(fn, arg).catch((e) => ({ error: String(e.message).slice(0, 200) }));
  r.webglTries = await page.evaluate(() => globalThis.__webglTries ?? null).catch(() => null);
  await ctx.close();
  return r;
}
// 2D 膝角（畫面座標，換成像素比例）
const ang = (a, b, c, W, H) => { const u = [(a[0] - b[0]) * W, (a[1] - b[1]) * H], v = [(c[0] - b[0]) * W, (c[1] - b[1]) * H]; const d = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)); return (Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI; };
const MN = { l: [11, 13, 15], r: [12, 14, 16] }, MP = { l: [23, 25, 27], r: [24, 26, 28] };
const res = [];
for (const [v, start] of VIDEOS) {
  const mn = await inPage(true, async (o) => (await import('/experiments/movenet/bench.js')).run(o), { video: `/dev/videos/${v}`, frames: FRAMES, start });
  const mp = await inPage(false, async (o) => (await import('/dev/gpuBench.js')).run(o), { delegate: 'GPU', video: `/dev/videos/${v}`, frames: FRAMES, start });
  const diffs = [];
  const [W, H] = mn.size ?? [1, 1];
  for (let i = 0; i < Math.min(mn.frames?.length ?? 0, mp.frames?.length ?? 0); i++) {
    const a = mn.frames[i], b = mp.frames[i]?.img; if (!a || !b) continue;
    for (const s of ['l', 'r']) {
      const ka = MN[s].map((k) => a[k]), kb = MP[s].map((k) => b[k]);
      if (ka.some((p) => p[2] < 0.3) || kb.some((p) => p[2] < 0.5)) continue; // 兩邊都看得到才比
      diffs.push(Math.abs(ang(...ka, W, H) - ang(...kb, W, H)));
    }
  }
  diffs.sort((x, y) => x - y);
  const row = { video: v, movenet: { backend: mn.backend, wasm: mn.wasmFeatures, webgl嘗試次數: mn.webglTries, ms: mn.ms, error: mn.error }, mediapipe: { ms: mp.ms, lost: mp.lost, error: mp.error }, 膝角差: diffs.length ? { 比較數: diffs.length, 中位數: +diffs[diffs.length >> 1].toFixed(1), p90: +diffs[Math.floor(diffs.length * 0.9)].toFixed(1), 最大: +diffs.at(-1).toFixed(1) } : null };
  console.log(JSON.stringify(row));
  res.push(row);
}
await browser.close();
if (OUT) writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), rows: res }, null, 1));
