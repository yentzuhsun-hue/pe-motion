// 負責：球的偵測（與姿態分開跑）。MediaPipe Object Detector + EfficientDet-Lite0，本地託管，只留 COCO 的 sports ball。
// 推論在背景執行緒（ballWorker.ts）：這裡只負責送圖與收結果。上一張還沒算完就不送下一張，
// 結果帶著「那張圖拍下的時間」回來，軌跡由 ballTrack.ts 依時間接起來。
// 不負責：軌跡、最高點（ballTrack.ts）、任何以球為基礎的判斷（rules/）。

import { CONFIG } from '../config';
import type { FromWorker, ToWorker } from './ballWorker';

const BASE = import.meta.env.BASE_URL;

export interface BallBox {
  /** 中心與寬高，正規化畫面座標（0–1） */
  x: number; y: number; w: number; h: number;
  score: number;
  /** 這張圖拍下的時間（與姿態同一個時間基準） */
  t: number;
}

/** 送進模型的圖寬：模型輸入是 320，送大圖只是多花搬移時間 */
const SEND_WIDTH = 480;

export class BallDetector {
  private worker: Worker | null = null;
  private pending = false;
  private lastSent = -Infinity;
  private closed = false;
  /** 最近一次推論耗時（毫秒，背景執行緒） */
  lastMs = 0;
  /** 已經有結果的最新拍攝時間：比它早的幀，球的位置已經確定 */
  coveredT = -Infinity;
  results = 0;

  constructor(private onResult: (box: BallBox | null, t: number) => void) {}

  load(): Promise<void> {
    const w = new Worker(new URL('./ballWorker.ts', import.meta.url), { type: 'module' });
    this.worker = w;
    return new Promise((resolve, reject) => {
      w.onerror = (e) => { reject(new Error(e.message || '背景執行緒載入失敗')); this.close(); };
      w.onmessage = (e: MessageEvent<FromWorker>) => {
        const m = e.data;
        if (m.type === 'ready') resolve();
        else if (m.type === 'error') { console.error('[ball]', m.message); reject(new Error(m.message)); }
        else if (!this.closed) {
          this.pending = false;
          this.lastMs = m.ms;
          this.coveredT = m.t;
          this.results++;
          this.onResult(m.box, m.t);
        }
      };
      const abs = (p: string) => new URL(`${BASE}${p}`, document.baseURI).href;
      this.send({ type: 'load', wasm: abs('mediapipe/wasm'), model: abs('models/efficientdet_lite0.tflite'), minScore: CONFIG.objects.minScore });
    });
  }

  private send(m: ToWorker, transfer: Transferable[] = []): void { this.worker?.postMessage(m, transfer); }

  /** 每幀呼叫；輪到了、而且上一張算完了才送 */
  offer(video: HTMLVideoElement, t: number): void {
    if (!this.worker || this.pending || video.readyState < 2 || t - this.lastSent < CONFIG.objects.minIntervalMs) return;
    this.pending = true;
    this.lastSent = t;
    const W = Math.min(SEND_WIDTH, video.videoWidth), H = Math.round((W * video.videoHeight) / Math.max(1, video.videoWidth));
    createImageBitmap(video, { resizeWidth: W, resizeHeight: H }).catch(() => createImageBitmap(video))
      .then((bm) => { if (this.worker) this.send({ type: 'detect', bm, t }, [bm]); else bm.close(); }, () => { this.pending = false; });
  }

  close(): void { this.closed = true; this.worker?.terminate(); this.worker = null; this.pending = false; }
}
