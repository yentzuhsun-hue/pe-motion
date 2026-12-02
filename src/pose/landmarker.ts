// 負責：包裝 MediaPipe Pose Landmarker——本地載入 wasm 與模型、逐幀推論、去重、平滑、輸出關鍵點。
// 不負責：攝影機（capture/）、角度計算（kinematics/）、畫面（ui/）。

import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { CONFIG } from '../config';
import type { Vec3 } from '../kinematics';
import { OneEuroFilter, type OneEuroParams } from './oneEuro';

export type ModelVariant = 'lite' | 'full';

export interface PosePoint extends Vec3 { visibility: number }

export interface PoseOutput {
  /** 正規化畫面座標（0–1），用於疊圖 */
  image: PosePoint[];
  /** 世界座標（公尺），用於計算 */
  world: Vec3[];
  visibility: number[];
  /**
   * 未平滑的原始座標。平滑會讓快速動作延遲約 0.1 秒以上（實測：波比跳的著地時間被拖晚 0.13–0.22 秒），
   * 所以 trial 動作（起跳、著地、踏步的時間點）用原始座標，雜訊靠事件偵測的門檻與連續幀數去除。
   */
  raw: { image: PosePoint[]; world: Vec3[] };
  /** numPoses > 1 時，畫面中每個人（原始座標，順序不固定，身分由 pose/people.ts 追蹤） */
  people: PersonPose[];
}

export interface PersonPose { image: PosePoint[]; world: Vec3[]; visibility: number[] }

const BASE = import.meta.env.BASE_URL;

export function autoModel(): ModelVariant {
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  return !mobile && (navigator.hardwareConcurrency ?? 4) >= CONFIG.perf.fullModelMinCores ? 'full' : 'lite';
}

/** 對每個關鍵點的每個座標各套一個 One Euro filter */
class PoseSmoother {
  private filters: OneEuroFilter[] = [];
  constructor(private params: OneEuroParams) {}
  setParams(p: OneEuroParams): void { this.params = p; this.filters.forEach((f) => (f.params = p)); }
  reset(): void { this.filters.forEach((f) => f.reset()); }
  apply<T extends Vec3>(pts: T[], t: number, offset: number): T[] {
    return pts.map((p, i) => {
      const base = offset + i * 3;
      for (let k = 0; k < 3; k++) this.filters[base + k] ??= new OneEuroFilter(this.params);
      return {
        ...p,
        x: this.filters[base].filter(p.x, t),
        y: this.filters[base + 1].filter(p.y, t),
        z: this.filters[base + 2].filter(p.z, t),
      };
    });
  }
}

/**
 * 一個點的可見度：落在畫面外（超出 CONFIG.pose.offFrameMargin）一律當看不到。
 * 模型對畫面外的點也會給位置和不低的可見度，但那只是猜的。
 */
export function frameVisibility(p: { x: number; y: number; visibility?: number }): number {
  const m = CONFIG.pose.offFrameMargin;
  if (m !== null && (p.x < -m || p.x > 1 + m || p.y < -m || p.y > 1 + m)) return 0;
  return p.visibility ?? 0;
}

export class PoseTracker {
  private landmarker: PoseLandmarker | null = null;
  private lastVideoTime = -1;
  /** 送進模型的時間戳必須嚴格遞增，否則 MediaPipe 會丟出 timestamp mismatch */
  private lastTs = -1;
  private smoother: PoseSmoother;
  variant: ModelVariant = 'lite';
  /** 同時偵測幾個人（接力 = 2） */
  numPoses = 1;
  delegate: 'GPU' | 'CPU' = 'GPU';

  constructor(smoothing: OneEuroParams) { this.smoother = new PoseSmoother(smoothing); }

  setSmoothing(p: OneEuroParams): void { this.smoother.setParams(p); }

  /**
   * 多人補偵測用的第二個模型（IMAGE 模式，每次獨立推論）。
   * 實測：numPoses = 2 時，兩人並排的畫面只有 2–66% 的幀兩個人都抓到（模型會鎖定其中一人）。
   * 只抓到一人時，把那個人用灰色蓋掉、在剩下的畫面再找一次，只在需要時多花一次推論。
   */
  private second: PoseLandmarker | null = null;
  private maskCanvas: HTMLCanvasElement | null = null;

  /**
   * 瀏覽器把顯示卡資源收走了（睡眠喚醒、分頁隱藏、顯示卡重設）。
   * 之後 MediaPipe 不會報錯，只會一直回傳「沒有人」，所以要自己發現並重新載入模型。
   */
  contextLost = false;
  private glCanvases: HTMLCanvasElement[] = [];

