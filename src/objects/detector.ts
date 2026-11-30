// 負責：球的偵測（與姿態分開跑）。MediaPipe Object Detector + EfficientDet-Lite0，本地託管，只留 COCO 的 sports ball。
// 每 everyNFrames 幀跑一次（省效能），中間的幀由 ballTrack.ts 補點。
// 不負責：軌跡、最高點（ballTrack.ts）、任何以球為基礎的判斷（rules/）。

import { FilesetResolver, ObjectDetector } from '@mediapipe/tasks-vision';
import { CONFIG } from '../config';

const BASE = import.meta.env.BASE_URL;

export interface BallBox {
  /** 中心與寬高，正規化畫面座標（0–1） */
  x: number; y: number; w: number; h: number;
  score: number;
  /** 偵測時間（與姿態同一個時間基準） */
  t: number;
}

export class BallDetector {
  private det: ObjectDetector | null = null;
  private lastTs = -1;
  private frame = 0;
  delegate: 'GPU' | 'CPU' = 'GPU';
  /** 最近一次推論耗時（毫秒），給效能監控 */
  lastMs = 0;

  async load(): Promise<void> {
    const fileset = await FilesetResolver.forVisionTasks(`${BASE}mediapipe/wasm`);
    const make = (delegate: 'GPU' | 'CPU') => ObjectDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: `${BASE}models/efficientdet_lite0.tflite`, delegate },
      runningMode: 'VIDEO',
      categoryAllowlist: ['sports ball'],
      scoreThreshold: CONFIG.objects.minScore,
      maxResults: 3,
    });
    // 一律用 CPU：實測 int8 模型在 GPU（WebGL）上輸出是錯的（把籃球認成 boat / bed），CPU 才正確。
    // 這台 Intel MacBook Air 上 CPU 每次約 124 毫秒，所以只對需要球的動作、每 everyNFrames 幀跑一次。
    this.det = await make('CPU'); this.delegate = 'CPU';
    this.frame = 0; this.lastTs = -1;
  }

  close(): void { this.det?.close(); this.det = null; }

  /** 每幀呼叫；只有輪到的幀才真的推論，其他幀回傳 'skip' */
  detect(video: HTMLVideoElement, t: number, force = false): BallBox | null | 'skip' {
    if (!this.det || video.readyState < 2) return 'skip';
    if (!force && this.frame++ % CONFIG.objects.everyNFrames !== 0) return 'skip';
    const ts = Math.max(Math.round(t), this.lastTs + 1);
    this.lastTs = ts;
    const t0 = performance.now();
    const res = this.det.detectForVideo(video, ts);
    this.lastMs = performance.now() - t0;
    const W = video.videoWidth || 1, H = video.videoHeight || 1;
    const best = res.detections.map((d) => ({ d, s: d.categories[0]?.score ?? 0 })).sort((a, b) => b.s - a.s)[0];
    if (!best?.d.boundingBox) return null;
    const b = best.d.boundingBox;
    return { x: (b.originX + b.width / 2) / W, y: (b.originY + b.height / 2) / H, w: b.width / W, h: b.height / H, score: best.s, t };
  }
}
