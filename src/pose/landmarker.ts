// 負責：包裝 MediaPipe Pose Landmarker——本地載入 wasm 與模型、逐幀推論、去重、平滑、輸出關鍵點。
// 不負責：攝影機（capture/）、角度計算（kinematics/）、畫面（ui/）。

import { PoseLandmarker, type PoseLandmarkerResult } from '@mediapipe/tasks-vision';
import { CONFIG } from '../config';
import type { Vec3 } from '../kinematics';
import { assetBytes, loadVerified } from '../security/assets';
import { prepareVision, WASM } from '../security/vision';
import { noteFirstInference, noteGpuFailure, SLOW_FIRST_MS, type EngineStage } from './device';
import { PoseSmoother } from './smoother';
import type { OneEuroParams } from './oneEuro';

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

/** 這個網站的根目錄（模型、WASM 都從這裡拿） */
const base = () => new URL(import.meta.env.BASE_URL, document.baseURI).href;

/**
 * 自動 = 每一台裝置都用 lite。以前依 CPU 核心數選 full，結果同一個動作換一台電腦判定就不同：
 * 同一批影片，兩個模型量到的膝角差 3–17 度、手肘角差約 22 度、左右膝角差 15 度，次數也不同；而規則與次數都是用 lite 調過、核對過的。
 */
