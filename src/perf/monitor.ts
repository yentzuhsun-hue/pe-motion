// 負責：執行時的效能數字——相機、姿態、球體、畫面各自的 FPS，回饋延遲，記憶體。
// 不負責：決定要不要降級（ui/app.ts）。數字只給教師模式與 console，學生畫面不顯示。

/** 最近一秒發生幾次 */
export class RateMeter {
  private ts: number[] = [];
  constructor(private windowMs = 1000) {}
  tick(now: number): void { this.ts.push(now); this.trim(now); }
  private trim(now: number): void { while (this.ts.length && now - this.ts[0] > this.windowMs) this.ts.shift(); }
  fps(now: number): number { this.trim(now); return Math.round((this.ts.length * 1000) / this.windowMs); }
}

/** 最近 n 個值的中位數與 95 百分位 */
export class Quantiles {
  private xs: number[] = [];
  constructor(private n = 120) {}
  push(x: number): void { this.xs.push(x); if (this.xs.length > this.n) this.xs.shift(); }
  get(q: number): number | null {
    if (!this.xs.length) return null;
    const s = [...this.xs].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(q * s.length))];
  }
  reset(): void { this.xs = []; }
}

export interface PerfSnapshot {
  cameraFps: number; poseFps: number; ballFps: number | null; renderFps: number;
  inferMs: number | null; inferP95: number | null; ballMs: number | null;
  /** 從鏡頭拍下到提示畫到畫面上（毫秒）。latencyBasis：瀏覽器有給拍攝時間才算得到完整延遲，沒有時從「畫面送到網頁」開始算 */
  latencyMs: number | null; latencyBasis: 'capture' | 'display' | 'callback' | 'none';
  /** JS 記憶體（MB，只有 Chrome 提供）與重播影像佔用（MB） */
  heapMb: number | null; bufferMb: number;
}

export class PerfMonitor {
  readonly camera = new RateMeter();
  readonly pose = new RateMeter();
  readonly ball = new RateMeter();
  readonly render = new RateMeter();
  readonly infer = new Quantiles();
  readonly latency = new Quantiles(60);
  ballMs: number | null = null;

  snapshot(now: number, o: { ball: boolean; basis: PerfSnapshot['latencyBasis']; bufferBytes: number }): PerfSnapshot {
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const r = (x: number | null) => (x === null ? null : Math.round(x));
    return {
      cameraFps: this.camera.fps(now), poseFps: this.pose.fps(now), ballFps: o.ball ? this.ball.fps(now) : null, renderFps: this.render.fps(now),
      inferMs: r(this.infer.get(0.5)), inferP95: r(this.infer.get(0.95)), ballMs: o.ball ? r(this.ballMs) : null,
      latencyMs: r(this.latency.get(0.5)), latencyBasis: o.basis,
      heapMb: mem ? Math.round(mem.usedJSHeapSize / 1048576) : null, bufferMb: +(o.bufferBytes / 1048576).toFixed(1),
    };
  }
}
