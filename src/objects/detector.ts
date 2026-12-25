// 負責：球的偵測（與姿態分開跑）。MediaPipe Object Detector + EfficientDet-Lite0，本地託管，只留 COCO 的 sports ball。
// 推論在背景執行緒（ballWorker.ts）：這裡只負責送圖與收結果。上一張還沒算完就不送下一張，
// 結果帶著「那張圖拍下的時間」回來，軌跡由 ballTrack.ts 依時間接起來。
// 球在頭上方飛的動作（舉球）另外看「哪裡在動」（ballMotion.ts）：白色、灰色的排球，模型常常認不出來。
// 不負責：挑出練習者的球、軌跡（ballTrack.ts）、任何以球為基礎的判斷（rules/）。

import { CONFIG } from '../config';
import { spawn } from '../security/spawn';
import { ballView, fromView, toView, type BallView } from './ballView';
import type { FromWorker, ToWorker } from './ballWorker';
import ballWorkerUrl from './ballWorker.ts?worker&url';

export interface BallBox {
  /** 中心與寬高，正規化畫面座標（0–1） */
  x: number; y: number; w: number; h: number;
  score: number;
  /** 這一塊和背景一樣、沒有動過（牆上的標誌、放著的球；只有同時看「哪裡在動」時才知道） */
  still?: boolean;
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
  /** 正在算的那張圖是畫面的哪一塊 */
  private view: BallView | null = null;
  /** 最近一次推論耗時（毫秒，背景執行緒） */
  lastMs = 0;
  /** 已經有結果的最新拍攝時間：比它早的幀，球的位置已經確定 */
  coveredT = -Infinity;
  results = 0;

  /** onResult：這張圖裡偵測到的球，分數高的在前；一顆都沒有是空陣列 */
  constructor(private onResult: (boxes: BallBox[], t: number) => void) {}

  load(): Promise<void> {
    const w = spawn(ballWorkerUrl);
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
          this.onResult(this.view ? m.boxes.map((b) => fromView(b, this.view!)) : m.boxes, m.t);
        }
      };
      this.send({ type: 'load', base: new URL(import.meta.env.BASE_URL, document.baseURI).href, minScore: CONFIG.objects.minScore, max: CONFIG.objects.maxCandidates });
    });
  }

  private send(m: ToWorker, transfer: Transferable[] = []): void { this.worker?.postMessage(m, transfer); }

  /**
   * 每幀呼叫；輪到了、而且上一張算完了才送。
   * who：練習的人（關鍵點 0–1、身高佔畫面高的比例，還沒對好位是 0）；看不到人時省略。橫的畫面只送他附近的正方形。
   * motion：也看「哪裡在動」（會在記憶體留最近約 3 秒的灰階小圖）
   */
  offer(video: HTMLVideoElement, t: number, who?: { image: { x: number; y: number }[]; h: number }, motion = false): void {
    if (!this.worker || this.pending || video.readyState < 2 || t - this.lastSent < CONFIG.objects.minIntervalMs) return;
    this.pending = true;
    this.lastSent = t;
    const vw = video.videoWidth, vh = Math.max(1, video.videoHeight), v = this.view = ballView(vw / vh, who?.image[0]?.x, this.view);
    const sx = Math.round(v.x * vw), sw = Math.round(v.w * vw), W = Math.min(SEND_WIDTH, sw), H = Math.round((W * vh) / Math.max(1, sw));
    const body = motion ? { p: who ? who.image.map((p) => toView(p, v)) : [], h: who?.h ?? 0 } : undefined;
    createImageBitmap(video, sx, 0, sw, vh, { resizeWidth: W, resizeHeight: H }).catch(() => createImageBitmap(video, sx, 0, sw, vh))
      .then((bm) => { if (this.worker) this.send({ type: 'detect', bm, t, body, view: `${sx},${sw},${vw}×${vh}` }, [bm]); else bm.close(); }, () => { this.pending = false; });
  }

  /** 換同學、換動作、開「只看骨架」：背景用的灰階小圖立刻丟掉 */
  forget(): void { this.send({ type: 'forget' }); }

  close(): void { this.closed = true; this.worker?.terminate(); this.worker = null; this.pending = false; }
}