export const autoModel = (): ModelVariant => 'lite';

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
  /** 現在在哪一段：下載核對模型 → 準備引擎 → 第一次推論 → 分析中（或：被收走、停止） */
  stage: EngineStage = 'idle';
  onStage: ((s: EngineStage) => void) | null = null;
  /** 模型和引擎檔案一起下載了多少（0–1） */
  progress = 0;
  onProgress: ((p: number) => void) | null = null;
  /** 這次載入各段花的毫秒數（給診斷頁與效能面板） */
  timings: { model?: number; init?: number; first?: number } = {};
  /** 每秒最多推論幾次；0 = 不限（輕量模式 15） */
  maxFps = 0;
  private lastDetectAt = -Infinity;
  private setStage(s: EngineStage): void { if (this.stage !== s) { this.stage = s; this.onStage?.(s); } }

  constructor(smoothing: OneEuroParams) { this.smoother = new PoseSmoother(smoothing); }

  setSmoothing(p: OneEuroParams): void { this.smoother.setParams(p); }

  /**
   * 多人補偵測用的第二個模型（IMAGE 模式，每次獨立推論）。
   * 實測：numPoses = 2 時，兩人並排的畫面只有 2–66% 的幀兩個人都抓到（模型會鎖定其中一人）。
   * 只抓到一人時，把那個人用灰色蓋掉、在剩下的畫面再找一次，只在需要時多花一次推論。
   */
  private second: PoseLandmarker | null = null;
  private maskCanvas: HTMLCanvasElement | null = null;
  private frameCanvas: HTMLCanvasElement | null = null;

  /**
   * 瀏覽器把顯示卡資源收走了（睡眠喚醒、分頁隱藏、顯示卡重設）。
   * 之後 MediaPipe 不會報錯，只會一直回傳「沒有人」，所以要自己發現並重新載入模型。
   */
  contextLost = false;
  private errors = 0;
  private glCanvases: HTMLCanvasElement[] = [];

  get loaded(): boolean { return this.landmarker !== null; }

  /** 現在拿不拿得到顯示卡資源（剛重設時瀏覽器會暫時不給） */
  static gpuAvailable(): boolean {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    const ok = !!gl && !gl.isContextLost();
    gl?.getExtension('WEBGL_lose_context')?.loseContext(); // 只是試一下，馬上還回去
    return ok;
  }

  /** prefer：先試哪一種。GPU 建立失敗會自動改 CPU（CPU 一樣需要 WebGL 送畫面，見 device.ts） */
  async load(variant: ModelVariant, numPoses = this.numPoses, prefer: 'GPU' | 'CPU' = 'GPU'): Promise<void> {
    const canvases: HTMLCanvasElement[] = [];
    const glCanvas = () => {
      const c = document.createElement('canvas');
      // 只理會現在用的模型；舊模型關掉時的事件不算
      c.addEventListener('webglcontextlost', () => {
        if (!this.glCanvases.includes(c)) return;
        // 網頁在背景時被收走是手機在省資源，不是這台顯示卡有問題：不記，免得之後 30 天都改用輕量模式
        if (!this.contextLost && this.delegate === 'GPU' && document.visibilityState !== 'hidden') noteGpuFailure();
        this.contextLost = true; this.setStage('lost');
      });
      canvases.push(c);
      return c;
    };
    const seq = ++this.loadSeq;
    this.timings = {};
    let t0 = performance.now();
    this.setStage('model');
    let model: Uint8Array<ArrayBuffer>;
    // 模型和引擎（WASM，最大的檔案）同時下載。以前先下載完模型才開始下載引擎，而且引擎那一段沒有說在下載，看起來像卡住
    const path = `models/pose_landmarker_${variant}.task`, got = { model: 0, wasm: 0 }, total = assetBytes(path) + assetBytes(WASM);
    const note = (k: 'model' | 'wasm') => (n: number) => { got[k] = Math.max(got[k], n); if (seq === this.loadSeq) { this.progress = Math.min(1, (got.model + got.wasm) / total); this.onProgress?.(this.progress); } };
    this.progress = 0;
    try { [model] = await Promise.all([loadVerified(path, base(), note('model')), prepareVision(base(), note('wasm')).then(() => note('wasm')(assetBytes(WASM)))]); }
    catch (e) { this.setStage('failed'); throw e; }
    this.timings.model = Math.round(performance.now() - t0);
    t0 = performance.now();
    this.setStage('init');
    const make = async (delegate: 'GPU' | 'CPU', mode: 'VIDEO' | 'IMAGE' = 'VIDEO', n = numPoses) => PoseLandmarker.createFromOptions(await prepareVision(base()), {
      baseOptions: { modelAssetBuffer: model.slice(), delegate }, // 每次給一份：MediaPipe 會把內容收走
      runningMode: mode,
      numPoses: n,
      canvas: glCanvas(),
    });
    let lm: PoseLandmarker;
    try {
      if (prefer === 'CPU') { lm = await make('CPU'); this.delegate = 'CPU'; }
      else {
        try { lm = await make('GPU'); this.delegate = 'GPU'; }
        catch (e) { console.warn('GPU 初始化失敗，改用 CPU', e); lm = await make('CPU'); this.delegate = 'CPU'; }
      }
    } catch (e) { this.setStage('failed'); throw e; }
    if (seq !== this.loadSeq) { lm.close(); return; } // 載入期間已經關掉或換成別的模型
    this.timings.init = Math.round(performance.now() - t0);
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
    this.lastDetectAt = -Infinity;
    this.smoother.reset();
    this.setStage('first');
  }

  /**
   * 對影片目前畫面推論。同一幀（video.currentTime 沒變）回傳 'same'，不重複推論。
   * 看不到人回傳 null。
   */
  detect(video: HTMLVideoElement, nowMs: number): PoseOutput | null | 'same' {
    if (!this.landmarker || video.readyState < 2) return 'same';
    if (video.currentTime === this.lastVideoTime) return 'same';
    // 輕量模式：每秒最多推論 maxFps 次，其他幀略過（規則照樣用最近一次的結果）
    if (this.maxFps > 0 && nowMs - this.lastDetectAt < 1000 / this.maxFps - 2) return 'same';
    this.lastVideoTime = video.currentTime;
    this.lastDetectAt = nowMs;
    const ts = Math.max(Math.round(nowMs), this.lastTs + 1);
    this.lastTs = ts;
    let res: PoseLandmarkerResult;
    const first = this.stage === 'first', t0 = first ? performance.now() : 0;
    try { res = this.landmarker.detectForVideo(this.delegate === 'CPU' ? this.exactFrame(video) : video, ts); this.errors = 0; }
    catch (e) {
      // 顯示卡重設後 wasm 的記憶體可能已經壞掉，之後每一幀都會出錯：標記起來重新載入，不要讓例外一直冒出來
      if (this.errors++ === 0) { console.warn('姿態推論出錯，準備重新載入模型', e); if (this.delegate === 'GPU') noteGpuFailure(); }
      this.contextLost = true;
      this.setStage('lost');
      return 'same';
    }
    if (first) {
      // 第一次推論：顯示卡要編譯、上傳很多東西，這一步最容易卡住（開發用的 Intel Mac 就是卡在這裡）
      this.firstDone(performance.now() - t0);
    }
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

  private firstDone(ms: number): void {
    this.timings.first = Math.round(ms);
    noteFirstInference(ms, this.delegate);
    if (ms > SLOW_FIRST_MS && this.delegate === 'GPU') noteGpuFailure();
    this.setStage(this.contextLost ? 'lost' : 'ready');
  }

  /** 暖機：等相機打開的時候，先用一張空白圖跑一次。第一次特別慢（編譯、上傳），相機一有畫面就不用再等 */
  warm(): void {
    if (this.stage !== 'first' || !this.landmarker || this.contextLost) return;
    const t0 = performance.now();
    if (this.blank()) this.firstDone(performance.now() - t0);
  }

  /**
   * 處理器模式：先把畫面畫成「真的是 videoWidth × videoHeight」的圖，再交給模型。
   * Chrome 把鏡頭畫面縮小時（例如太慢自動降解析度，而鏡頭沒有剛好那個大小），只改標示的大小，上傳到貼圖的還是原本的大小。
   * MediaPipe 的處理器模式照標示的大小讀貼圖，只會讀到左上角一塊：關鍵點全部錯位、次數一直是 0（2026-12-22 實測，docs/GPU.md）。
   * 顯示卡模式用比例取樣，不受影響，所以不多畫這一次。
   */
  private exactFrame(video: HTMLVideoElement): HTMLCanvasElement {
    const c = (this.frameCanvas ??= document.createElement('canvas')), W = video.videoWidth, H = video.videoHeight;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    c.getContext('2d', { alpha: false })!.drawImage(video, 0, 0, W, H);
    return c;
  }

  /** 畫布裡留著最後一張畫面：停止相機、釋放模型時清掉 */
  private wipeCanvases(): void {
    for (const c of [this.frameCanvas, this.maskCanvas]) if (c) c.width = c.height = 0;
    this.frameCanvas = this.maskCanvas = null;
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

  private loadSeq = 0;
  /** 停止相機時：用一張空白圖蓋掉顯示卡貼圖裡的最後一張畫面。模型留著，下次開比較快。回傳有沒有真的跑完 */
  blank(): boolean {
    this.wipeCanvases();
    if (!this.landmarker || this.contextLost) return false;
    let ok = true;
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    c.getContext('2d')!.fillRect(0, 0, 64, 64);
    this.lastTs++;
    try { this.landmarker.detectForVideo(c, this.lastTs); this.second?.detect(c); } catch { ok = false; /* 顯示卡資源已經沒了，畫面也就沒了 */ }
    this.smoother.reset(); this.lastVideoTime = -1;
    return ok;
  }
  /** 結束課堂、離開頁面：模型與它的顯示卡資源全部釋放 */
  close(): void {
    this.loadSeq++;
    this.wipeCanvases();
    for (const x of [this.landmarker, this.second]) { try { x?.close(); } catch { /* 已經失效 */ } }
    this.landmarker = null; this.second = null; this.glCanvases = []; this.contextLost = false; this.smoother.reset();
    this.setStage('idle');
  }
  resetSmoothing(): void { this.smoother.reset(); }
}