  async load(variant: ModelVariant, numPoses = this.numPoses): Promise<void> {
    const canvases: HTMLCanvasElement[] = [];
    const glCanvas = () => {
      const c = document.createElement('canvas');
      // 只理會現在用的模型；舊模型關掉時的事件不算
      c.addEventListener('webglcontextlost', () => { if (this.glCanvases.includes(c)) this.contextLost = true; });
      canvases.push(c);
      return c;
    };
    const fileset = await FilesetResolver.forVisionTasks(`${BASE}mediapipe/wasm`);
    const make = (delegate: 'GPU' | 'CPU', mode: 'VIDEO' | 'IMAGE' = 'VIDEO', n = numPoses) => PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: `${BASE}models/pose_landmarker_${variant}.task`, delegate },
      runningMode: mode,
      numPoses: n,
      canvas: glCanvas(),
    });
    let lm: PoseLandmarker;
    try { lm = await make('GPU'); this.delegate = 'GPU'; }
    catch (e) { console.warn('GPU 初始化失敗，改用 CPU', e); lm = await make('CPU'); this.delegate = 'CPU'; }
    this.glCanvases = [];
    for (const old of [this.landmarker, this.second]) { try { old?.close(); } catch (e) { console.warn('舊模型關閉時出錯，略過', e); } }
    this.landmarker = null;
    this.second = null;
    this.second = numPoses > 1 ? await make(this.delegate, 'IMAGE', 1) : null;
    this.landmarker = lm;
    this.glCanvases = canvases;
    this.contextLost = false;
    this.variant = variant;
    this.numPoses = numPoses;
    this.lastVideoTime = -1;
    this.lastTs = -1;
    this.smoother.reset();
  }

  /**
   * 對影片目前畫面推論。同一幀（video.currentTime 沒變）回傳 'same'，不重複推論。
   * 看不到人回傳 null。
   */
  detect(video: HTMLVideoElement, nowMs: number): PoseOutput | null | 'same' {
    if (!this.landmarker || video.readyState < 2) return 'same';
    if (video.currentTime === this.lastVideoTime) return 'same';
    this.lastVideoTime = video.currentTime;
    const ts = Math.max(Math.round(nowMs), this.lastTs + 1);
    this.lastTs = ts;
    const res = this.landmarker.detectForVideo(video, ts);
    const img = res.landmarks[0];
    const world = res.worldLandmarks[0];
    if (!img || !world) { this.smoother.reset(); return null; }
    const vis = img.map(frameVisibility);
    const rawImage = img.map((p, i) => ({ x: p.x, y: p.y, z: p.z, visibility: vis[i] }));
    const rawWorld = world.map((p) => ({ x: p.x, y: p.y, z: p.z }));
    const image = this.smoother.apply(rawImage, nowMs, 0);
    const w = this.smoother.apply(rawWorld, nowMs, 33 * 3);
    const toPerson = (lm: typeof img, wl: typeof world | undefined): PersonPose => {
      const v = lm.map(frameVisibility);
      return {
        image: lm.map((p, i) => ({ x: p.x, y: p.y, z: p.z, visibility: v[i] })),
        world: (wl ?? []).map((p) => ({ x: p.x, y: p.y, z: p.z })),
        visibility: v,
      };
    };
    const people: PersonPose[] = res.landmarks.map((lm, k) => toPerson(lm, res.worldLandmarks[k]));
    if (this.second && people.length < this.numPoses) {
      const extra = this.findAnother(video, people);
      if (extra) people.push(extra);
    }
    return { image, world: w, visibility: vis, raw: { image: rawImage, world: rawWorld }, people };
  }

  /** 把已偵測到的人蓋掉，在剩下的畫面再找一個人 */
  private findAnother(video: HTMLVideoElement, found: PersonPose[]): PersonPose | null {
    const W = video.videoWidth, H = video.videoHeight;
    if (!W || !H || !this.second) return null;
    this.maskCanvas ??= document.createElement('canvas');
    const c = this.maskCanvas;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d')!;
    g.drawImage(video, 0, 0, W, H);
    g.fillStyle = 'gray'; // 遮罩用的填色，不是介面顏色（不會顯示在畫面上）
    for (const p of found) {
      const xs = p.image.map((q) => q.x), ys = p.image.map((q) => q.y);
      const pad = 0.04;
      const x0 = Math.max(0, Math.min(...xs) - pad), x1 = Math.min(1, Math.max(...xs) + pad);
      const y0 = Math.max(0, Math.min(...ys) - pad), y1 = Math.min(1, Math.max(...ys) + pad);
      g.fillRect(x0 * W, y0 * H, (x1 - x0) * W, (y1 - y0) * H);
    }
    const r = this.second.detect(c);
    const lm = r.landmarks[0];
    if (!lm) return null;
    const v = lm.map((p) => p.visibility ?? 0);
    return {
      image: lm.map((p, i) => ({ x: p.x, y: p.y, z: p.z, visibility: v[i] })),
      world: (r.worldLandmarks[0] ?? []).map((p) => ({ x: p.x, y: p.y, z: p.z })),
      visibility: v,
    };
  }

  resetSmoothing(): void { this.smoother.reset(); }
}
