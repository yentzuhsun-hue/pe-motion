// 第四階段 P0-1：TensorFlow.js MoveNet SinglePose Lightning v4，WASM 後端（純 CPU，不用 WebGL）的獨立可行性測試。
// 不屬於正式網站、不進 dist/、不取代現有引擎。由 experiments/movenet/run.mjs 在無頭 Chrome 裡呼叫（npm run dev 開在 5174）。
// 直接用 tfjs-converter 載入圖模型，每幀獨立推論（沒有用 pose-detection 套件的「依上一幀裁切」追蹤，所以是保守的基準）。
import * as tf from '@tensorflow/tfjs-core';
import { loadGraphModel } from '@tensorflow/tfjs-converter';
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm';

// 不能寫 new URL('.', import.meta.url)：Vite 會把它改寫成沒有結尾斜線的路徑
const HERE = new URL(import.meta.url).pathname.replace(/[^/]*$/, '');
const seek = (v, t) => new Promise((res) => {
  const done = (ok) => { clearTimeout(timer); v.removeEventListener('seeked', on); res(ok); };
  const on = () => done(true);
  const timer = setTimeout(() => done(false), 3000);
  v.addEventListener('seeked', on);
  v.currentTime = t;
});

export async function run({ video = '/dev/videos/kb_goblet_squat.webm', frames = 60, fps = 30, start = 2 } = {}) {
  const out = { ms: {}, error: null, frames: [] };
  const t0 = performance.now();
  try {
    setWasmPaths(`${HERE}node_modules/@tensorflow/tfjs-backend-wasm/dist/`);
    await tf.setBackend('wasm');
    await tf.ready();
    out.backend = tf.getBackend();
    out.wasmFeatures = { simd: await tf.env().getAsync('WASM_HAS_SIMD_SUPPORT'), threads: await tf.env().getAsync('WASM_HAS_MULTITHREAD_SUPPORT') };
    const model = await loadGraphModel(`${HERE}model/lightning4/model.json`);
    out.ms.load = Math.round(performance.now() - t0);
    const v = document.createElement('video');
    v.src = video; v.muted = true; v.preload = 'auto';
    Object.assign(v.style, { position: 'fixed', left: '0', top: '0', width: '320px', opacity: '0.01' });
    document.body.appendChild(v);
    await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
    const W = v.videoWidth, H = v.videoHeight, S = Math.max(W, H);
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true });
    const times = [];
    for (let i = 0; i < frames; i++) {
      await seek(v, start + i / fps);
      const t = performance.now();
      g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.drawImage(v, 0, 0, W, H); // 補成正方形（左上對齊），座標好換算
      // 只載入 tfjs-core 時沒有串接寫法（x.toInt()），一律用函式
      const y = tf.tidy(() => model.execute(tf.expandDims(tf.cast(tf.image.resizeBilinear(tf.browser.fromPixels(c), [192, 192]), 'int32'), 0)));
      const kp = await y.array(); y.dispose();
      const ms = performance.now() - t;
      if (i === 0) out.ms.first = Math.round(ms); else times.push(ms);
      // 輸出 [1,1,17,3] = (y, x, 分數)，以正方形畫布為單位 → 換回影片的 0–1 座標
      out.frames.push(kp[0][0].map(([yy, xx, s]) => [+((xx * S) / W).toFixed(4), +((yy * S) / H).toFixed(4), +s.toFixed(3)]));
    }
    times.sort((a, b) => a - b);
    out.ms.p50 = +times[Math.floor(times.length / 2)].toFixed(1);
    out.ms.p95 = +times[Math.floor(times.length * 0.95)].toFixed(1);
    out.size = [W, H];
    model.dispose();
  } catch (e) { out.error = String(e?.message ?? e).slice(0, 300); }
  out.ms.total = Math.round(performance.now() - t0);
  return out;
}
