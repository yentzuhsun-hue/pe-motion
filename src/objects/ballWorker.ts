// 負責：在背景執行緒找球。CPU 推論一次約 100 毫秒以上，放在主執行緒會讓姿態偵測與畫面一起停住。
//   球在頭上方飛的動作（舉球）另外看「哪裡在動」（ballMotion.ts），兩種找到的都是候選。
// 不負責：決定何時送圖、哪一顆才是練習的球（detector.ts、ballTrack.ts）。圖片用完立刻釋放，不保存；
//   只有看「哪裡在動」時會留最近約 3 秒的灰階小圖當背景（什麼時候丟掉見 ballMotion.ts）。
import './netGuard';
import { ObjectDetector } from '@mediapipe/tasks-vision';
import { loadVerified } from '../security/assets';
import { prepareVision } from '../security/vision';
import { BallMotion, motionBody, type BodyHint } from './ballMotion';
import type { BallBox } from './detector';

export type ToWorker =
  | { type: 'load'; base: string; minScore: number; max: number }
  /** body 有給：也看「哪裡在動」。view：這張圖是畫面的哪一塊，換了就重新認背景 */
  | { type: 'detect'; bm: ImageBitmap; t: number; body?: BodyHint; view: string }
  | { type: 'forget' } | { type: 'close' };
export type FromWorker = { type: 'ready' } | { type: 'error'; message: string } | { type: 'result'; t: number; ms: number; boxes: BallBox[] };

let det: ObjectDetector | null = null;
let lastTs = -1;
const motion = new BallMotion();
let lastView = '';
let small: OffscreenCanvas | null = null;
/** 看「哪裡在動」用的小圖高度：人佔一半高時，球約 11 點寬，夠分辨也夠快 */
const SMALL = 180;
const post = (m: FromWorker) => self.postMessage(m);

/** 偵測到的每一顆球 → 正規化座標，分數高的在前。哪一顆是練習者的，由 ballTrack.ts 決定 */
export function ballBoxes(res: { detections: { categories: { score: number }[]; boundingBox?: { originX: number; originY: number; width: number; height: number } }[] }, W: number, H: number, t: number): BallBox[] {
  return res.detections.flatMap(({ boundingBox: b, categories }) => (b ? [{ x: (b.originX + b.width / 2) / W, y: (b.originY + b.height / 2) / H, w: b.width / W, h: b.height / H, score: categories[0]?.score ?? 0, t }] : [])).sort((p, q) => q.score - p.score);
}

/** 縮成灰階小圖，看哪裡在動：回傳像球的那幾塊，和「這一塊有沒有動過」 */
function watch(bm: ImageBitmap, t: number, body: BodyHint, view: string): { found: BallBox[]; still: (b: BallBox) => boolean } | null {
  if (typeof OffscreenCanvas === 'undefined') return null;
  if (view !== lastView) { motion.reset(); lastView = view; }
  const h = Math.min(SMALL, bm.height), w = Math.max(1, Math.round((bm.width / bm.height) * h));
  if (small?.width !== w || small.height !== h) small = new OffscreenCanvas(w, h);
  const g = small.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!g) return null;
  g.imageSmoothingQuality = 'medium';
  g.drawImage(bm, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, grey = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < grey.length; i++, j += 4) grey[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  const found = motion.update(t, grey, w, h, motionBody(body, w, h)).map((b) => ({ x: b.x / w, y: b.y / h, w: b.w / w, h: b.h / h, score: b.score, t }));
  return { found, still: (b) => motion.still(grey, b.x * w, b.y * h, b.w * w, b.h * h) };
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
        runningMode: 'VIDEO', categoryAllowlist: ['sports ball'], scoreThreshold: m.minScore, maxResults: m.max,
      });
      post({ type: 'ready' });
    } catch (err) { post({ type: 'error', message: err instanceof Error ? `${err.name}: ${err.message}` : '載入失敗' }); }
  } else if (m.type === 'detect') {
    const t0 = performance.now();
    let boxes: BallBox[] = [];
    try {
      const seen = m.body ? watch(m.bm, m.t, m.body, m.view) : null;
      if (seen) boxes = seen.found;
      if (det) {
        const ts = Math.max(Math.round(m.t), lastTs + 1);
        lastTs = ts;
        const known = ballBoxes(det.detectForVideo(m.bm, ts), m.bm.width, m.bm.height, m.t);
        boxes = [...boxes, ...known.map((b) => (seen?.still(b) ? { ...b, still: true } : b))].sort((p, q) => q.score - p.score);
      }
    } catch (err) { post({ type: 'error', message: String(err) }); }
    finally { m.bm.close(); }
    post({ type: 'result', t: m.t, ms: performance.now() - t0, boxes });
  } else if (m.type === 'forget') { motion.reset(); small = null; }
  else { det?.close(); det = null; self.close(); }
};
