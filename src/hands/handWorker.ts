// 負責：在背景執行緒跑手部模型。一次約 0.1–0.2 秒（CPU），放在主執行緒會讓骨架和畫面一起停住。
// 不負責：切哪裡、怎麼算算數（wrist.ts）、何時送（handTracker.ts）。圖片用完立刻釋放，不保存。
import '../objects/netGuard';
import { HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { loadVerified } from '../security/assets';
import { prepareVision } from '../security/vision';
import { pickHand, turnDeg, type CropArm, type HandHit, type Pt, type Side } from './wrist';

export type ToWorker = { type: 'load'; base: string } | { type: 'detect'; bm: ImageBitmap; t: number; arm: CropArm; side: Side } | { type: 'close' };
/** hit 的座標：0–1，相對送來的那張方圖；沒有合格的手是 null */
export type FromWorker = { type: 'ready' } | { type: 'error'; message: string } | { type: 'result'; t: number; ms: number; tries: number; hit: HandHit | null };

/** 模型吃的方圖邊長 */
const IN = 256;
/** 前臂轉正之後，再多轉幾度去找。側面看、壓下去的手，模型在原本的方向常找不到（18 格只找到 4 格；三個方向找到 13 格，docs/HANDS.md） */
const TILTS = [0, -45, 45];
/** 看送來那張圖中間的多少：轉 45 度時四個角也不會超出去 */
export const INNER = 1 / Math.SQRT2;

let det: HandLandmarker | null = null;
let canvas: OffscreenCanvas | null = null;
/** 上次在哪個方向找到：先從那個方向找，通常一次就中 */
let lastTilt = 0;
const post = (m: FromWorker) => self.postMessage(m);

/** 轉過 deg 度、放大過的方圖（0–1）裡的一點 → 原本那張方圖（0–1） */
export function unturn(p: Pt, deg: number): Pt {
  const r = (-deg * Math.PI) / 180, x = (p.x - 0.5) * INNER, y = (p.y - 0.5) * INNER;
  return { x: 0.5 + x * Math.cos(r) - y * Math.sin(r), y: 0.5 + x * Math.sin(r) + y * Math.cos(r) };
}

/** 模型輸出 → 手 */
export function toHits(r: Pick<HandLandmarkerResult, 'landmarks' | 'handedness'>, deg = 0): HandHit[] {
  return r.landmarks.map((l, i) => ({
    pts: l.map((p) => unturn(p, deg)),
    side: r.handedness[i]?.[0]?.categoryName === 'Left' ? 'left' as const : 'right' as const,
    score: r.handedness[i]?.[0]?.score ?? 0,
  }));
}

/** 一個方向一個方向找，找到合格的就停 */
function look(bm: ImageBitmap, arm: CropArm, side: Side): { hit: HandHit | null; tries: number } {
  if (!det) return { hit: null, tries: 0 };
  canvas ??= new OffscreenCanvas(IN, IN);
  const g = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
  // 前臂轉到朝上
  const up = turnDeg({ x: arm.wrist.x - arm.elbow.x, y: arm.wrist.y - arm.elbow.y }, { x: 0, y: -1 });
  let tries = 0;
  for (const tilt of [lastTilt, ...TILTS.filter((t) => t !== lastTilt)]) {
    const deg = up + tilt, s = IN / INNER;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = 'gray'; g.fillRect(0, 0, IN, IN);
    g.translate(IN / 2, IN / 2); g.rotate((deg * Math.PI) / 180);
    g.drawImage(bm, -s / 2, -s / 2, s, s);
    tries++;
    const hit = pickHand(toHits(det.detect(canvas), deg), arm, side);
    if (hit) { lastTilt = tilt; return { hit, tries }; }
  }
  return { hit: null, tries };
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'load') {
    try {
      const model = await loadVerified('models/hand_landmarker.task', m.base);
      const fileset = await prepareVision(m.base);
      det = await HandLandmarker.createFromOptions(fileset, {
        // CPU：骨架模型在用顯示卡，兩個一起搶會讓骨架變慢；IMAGE：每一格各自看，不受前一格影響
        baseOptions: { modelAssetBuffer: model, delegate: 'CPU' }, runningMode: 'IMAGE', numHands: 2,
        // 找手的門檻放低，再由 pickHand 用位置、大小、左右手、角度把關：0.3 時 18 格只找到 4 格
        minHandDetectionConfidence: 0.1, minHandPresenceConfidence: 0.1,
      });
      post({ type: 'ready' });
    } catch (err) { post({ type: 'error', message: err instanceof Error ? `${err.name}: ${err.message}` : '載入失敗' }); }
  } else if (m.type === 'detect') {
    const t0 = performance.now();
    let r: ReturnType<typeof look> = { hit: null, tries: 0 };
    try { r = look(m.bm, m.arm, m.side); } catch (err) { post({ type: 'error', message: String(err) }); }
    finally { m.bm.close(); }
    post({ type: 'result', t: m.t, ms: performance.now() - t0, ...r });
  } else {
    if (canvas) canvas.width = canvas.height = 0;
    det?.close(); det = null; self.close();
  }
};
