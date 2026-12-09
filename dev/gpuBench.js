// 開發用（第四階段 P0-1 可行性驗證）：分段量 MediaPipe 的啟動與推論——模型下載核對、建立（顯示卡初始化）、第一次推論、之後每一幀。
// 只在 npm run dev 時可用，不會進到 dist/。由 e2e/gpu-bench.mjs 用無頭 Chrome 一次開一個新分頁呼叫，每次都是全新的顯示卡狀態。
//
//   const b = await import('/dev/gpuBench.js')
//   await b.run({ delegate: 'CPU', video: '/dev/videos/kb_goblet_squat.webm', frames: 60 })
//
// 回傳每一段的毫秒數、有沒有遇到 context lost、每幀的關鍵點（給 GPU 與 CPU 的結果比對用）。
import { PoseLandmarker } from '@mediapipe/tasks-vision';
import { loadVerified } from '/src/security/assets.ts';
import { prepareVision } from '/src/security/vision.ts';

const seek = (v, t) => new Promise((res) => {
  const done = (ok) => { clearTimeout(timer); v.removeEventListener('seeked', on); res(ok); };
  const on = () => done(true);
  const timer = setTimeout(() => done(false), 3000);
  v.addEventListener('seeked', on);
  v.currentTime = t;
});

/** 這個瀏覽器現在能不能拿到 WebGL2（不留下 context） */
export function webgl() {
  const c = document.createElement('canvas'), gl = c.getContext('webgl2');
  if (!gl) return { webgl2: false };
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const out = { webgl2: true, renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE) };
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return out;
}

export async function run({ delegate = 'GPU', model = 'lite', video = '/dev/videos/kb_goblet_squat.webm', frames = 60, fps = 30, start = 0 } = {}) {
  const base = new URL('/', location.href).href;
  const t = { start: performance.now() };
  const out = { delegate, model, env: webgl(), stage: 'model', ms: {}, lost: false, error: null, frames: [] };
  try {
    const buf = await loadVerified(`models/pose_landmarker_${model}.task`, base);
    out.ms.model = Math.round(performance.now() - t.start);
    out.stage = 'init';
    const canvas = document.createElement('canvas');
    canvas.addEventListener('webglcontextlost', () => { out.lost = true; });
    let t0 = performance.now();
    const lm = await PoseLandmarker.createFromOptions(await prepareVision(base), { baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: 'VIDEO', numPoses: 1, canvas });
    out.ms.init = Math.round(performance.now() - t0);
    const v = document.createElement('video');
    v.src = video; v.muted = true; v.preload = 'auto';
    Object.assign(v.style, { position: 'fixed', left: '0', top: '0', width: '320px', opacity: '0.01' });
    document.body.appendChild(v);
    await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
    out.stage = 'first';
    const times = [];
    for (let i = 0; i < frames; i++) {
      await seek(v, start + i / fps);
      t0 = performance.now();
      const r = lm.detectForVideo(v, Math.round((start + i / fps) * 1000) + 1);
      const ms = performance.now() - t0;
      if (i === 0) { out.ms.first = Math.round(ms); out.stage = 'run'; } else times.push(ms);
      const p = r.landmarks[0], w = r.worldLandmarks[0];
      out.frames.push(p ? { img: p.map((q) => [+q.x.toFixed(4), +q.y.toFixed(4), +(q.visibility ?? 0).toFixed(3)]), world: w.map((q) => [+q.x.toFixed(4), +q.y.toFixed(4), +q.z.toFixed(4)]) } : null);
      if (out.lost) break;
    }
    times.sort((a, b) => a - b);
    out.ms.p50 = +(times[Math.floor(times.length * 0.5)] ?? NaN).toFixed(1);
    out.ms.p95 = +(times[Math.floor(times.length * 0.95)] ?? NaN).toFixed(1);
    out.detected = out.frames.filter(Boolean).length;
    out.stage = 'done';
    lm.close();
  } catch (e) { out.error = String(e?.message ?? e).slice(0, 300); }
  out.ms.total = Math.round(performance.now() - t.start);
  return out;
}
