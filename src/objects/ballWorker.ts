// 負責：在背景執行緒跑球體偵測。CPU 推論一次約 100 毫秒以上，放在主執行緒會讓姿態偵測與畫面一起停住。
// 不負責：決定何時送圖、軌跡（detector.ts、ballTrack.ts）。圖片用完立刻釋放，不保存。
import './netGuard';
import { ObjectDetector } from '@mediapipe/tasks-vision';
import { loadVerified } from '../security/assets';
import { prepareVision } from '../security/vision';
import type { BallBox } from './detector';

export type ToWorker = { type: 'load'; base: string; minScore: number } | { type: 'detect'; bm: ImageBitmap; t: number } | { type: 'close' };
export type FromWorker = { type: 'ready' } | { type: 'error'; message: string } | { type: 'result'; t: number; ms: number; box: BallBox | null };

let det: ObjectDetector | null = null;
let lastTs = -1;
const post = (m: FromWorker) => self.postMessage(m);

/** 分數最高的球 → 正規化座標 */
export function bestBox(res: { detections: { categories: { score: number }[]; boundingBox?: { originX: number; originY: number; width: number; height: number } }[] }, W: number, H: number, t: number): BallBox | null {
  const best = res.detections.map((d) => ({ b: d.boundingBox, s: d.categories[0]?.score ?? 0 })).sort((a, b) => b.s - a.s)[0];
  if (!best?.b) return null;
  return { x: (best.b.originX + best.b.width / 2) / W, y: (best.b.originY + best.b.height / 2) / H, w: best.b.width / W, h: best.b.height / H, score: best.s, t };
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'load') {
    try {
      const model = await loadVerified('models/efficientdet_lite0.tflite', m.base);
      const fileset = await prepareVision(m.base);
      det = await ObjectDetector.createFromOptions(fileset, {
        // 一律用 CPU：實測 int8 模型在 GPU（WebGL）上輸出是錯的（把籃球認成 boat / bed）
        baseOptions: { modelAssetBuffer: model, delegate: 'CPU' },
        runningMode: 'VIDEO', categoryAllowlist: ['sports ball'], scoreThreshold: m.minScore, maxResults: 3,
      });
      post({ type: 'ready' });
    } catch (err) { post({ type: 'error', message: err instanceof Error ? `${err.name}: ${err.message}` : '載入失敗' }); }
  } else if (m.type === 'detect') {
    const t0 = performance.now();
    let box: BallBox | null = null;
    try {
      if (det) {
        const ts = Math.max(Math.round(m.t), lastTs + 1);
        lastTs = ts;
        box = bestBox(det.detectForVideo(m.bm, ts), m.bm.width, m.bm.height, m.t);
      }
    } catch (err) { post({ type: 'error', message: String(err) }); }
    finally { m.bm.close(); }
    post({ type: 'result', t: m.t, ms: performance.now() - t0, box });
  } else { det?.close(); det = null; self.close(); }
};
